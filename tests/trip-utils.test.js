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

  const msg = `All ${passed} assertions passed!`;
  if (typeof print === 'function') print(msg);
  else console.log(msg);
})();
