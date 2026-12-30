const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

require('../dist/trip-utils.js');
require('../dist/itinerary-card.js');
const T = globalThis.TripUtils;
const IC = globalThis.ItineraryCard;

test('PWA manifest, service worker, and no-cache header are valid and CSP compliant', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.short_name, 'Easy to Go');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 1);

  const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
  assert.match(sw, /CACHE_VERSION/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);

  const headers = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  assert.match(headers, /\/sw\.js\s+Cache-Control:\s*no-cache/);
  assert.doesNotMatch(headers, /script-src[^;]*'unsafe-inline'/);
});

test('ItineraryCard.buildCardModel strips private fields by default and respects opt-in flags', () => {
  const places = [
    { id: 'seoul-01', city: '首爾', name_zh_hant: '景福宮', area: '鐘路', stay_minutes: 90, map_query: '경복궁' }
  ];
  const byId = new Map(places.map(p => [p.id, p]));
  const state = T.restoreState({
    trip: {
      start: '2026-12-25',
      end: '2026-12-25',
      flightOut: 'BR 160',
      hotelName: 'Secret Hotel',
      cityPlan: [{ city: '首爾', days: 1 }]
    },
    days: [[
      { id: 'seoul-01', mins: 90 },
      { custom: true, id: 'custom-1', name: '烤肉店', area: '弘大', note: 'BOOKING-999', mins: 90 }
    ]]
  }, places);

  const safeModel = IC.buildCardModel(state, byId);
  assert.equal(safeModel.region, 'korea');
  assert.equal(safeModel.title, '韓國自由行行程');
  assert.equal(safeModel.metaLines.length, 0);
  assert.doesNotMatch(JSON.stringify(safeModel), /BR 160|Secret Hotel|BOOKING-999/);

  const fullModel = IC.buildCardModel(state, byId, { includeFlights: true, includeHotels: true, includeNotes: true });
  assert.match(JSON.stringify(fullModel), /BR 160/);
  assert.match(JSON.stringify(fullModel), /BOOKING-999/);
});

test('Homepage HTML and app.js preserve Taiwan copy, folded defaults, and zero duplicate question marks', () => {
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(DIST, 'app.js'), 'utf8');

  assert.doesNotMatch(html, /<details class="micro-tip"><summary>\s*\?/);
  assert.match(html, /<details id="seasonalFold" class="section-fold">/);
  assert.match(html, /<details id="toolboxFold" class="section-fold">/);
  assert.doesNotMatch(html, /<details id="seasonalFold"[^>]*\bopen\b/);
  assert.doesNotMatch(html, /<details id="toolboxFold"[^>]*\bopen\b/);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /itinerary-card\.js/);
  assert.match(appJs, /location\.hostname === 'localhost' \|\| location\.hostname === '127\.0\.0\.1'/);

  for (const deprecated of ['台灣博主', '博主熱度', '行前準備 Check', '實戰防雷快速篩選', '偏好加分', '必搶票']) {
    assert.ok(!html.includes(deprecated), `index.html contains deprecated term: ${deprecated}`);
    assert.ok(!appJs.includes(deprecated), `app.js contains deprecated term: ${deprecated}`);
  }
});

test('Zero PII leakage across dist/, scripts/, and tests/', () => {
  const piiPattern = /\/Users\/[a-z0-9._-]+\/|[A-Za-z0-9._%+-]+@gmail\.com/i;
  for (const dir of ['dist', 'scripts', 'tests']) {
    const base = path.join(ROOT, dir);
    for (const name of fs.readdirSync(base)) {
      const full = path.join(base, name);
      if (!fs.statSync(full).isFile()) continue;
      if (!/\.(js|cjs|mjs|html|css|json|py|txt|xml|webmanifest)$/.test(name)) continue;
      if (name === 'regression-guard.test.cjs') continue;
      const content = fs.readFileSync(full, 'utf8');
      assert.ok(!piiPattern.test(content), `Potential PII leak in ${dir}/${name}`);
    }
  }
});

