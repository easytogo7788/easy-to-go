// Unit tests for dist/trip-utils.js (compatible with Node.js and macOS JavaScriptCore `jsc`)
(function () {
  'use strict';
  if (typeof URLSearchParams === 'undefined') {
    globalThis.URLSearchParams = class {
      constructor(obj) { this.entries = Object.entries(obj || {}); }
      toString() {
        return this.entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g, '+')}`).join('&');
      }
    };
  }
  if (typeof TextEncoder === 'undefined') {
    globalThis.TextEncoder = class {
      encode(str) {
        const utf8 = unescape(encodeURIComponent(str));
        const bytes = new Uint8Array(utf8.length);
        for (let i = 0; i < utf8.length; i++) bytes[i] = utf8.charCodeAt(i);
        return bytes;
      }
    };
  }
  if (typeof TextDecoder === 'undefined') {
    globalThis.TextDecoder = class {
      decode(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return decodeURIComponent(escape(bin));
      }
    };
  }
  if (typeof btoa === 'undefined') {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    globalThis.btoa = function (bin) {
      let out = '';
      for (let i = 0; i < bin.length; i += 3) {
        const a = bin.charCodeAt(i);
        const b = i + 1 < bin.length ? bin.charCodeAt(i + 1) : 0;
        const c = i + 2 < bin.length ? bin.charCodeAt(i + 2) : 0;
        const n = (a << 16) | (b << 8) | c;
        out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] +
          (i + 1 < bin.length ? chars[(n >> 6) & 63] : '=') +
          (i + 2 < bin.length ? chars[n & 63] : '=');
      }
      return out;
    };
    globalThis.atob = function (b64) {
      const clean = b64.replace(/=+$/, '');
      let out = '';
      for (let i = 0; i < clean.length; i += 4) {
        const n = (chars.indexOf(clean[i]) << 18) |
          (chars.indexOf(clean[i + 1]) << 12) |
          ((chars.indexOf(clean[i + 2]) & 63) << 6) |
          (chars.indexOf(clean[i + 3]) & 63);
        out += String.fromCharCode((n >> 16) & 255);
        if (i + 2 < clean.length) out += String.fromCharCode((n >> 8) & 255);
        if (i + 3 < clean.length) out += String.fromCharCode(n & 255);
      }
      return out;
    };
  }

  if (typeof require === 'function' && !globalThis.TripUtils) {
    require('../dist/trip-utils.js');
  }

  const T = globalThis.TripUtils;
  let passed = 0;
  function assert(cond, msg) {
    if (!cond) throw new Error(`Assertion failed: ${msg}`);
    passed++;
  }

  const samplePlaces = [
    { id: 'tokyo-01', name_zh_hant: '淺草寺', area: '台東・淺草', planning_area: '上野・淺草・兩國', tags: ['經典景點'], stay_minutes: 45, reason: '雷門到本堂', map_query: '浅草寺', dining_hint: '仲見世小吃' },
    { id: 'tokyo-18', name_zh_hant: 'SHIBUYA SKY', area: '澀谷', planning_area: '澀谷・原宿・惠比壽', tags: ['夜景・展望台'], stay_minutes: 90, reason: '高空展望台', map_query: 'SHIBUYA SKY', evening_activity: true, dining_hint: '澀谷周邊' },
    { id: 'tokyo-31', name_zh_hant: '築地場外市場', area: '中央・築地', planning_area: '東京站・銀座・築地', tags: ['美食街區'], stay_minutes: 75, reason: '海鮮小吃', map_query: '築地場外市場', dining_hint: '市場海鮮' }
  ];
  const byId = new Map(samplePlaces.map(p => [p.id, p]));

  // 1. Search & area filtering
  assert(T.rankPlaces(samplePlaces, '', '', ['tokyo-01'], '淺草', '').length === 1, 'keyword search matches 淺草寺');
  assert(T.rankPlaces(samplePlaces, '', '', ['tokyo-01'], '', '澀谷・原宿・惠比壽')[0].id === 'tokyo-18', 'area filter matches 澀谷');
  assert(T.rankPlaces(samplePlaces, '美食街區', '', [], '築地', '東京站・銀座・築地').length === 1, 'combined tag + search + area works');

  // 1a. Route merging keeps unrelated stops and honors curated order on reorder.
  const routeStops = [{id:'tokyo-01',mins:45},{id:'tokyo-18',mins:90},{id:'tokyo-31',mins:75}];
  const existingRouteDay = [{id:'custom-keep',custom:true,name:'飯店',mins:20},{id:'tokyo-18',mins:90},{id:'tokyo-01',mins:45}];
  const appendedRoute = T.mergeRouteStops(existingRouteDay, routeStops, 'append');
  assert(appendedRoute.map(x=>x.id).join(',') === 'custom-keep,tokyo-18,tokyo-01,tokyo-31', 'append route only adds missing stops');
  const reorderedRoute = T.mergeRouteStops(existingRouteDay, routeStops, 'reorder');
  assert(reorderedRoute.map(x=>x.id).join(',') === 'custom-keep,tokyo-01,tokyo-18,tokyo-31', 'reorder route keeps other stops and makes route contiguous');

  // 1b. Dateless day resizing keeps retained days and reports truncated items.
  const resized = T.resizeDays([[{id:'tokyo-01',mins:45}],[{id:'tokyo-18',mins:90}],[{id:'tokyo-31',mins:75}]], 1);
  assert(resized.days.length === 1 && resized.days[0][0].id === 'tokyo-01', 'resizeDays retains requested dateless days');
  assert(resized.displaced.length === 2 && resized.displaced[0].id === 'tokyo-18', 'resizeDays reports stops displaced by shrinking');
  assert(T.resizeDays([[]], 0) === null, 'resizeDays rejects invalid day counts');

  // 2. Custom stops restore & query/link safety
  const raw = {
    trip: { start: '2026-12-10', end: '2026-12-11', people: '2 位旅人', hotelArea: '新宿', hotelName: 'Blossom 新宿' },
    days: [
      [
        { id: 'tokyo-01', mins: 45 },
        { custom: true, id: 'custom-1', name: '敘敘苑 新宿', area: '新宿西口', note: '訂位 18:30', map_query: 'https://maps.google.com/?q=jojoen', mins: 90 },
        { custom: true, id: 'custom-bad', name: '惡意連結測試', map_query: 'javascript:alert(1)', mins: 30 },
        { meal: 'dinner', mins: 90 }
      ],
      [{ id: 'tokyo-18', mins: 90 }]
    ],
    day: 0
  };
  const restored = T.restoreState(raw, samplePlaces);
  assert(restored.days.length === 2, 'reconciles 2 days');
  assert(restored.days[0].length === 4, 'restores curated + custom + meal');
  assert(T.isCustom(restored.days[0][1]), 'isCustom recognizes custom stop');
  assert(T.stopLink(restored.days[0][1], byId) === 'https://maps.google.com/?q=jojoen', 'https URL preserved in stopLink');
  assert(T.stopLink(restored.days[0][2], byId).startsWith('https://www.google.com/maps/search/'), 'javascript URL neutralized to Google Maps search');

  // 3. Share encoding & decoding round-trip with Unicode
  const privateToken = T.encodeShare(restored);
  const privateRoundTrip = T.restoreState(T.decodeShare(privateToken), samplePlaces);
  assert(privateRoundTrip.days[0][1].note === '', 'custom note is excluded from default share');
  const token = T.encodeShare(restored,{includeFlights:true,includeHotels:true,includeNotes:true});
  assert(!token.includes('+') && !token.includes('/') && !token.includes('='), 'share token is URL-safe base64');
  const decoded = T.decodeShare(token);
  const roundTrip = T.restoreState(decoded, samplePlaces);
  assert(roundTrip.days[0][1].name === '敘敘苑 新宿', 'Unicode custom stop survives share round-trip');
  assert(roundTrip.days[0][1].note === '訂位 18:30', 'custom note survives share round-trip');
  assert(T.decodeShare('invalid!!!') === null, 'invalid token returns null');

  // 4. Summary & formatted text
  const summary = T.summarizeState(roundTrip);
  assert(summary.dayCount === 2 && summary.stops === 4 && summary.customStops === 2 && summary.meals === 1, 'summarizeState counts accurately');
  assert(T.hasUserData(roundTrip) === true, 'hasUserData true for non-empty state');
  assert(T.hasUserData(T.restoreState(null, samplePlaces)) === false, 'hasUserData false for empty state');
  const text = T.formatItineraryText(roundTrip, byId);
  assert(text.includes('[自訂] 敘敘苑 新宿') && text.includes('淺草寺'), 'formatItineraryText includes curated & custom stops');

  const privateState = T.restoreState({trip:{landing:'2026-12-10T09:00',flightOut:'BR 198',hotelName:'Private Hotel',hotelAddress:'Secret street'},days:[[{custom:true,id:'custom-private',name:'預約餐廳',note:'RESV-8842',mins:60}]]},samplePlaces);
  const privateShare=T.restoreState(T.decodeShare(T.encodeShare(privateState)),samplePlaces);
  assert(!JSON.stringify(privateShare).includes('RESV-8842') && !JSON.stringify(privateShare.trip).includes('BR 198') && !JSON.stringify(privateShare.trip).includes('Private Hotel'),'default share strips private fields');
  assert(!T.formatItineraryText(privateState,byId).includes('RESV-8842'),'default LINE text strips booking code');
  assert(JSON.stringify(T.restoreState(T.decodeShare(T.encodeShare(privateState,{includeFlights:true,includeHotels:true,includeNotes:true})),samplePlaces)).includes('RESV-8842'),'opt-in share includes booking code');
  assert(T.formatItineraryText(privateState,byId,{includeFlights:true,includeHotels:true,includeNotes:true}).includes('RESV-8842'),'opt-in LINE text includes booking code');

  // 5. Meal context & lateReturn with custom stops
  const ctx = T.mealContext(restored.days[0], 3, byId);
  assert(ctx && ctx.url.includes('google.com/maps/search'), 'mealContext works after custom stop');
  const late = T.lateReturn(restored.days[1], byId, restored.trip, false);
  assert(late && late.url.includes('SHIBUYA+SKY'), 'lateReturn works for night stop');

  // 6. Strict backup validation (reject empty shell, wrong types, unknown version; warn on >30 stops truncation)
  assert(T.validateBackupPayload({ trip: {} }, samplePlaces).ok === false, 'rejects empty {"trip":{}} backup');
  assert(T.validateBackupPayload({ trip: 'bad' }, samplePlaces).ok === false, 'rejects non-object trip field');
  assert(T.validateBackupPayload({ v: 999, days: [[{ id: 'tokyo-01', mins: 45 }]] }, samplePlaces).ok === false, 'rejects unknown backup version v:999');
  assert(T.validateBackupPayload({ days: 'not-array' }, samplePlaces).ok === false, 'rejects non-array days');
  const thirtyOneStops = Array.from({ length: 31 }, (_, i) => ({ custom: true, id: `custom-${i}`, name: `Stop ${i}`, mins: 30 }));
  const truncRes = T.validateBackupPayload({ v: 1, trip: { cityPlan: [{ city: '東京', days: 1 }] }, days: [thirtyOneStops] }, samplePlaces);
  assert(truncRes.ok === true && truncRes.state.days[0].length === 30, 'accepts 31 stops capped to 30');
  assert(truncRes.warnings.some(w => w.includes('31') && w.includes('30')), 'reports explicit truncation warning for 31->30 stops');

  // 7. Dynamic Japan / Korea / JP+KR itinerary export titles and region codes
  const krPlaces = [...samplePlaces, { id: 'seoul-01', city: '首爾', name_zh_hant: '景福宮', area: '鐘路區', planning_area: '鐘路・明洞', tags: ['經典景點'], stay_minutes: 90, reason: '朝鮮正宮', map_query: '경복궁' }];
  const krById = new Map(krPlaces.map(p => [p.id, p]));
  const seoulState = T.restoreState({ trip: { cityPlan: [{ city: '首爾', days: 1 }] }, days: [[{ id: 'seoul-01', mins: 90 }]] }, krPlaces);
  assert(T.tripRegionCode(seoulState, krById) === 'korea', 'Seoul-only trip has korea region code');
  const seoulText = T.formatItineraryText(seoulState, krById);
  assert(seoulText.includes('【Easy to Go｜韓國自由行行程】') && !seoulText.includes('日本自由行行程'), 'Seoul export uses 韓國自由行行程 title');
  const mixedState = T.restoreState({ trip: { cityPlan: [{ city: '東京', days: 1 }, { city: '首爾', days: 1 }] }, days: [[{ id: 'tokyo-01', mins: 45 }], [{ id: 'seoul-01', mins: 90 }]] }, krPlaces);
  assert(T.tripRegionCode(mixedState, krById) === 'jpkr', 'Mixed JP+KR trip has jpkr region code');
  assert(T.formatItineraryText(mixedState, krById).includes('【Easy to Go｜日韓自由行行程】'), 'Mixed JP+KR export uses 日韓自由行行程 title');

  // 8. Direct single-day removal (empty day or occupied day, adjusts cityPlan & dates cleanly)
  const fiveDay = T.restoreState({
    trip: { start: '2026-12-10', end: '2026-12-12', cityPlan: [{ city: '東京', days: 2 }, { city: '首爾', days: 1 }] },
    days: [[], [{ id: 'tokyo-01', mins: 45 }], [{ id: 'seoul-01', mins: 90 }]],
    day: 1
  }, krPlaces);
  const delEmpty = T.removeDay(fiveDay, 0);
  assert(delEmpty && delEmpty.state.days.length === 2 && delEmpty.state.trip.cityPlan[0].days === 1 && delEmpty.state.trip.end === '2026-12-11', 'removeDay deletes Day 1 empty day and updates cityPlan & end date');
  assert(delEmpty.state.day === 0 && delEmpty.displacedIds.length === 0, 'removeDay shifts active day index cleanly');
  const delSeoul = T.removeDay(delEmpty.state, 1);
  assert(delSeoul && delSeoul.state.days.length === 1 && delSeoul.state.trip.cityPlan.length === 1 && delSeoul.state.trip.cityPlan[0].city === '東京', 'removeDay removes empty city segment');
  assert(delSeoul.displacedIds.join(',') === 'seoul-01', 'removeDay reports displaced curated stops to save');
  assert(T.removeDay(delSeoul.state, 0) === null, 'removeDay refuses to delete the last remaining day');

  // 9. One-click full-day multi-stop route builder (Japan Google Maps & Korea Naver Map)
  assert(T.buildDayRouteAction([{ id: 'tokyo-01', mins: 45 }], krById, '東京', 'google') === null, 'buildDayRouteAction returns null for < 2 stops');
  const jpDayRoute = T.buildDayRouteAction([{ id: 'tokyo-01', mins: 45 }, { meal: 'lunch', mins: 60 }, { id: 'tokyo-18', mins: 90 }, { id: 'tokyo-31', mins: 75 }], krById, '東京', 'google');
  assert(jpDayRoute && jpDayRoute.type === 'link' && jpDayRoute.count === 3 && jpDayRoute.url.includes('google.com/maps/dir/?api=1') && jpDayRoute.url.includes('waypoints='), 'Japan full-day route builds multi-stop Google Maps URL ignoring meals');
  const krDayRoute = T.buildDayRouteAction([{ id: 'seoul-01', mins: 90 }, { custom: true, id: 'custom-k', name: '明洞夜市', map_query: '명동', mins: 60 }], krById, '首爾', 'naver');
  assert(krDayRoute && krDayRoute.type === 'copy' && krDayRoute.count === 2 && krDayRoute.text.includes('경복궁') && krDayRoute.text.includes('명동'), 'Korea full-day route formats numbered Naver Map copy text');

  const msg = `All ${passed} assertions passed!`;
  if (typeof print === 'function') print(msg);
  else console.log(msg);
})();
