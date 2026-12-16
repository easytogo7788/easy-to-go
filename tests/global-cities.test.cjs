const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../dist/trip-utils.js');
const T = globalThis.TripUtils;
const cities = require('../dist/cities.json').cities;

test('cities.json is the thirteen-city source of truth and public catalog has 710 places', () => {
  assert.deepEqual(cities.map(city=>city.id), ['tokyo','osaka','fukuoka','okinawa','kyoto','hokkaido','aomori','kumamoto','nagoya','sendai','seoul','busan','jeju']);
  let total = 0;
  for (const city of cities) {
    for (const key of ['name_zh_hant','country_code','timezone_label','places_file','airports','hotel_areas','featured_ids','ranked_by_tag','blogger_search_terms']) assert.ok(city[key], `${city.id}:${key}`);
    const places = require(`../dist/${city.places_file.slice(2)}`);
    total += places.length;
    assert.ok(places.every(place=>place.city_id===city.id && place.city===city.name_zh_hant));
  }
  assert.equal(total,710);
  for (const cid of ['fukuoka','okinawa','kyoto','hokkaido','aomori','kumamoto','nagoya','sendai','seoul','busan','jeju']) {
    assert.equal(require(`../dist/${cid}-places.json`).length,50, `${cid} has 50 places`);
  }
  for (const krId of ['seoul','busan','jeju']) {
    const c = cities.find(x => x.id === krId);
    assert.equal(c.map_provider, 'naver');
    assert.equal(c.country_code, 'KR');
  }
});

test('Korea (Naver Map) routes and search never generate Google Maps URLs', () => {
  assert.equal(T.naverQuery('경복궁 Gyeongbokgung'), '경복궁');
  assert.equal(T.naverQuery('더현대 서울 The Hyundai Seoul'), '더현대 서울');
  assert.equal(T.naverQuery('N서울타워 N Seoul Tower'), 'N서울타워');
  const searchUrl = T.search('경복궁 Gyeongbokgung', 'naver');
  assert.ok(searchUrl.startsWith('https://map.naver.com/p/search/'), searchUrl);
  assert.ok(!searchUrl.includes('google.com'));
  const dirUrl = T.directions('경복궁 Gyeongbokgung', '북촌한옥마을 Bukchon Hanok', 'transit', 'naver');
  assert.ok(dirUrl.startsWith('https://map.naver.com/p/search/'), dirUrl);
  assert.ok(!dirUrl.includes('google.com'));
  const byId = new Map([['seoul-01', {id:'seoul-01', area:'鐘路', dining_hint:'蔘雞湯', map_query:'경복궁 Gyeongbokgung'}]]);
  const meal = T.mealContext([{id:'seoul-01', mins:120}, {meal:'lunch', mins:60}], 1, byId, '首爾', '맛집', 'naver');
  assert.ok(meal.url.startsWith('https://map.naver.com/p/search/'));
  assert.ok(decodeURIComponent(meal.url).includes('맛집'));
  assert.equal(T.isNaverMapUrl('https://map.naver.com/p/search/seoul'), true);
  assert.equal(T.isNaverMapUrl('https://evil.example/phish'), false);
});

test('generic cityPlan restores, retains hotels, and driving directions use Google Maps', () => {
  const places=[{id:'fukuoka-01',city:'福岡',stay_minutes:60},{id:'okinawa-01',city:'沖繩',stay_minutes:60}];
  const state=T.restoreState({trip:{cityPlan:[{city:'福岡',days:1},{city:'沖繩',days:1}],hotels:{'福岡':{hotelName:'博多飯店'},'沖繩':{hotelName:'那霸飯店'}}},days:[[{id:'fukuoka-01'}],[{id:'okinawa-01'}]]},places);
  assert.deepEqual([T.dayCity(state.trip,0),T.dayCity(state.trip,1)],['福岡','沖繩']);
  assert.equal(T.cityHotel(state.trip,'沖繩').hotelName,'那霸飯店');
  assert.equal(new URL(T.directions('福岡空港','美麗海','driving')).searchParams.get('travelmode'),'driving');
  assert.deepEqual(T.restoreState({trip:{tokyoDays:'1',osakaDays:'1'},days:[[],[]]},[{id:'tokyo-01',city:'東京'},{id:'osaka-01',city:'大阪'}]).trip.cityPlan,[{city:'東京',days:1},{city:'大阪',days:1}]);
});