test('AI feeds exist for all 13 cities, stay ultra-light (<20KB), and llms.txt documents ?ai= return loop', () => {
  const cities = JSON.parse(fs.readFileSync(path.join(DIST, 'cities.json'), 'utf8')).cities;
  const indexTxt = fs.readFileSync(path.join(DIST, 'ai', 'index.txt'), 'utf8');
  const llmsTxt = fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8');
  assert.match(indexTxt, /easytogo-jp\.com\/\?ai=/);
  assert.match(llmsTxt, /https:\/\/easytogo-jp\.com\/ai\/index\.txt/);
  assert.match(llmsTxt, /https:\/\/easytogo-jp\.com\/\?ai=/);
  for (const c of cities) {
    const feedPath = path.join(DIST, 'ai', `${c.id}.txt`);
    assert.ok(fs.existsSync(feedPath), `Missing AI feed: dist/ai/${c.id}.txt`);
    const size = fs.statSync(feedPath).size;
    assert.ok(size > 2000 && size < 20480, `AI feed ${c.id}.txt size out of bounds: ${size} bytes`);
    assert.ok(indexTxt.includes(`/ai/${c.id}.txt`), `index.txt missing ${c.id}.txt`);
  }
});

test('TripUtils AI return-loop helpers parse single-city, multi-city, custom stops, and pasted AI text safely', () => {
  const T = globalThis.TripUtils;
  const cities = JSON.parse(fs.readFileSync(path.join(DIST, 'cities.json'), 'utf8')).cities;
  const tokyo = JSON.parse(fs.readFileSync(path.join(DIST, 'tokyo-places.json'), 'utf8'));
  const osaka = JSON.parse(fs.readFileSync(path.join(DIST, 'osaka-places.json'), 'utf8'));
  const places = [...tokyo, ...osaka];

  const raw = 'tokyo:tokyo-01,tokyo-02,tokyo-06|tokyo-15,custom:阿夫利拉麵,<b>敘敘苑</b>|osaka:osaka-11,osaka-12';
  assert.deepEqual(T.detectAiCityIds(raw, cities), ['tokyo', 'osaka']);

  const parsed = T.parseAiPlanParam(raw, places, cities);
  assert.ok(parsed);
  assert.deepEqual(parsed.cityIds, ['tokyo', 'osaka']);
  assert.deepEqual(parsed.cityPlan, [{city: '東京', days: 2}, {city: '大阪', days: 1}]);
  assert.equal(parsed.matchedCount, 6);
  assert.equal(parsed.customCount, 2);
  assert.equal(parsed.days[1][1].custom, true);
  assert.equal(parsed.days[1][1].name, '阿夫利拉麵');
  assert.equal(parsed.days[1][2].name, '敘敘苑');

  const restored = T.restoreState({trip: {cityPlan: parsed.cityPlan}, days: parsed.days, day: 0}, places);
  assert.equal(restored.days.length, 3);
  assert.equal(restored.days[0].length, 3);
  assert.equal(restored.days[1].length, 3);
  assert.equal(restored.days[2].length, 2);

  const pasted = '這是幫你排好的東京行程！點這裡匯入：https://easytogo-jp.com/?ai=tokyo:tokyo-01,tokyo-02|tokyo-15,custom:%E9%98%BF%E5%A4%AB%E5%88%A9%E6%8B%89%E9%BA%B5。祝旅途愉快！';
  assert.equal(T.extractAiPlanFromText(pasted), 'tokyo:tokyo-01,tokyo-02|tokyo-15,custom:阿夫利拉麵');

  const rawTilde = 'tokyo:tokyo-01,tokyo-02~osaka:osaka-11,custom:一蘭拉麵';
  const parsedTilde = T.parseAiPlanParam(rawTilde, places, cities);
  assert.ok(parsedTilde);
  assert.deepEqual(parsedTilde.cityPlan, [{city: '東京', days: 1}, {city: '大阪', days: 1}]);
  assert.equal(parsedTilde.days[1][1].name, '一蘭拉麵');

  const rawChinese = 'tokyo:浅草寺,晴空塔~custom:涩谷SKY,custom:阿夫利拉麵';
  const parsedChinese = T.parseAiPlanParam(rawChinese, places, cities);
  assert.ok(parsedChinese);
  assert.equal(parsedChinese.matchedCount, 3);
  assert.equal(parsedChinese.customCount, 1);
  assert.equal(parsedChinese.days[0][0].id, 'tokyo-01');
  assert.equal(parsedChinese.days[0][1].id, 'tokyo-06');
  assert.equal(parsedChinese.days[1][0].id, 'tokyo-18');
  assert.equal(parsedChinese.days[1][1].custom, true);
  assert.equal(parsedChinese.days[1][1].name, '阿夫利拉麵');

  const card = T.buildAiPromptCard({id: 'tokyo', name_zh_hant: '東京'}, 3, {interests: '拉麵與夜景'});
  assert.match(card, /https:\/\/easytogo-jp\.com\/ai\/tokyo\.txt/);
  assert.match(card, /https:\/\/easytogo-jp\.com\/\?ai=tokyo:/);
});

