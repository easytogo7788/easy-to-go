const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../dist/trip-utils.js');
const T = globalThis.TripUtils;

test('inclusive date plan and safe shortening', () => {
  assert.equal(T.dateCount('2028-02-28', '2028-03-01'), 3);
  assert.deepEqual(T.reconcileDays([[]], 3), [[], [], []]);
  assert.deepEqual(T.reconcileDays([[], [], []], 1), [[]]);
  assert.equal(T.reconcileDays([[], [{id:'x'}]], 1), null);
});

test('Japanese landing +60 minutes rolls over to next day and departure has independent airport', () => {
  const trip = {start:'2026-12-30', landing:'2026-12-31T23:35', arrivalAirport:'NRT', departure:'2027-01-02T11:00', departureAirport:'HND'};
  assert.equal(T.addMinutes(trip.landing, 60), '2027-01-01T00:35');
  assert.equal(T.flightForDay(trip, 1)[0].clearance, '2027-01-01T00:35');
  assert.equal(T.flightForDay(trip, 3)[0].airport, 'HND');
  assert.equal(T.flightForDay({...trip, departureAirport:''}, 3)[0].airport, '');
  assert.equal(T.addMinutes('2026-02-30T20:51', 60), '');
});

test('schedule notices use clearance and exact thresholds', () => {
  const warnings = (landing, departure, minutes) => T.dayWarnings(T.flightForDay({start:'2026-12-01', landing, departure}, 0), minutes);
  assert.deepEqual(warnings('2026-12-01T13:59','2026-12-01T12:00',360), []);
  assert.deepEqual(warnings('2026-12-01T14:00','2026-12-01T11:59',361), ['nearby','early-departure','busy']);
  assert.deepEqual(warnings('2026-12-01T19:00','',0), ['rest']);
});

test('only Google Maps directions with encoded endpoints', () => {
  const url = new URL(T.directions('成田国際空港', 'Hotel 東京 & 新宿', 'transit'));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(url.searchParams.get('api'), '1');
  assert.equal(url.searchParams.get('origin'), '成田国際空港');
  assert.equal(url.searchParams.get('destination'), 'Hotel 東京 & 新宿');
  assert.equal(url.searchParams.get('travelmode'), 'transit');
  assert.equal(T.directions('', '上野'), '');
});

test('secondary preference only changes order inside the main-tag matches', () => {
  const places = [{id:'01',tags:['a']},{id:'02',tags:['a','b']},{id:'03',tags:['b']},{id:'04',tags:['a','b']},{id:'05',tags:['a']}];
  const ids = (main, secondary) => T.rankPlaces(places, main, secondary, ['05','01','04']).map(p=>p.id);
  assert.deepEqual(ids('a',''), ['05','01','04','02']);
  assert.deepEqual(ids('a','b'), ['04','02','05','01']);
});

test('meal items persist with defaults and cannot duplicate a meal type on one day', () => {
  const raw = {days:[[{meal:'lunch', mins:75},{id:'tokyo-01',mins:45},{meal:'lunch',mins:100},{meal:'dinner',mins:0},{meal:'random'}]]};
  const state = T.restoreState(raw,[{id:'tokyo-01',stay_minutes:45}]);
  assert.deepEqual(state.days, [[{meal:'lunch',mins:75},{id:'tokyo-01',mins:45},{meal:'dinner',mins:90}]]);
  assert.deepEqual(T.durations(state.days[0]), {places:45, meals:165});
});

test('meal area uses nearest previous place and generates a generic nearby search', () => {
  const p = {id:'tokyo-01',area:'台東・淺草',dining_hint:'可先找蕎麥麵或定食。',map_query:'浅草寺'};
  const items = [{meal:'lunch'}, {id:p.id}, {meal:'dinner'}];
  const places = new Map([[p.id,p]]);
  assert.equal(T.mealContext(items,0,places), null);
  const result = T.mealContext(items,2,places);
  assert.equal(result.area,p.area);
  assert.equal(result.hint,p.dining_hint);
  const maps = new URL(result.url);
  assert.equal(maps.origin + maps.pathname,'https://www.google.com/maps/search/');
  assert.equal(maps.searchParams.get('query'),'浅草寺 周辺 レストラン');
});

test('legacy compatible stops and flight data migrate; stale and Osaka IDs are dropped', () => {
  const p = {id:'tokyo-01', stay_minutes:45};
  const state = T.restoreState({days:[[{id:'t1', mins:85},{id:'unknown-old-stop'},{id:'o1'}]], day:99, trip:{start:'2026-12-01', end:'2026-12-02', arrival:'2026-12-01T15:00', arrivalAirport:'成田 NRT'}}, [p]);
  assert.deepEqual(state.days, [[{id:p.id, mins:85}], []]);
  assert.equal(state.day, 1);
  assert.equal(state.trip.landing, '2026-12-01T15:00');
  assert.equal(state.trip.arrivalAirport, 'NRT');
  assert.equal(state.trip.departureAirport, '');
});