test('Popular hotels dictionary, trilingual search, auto-area detection, map URL extraction, and AI hotel URL prefill all work', () => {
  const T = globalThis.TripUtils;
  const cities = JSON.parse(fs.readFileSync(path.join(DIST, 'cities.json'), 'utf8')).cities;
  const popDoc = JSON.parse(fs.readFileSync(path.join(DIST, 'popular-hotels.json'), 'utf8'));
  let totalHotels = 0;
  for (const c of cities) {
    const list = popDoc.hotels_by_city[c.name_zh_hant];
    assert.ok(Array.isArray(list) && list.length >= 20, `popular-hotels needs >=20 entries for ${c.name_zh_hant}`);
    totalHotels += list.length;
    for (const h of list) {
      assert.ok(h.zh && h.en && h.local, `Missing zh/en/local on hotel in ${c.name_zh_hant}: ${JSON.stringify(h)}`);
      assert.ok(c.hotel_areas.includes(h.area), `Invalid hotel area "${h.area}" for ${c.name_zh_hant}`);
    }
  }
  assert.ok(totalHotels >= 350, `Expected >=350 total hotels, got ${totalHotels}`);

  const tokyoHotels = popDoc.hotels_by_city['東京'];
  const seoulHotels = popDoc.hotels_by_city['首爾'];
  assert.ok(T.searchPopularHotels('gracery', tokyoHotels).some(h => h.zh.includes('格拉斯麗')));
  assert.ok(T.searchPopularHotels('グレイスリー', tokyoHotels).some(h => h.zh.includes('格拉斯麗')));
  assert.ok(T.searchPopularHotels('명동', seoulHotels).some(h => h.area === '明洞・乙支路'));
  assert.equal(T.searchPopularHotels('', tokyoHotels).length, 0);

  const tokyoAreas = cities.find(c => c.id === 'tokyo').hotel_areas;
  const seoulAreas = cities.find(c => c.id === 'seoul').hotel_areas;
  assert.equal(T.guessHotelArea('新宿格拉斯麗飯店', tokyoAreas, tokyoHotels), '新宿');
  assert.equal(T.guessHotelArea('APA Hotel 浅草站前', tokyoAreas, tokyoHotels), '上野・淺草');
  assert.equal(T.guessHotelArea('L7 Myeongdong by Lotte', seoulAreas, seoulHotels), '明洞・乙支路');

  const gmapsUrl = 'https://www.google.com/maps/place/Hotel+Gracery+Shinjuku/@35.6953,139.7019,17z';
  assert.equal(T.extractMapPlaceQuery(gmapsUrl), 'Hotel Gracery Shinjuku');
  assert.equal(T.hotelDestination({city: '東京', hotelAddress: gmapsUrl}), 'Hotel Gracery Shinjuku');
  assert.equal(T.hotelDirectMapUrl({hotelAddress: 'https://maps.app.goo.gl/abc123'}, 'google'), 'https://maps.app.goo.gl/abc123');
  assert.equal(T.hotelDirectMapUrl({hotelAddress: 'https://evil.example/x'}, 'google'), '');

  const meta = T.parseAiTripMeta('?ai=tokyo:tokyo-01&h=新宿格拉斯麗飯店&ap=NRT', '東京', tokyoAreas, tokyoHotels);
  assert.equal(meta.hotelName, '新宿格拉斯麗飯店');
  assert.equal(meta.hotelArea, '新宿');
  assert.equal(meta.arrivalAirport, 'NRT');
});

test('Quick voice/one-sentence planner parses multi-city, must-go landmarks, pace, and hotel hints cleanly', () => {
  const T = globalThis.TripUtils;
  const cities = JSON.parse(fs.readFileSync(path.join(DIST, 'cities.json'), 'utf8')).cities;
  const tokyo = JSON.parse(fs.readFileSync(path.join(DIST, 'tokyo-places.json'), 'utf8'));
  const osaka = JSON.parse(fs.readFileSync(path.join(DIST, 'osaka-places.json'), 'utf8'));
  const kyoto = JSON.parse(fs.readFileSync(path.join(DIST, 'kyoto-places.json'), 'utf8'));
  const routes = JSON.parse(fs.readFileSync(path.join(DIST, 'halfday-routes.json'), 'utf8'));
  const rankings = JSON.parse(fs.readFileSync(path.join(DIST, 'blogger-rankings.json'), 'utf8')).rankings;
  const pop = JSON.parse(fs.readFileSync(path.join(DIST, 'popular-hotels.json'), 'utf8')).hotels_by_city;

  const req1 = T.parseQuickPlanRequest('東京 3 天，帶媽媽想去淺草、晴空塔，住新宿，不想走太累', cities);
  assert.deepEqual(req1.cityIds, ['tokyo']);
  assert.equal(req1.totalDays, 3);
  assert.equal(req1.pace, 'relaxed');
  assert.equal(req1.accessible, true);
  assert.equal(req1.hotelHint, '新宿');

  const built1 = T.buildQuickPlanFromRequest(req1, tokyo, routes, rankings, cities, pop);
  assert.ok(built1);
  assert.equal(built1.days.length, 3);
  assert.ok(built1.days.every(d => d.length === 3));
  const flatIds1 = built1.days.flat().map(x => x.id);
  assert.ok(flatIds1.includes('tokyo-01'), 'Must include 淺草寺');
  assert.ok(flatIds1.includes('tokyo-06'), 'Must include 東京晴空塔');
  assert.equal(built1.hotels['東京']?.hotelArea, '新宿');

  const req2 = T.parseQuickPlanRequest('大阪跟京都玩 5 天，想去環球影城跟清水寺', cities);
  assert.deepEqual(req2.cityIds, ['osaka', 'kyoto']);
  assert.equal(req2.totalDays, 5);
  const built2 = T.buildQuickPlanFromRequest(req2, [...osaka, ...kyoto], routes, rankings, cities, pop);
  assert.ok(built2);
  assert.deepEqual(built2.cityPlan, [{city: '大阪', days: 3}, {city: '京都', days: 2}]);
  const flatIds2 = built2.days.flat().map(x => x.id);
  assert.ok(flatIds2.includes('osaka-51'), 'Must include USJ');
  assert.ok(flatIds2.includes('kyoto-01'), 'Must include 清水寺');
  assert.ok(!flatIds2.includes('kyoto-49'), 'Should not auto-pick far-suburb 天橋立 on standard urban Kyoto trip');

  // Negative preferences, dates, airport, light first day, custom food wish, and shuffle variant
  const req3 = T.parseQuickPlanRequest('東京 7/1到7/3，不要逛街，不去淺草寺，想吃敘敘苑，成田落地，下午落地', cities);
  assert.equal(req3.totalDays, 3);
  assert.equal(req3.arrivalAirport, 'NRT');
  assert.equal(req3.lightFirstDay, true);
  assert.ok(req3.excludeTags.includes('逛街購物'));
  assert.ok(!req3.tags.includes('逛街購物'));
  const built3 = T.buildQuickPlanFromRequest(req3, tokyo, routes, rankings, cities, pop);
  assert.ok(built3);
  assert.equal(built3.rawState.trip.arrivalAirport, 'NRT');
  assert.ok(!built3.days.flat().some(x => x.id === 'tokyo-01'), 'Excluded 淺草寺 must not appear');
  assert.ok(built3.days[0].some(x => x.custom && x.name === '敘敘苑'), 'Custom food wish 敘敘苑 should be inserted');
  const built3Alt = T.buildQuickPlanFromRequest(req3, tokyo, routes, rankings, cities, pop, {variant: 1});
  assert.notDeepEqual(built3.days.map(d => d.map(x => x.id)), built3Alt.days.map(d => d.map(x => x.id)), 'Shuffle variant should produce alternative stops');

  // Fuzzy Chinese matching in ?ai= URLs
  const fuzzyAi = T.parseAiPlanParam('tokyo:custom:阿美橫商店街,custom:東京都廳舍,custom:東京車站', tokyo, cities);
  assert.equal(fuzzyAi.matchedCount, 3);
  assert.equal(fuzzyAi.days[0][0].id, 'tokyo-12');
  assert.equal(fuzzyAi.days[0][1].id, 'tokyo-23');
  assert.equal(fuzzyAi.days[0][2].id, 'tokyo-27');
});
