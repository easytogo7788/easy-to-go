const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

require('../dist/trip-utils.js');
const T = globalThis.TripUtils;

test('share tokens have one exported length limit and over-limit values are rejected', () => {
  assert.equal(T.MAX_SHARE_LEN, 32768);
  const oversized = 'a'.repeat(T.MAX_SHARE_LEN + 1);
  assert.ok(oversized.length > T.MAX_SHARE_LEN);
  assert.equal(T.decodeShare(oversized), null);
});

test('restoreState strictly bounds collections and sanitizes per-city hotels', () => {
  const places = Array.from({length: 205}, (_, index) => ({
    id: `tokyo-${index}`, city: '東京', stay_minutes: 30, map_query: `place ${index}`
  }));
  const oversized = ' x '.repeat(100);
  const raw = JSON.parse(`{"trip":{"people":"${'p'.repeat(60)}","flightOut":"${'f'.repeat(40)}","hotelName":"${'h'.repeat(100)}","hotels":{"東京":{"hotelName":" ${'n'.repeat(100)} ","hotelAddress":" ${'a'.repeat(200)} ","hotelArea":" ${'r'.repeat(60)} ","unexpected":"no"},"福岡":{"hotelName":"博多飯店","number":1},"惡意城市":{"hotelName":"no"},"__proto__":{"hotelName":"no"},"constructor":{"hotelName":"no"}}},"days":[[${Array.from({length:31}, (_, i) => `{"custom":true,"id":"custom-${i}","name":"${oversized}"}`).join(',')}]],"saved":[${places.map(p => `"${p.id}"`).join(',')}]} `);
  const state = T.restoreState(raw, places);
  assert.equal(state.days[0].length, T.MAX_STOPS_PER_DAY);
  assert.equal(state.saved.length, T.MAX_SAVED);
  assert.equal(state.trip.people.length, 40);
  assert.equal(state.trip.flightOut.length, 32);
  assert.equal(state.trip.hotelName.length, 80);
  assert.equal(Object.getPrototypeOf(state.trip.hotels), null);
  assert.deepEqual(Object.keys(state.trip.hotels).sort(), ['東京', '福岡']);
  assert.deepEqual(Object.keys(state.trip.hotels['東京']).sort(), ['hotelAddress', 'hotelArea', 'hotelName']);
  assert.equal(state.trip.hotels['東京'].hotelName.length, 80);
  assert.equal(state.trip.hotels['東京'].hotelAddress.length, 160);
  assert.equal(state.trip.hotels['東京'].hotelArea.length, 40);
  assert.equal(state.trip.hotels['福岡'].hotelName, '博多飯店');
});

test('only Google Maps URLs are preserved for custom stop links', () => {
  const byId = new Map();
  for (const url of [
    'https://maps.google.com/?q=tokyo',
    'https://www.google.com/maps/search/?api=1&query=tokyo',
    'https://maps.app.goo.gl/example'
  ]) assert.equal(T.isGoogleMapsUrl(url), true);
  assert.equal(T.isGoogleMapsUrl('https://evil.example/phish'), false);
  const unsafe = {custom:true, id:'custom-safe', name:'安全地點', area:'東京', map_query:'https://evil.example/phish'};
  assert.doesNotMatch(T.stopQuery(unsafe, byId, '東京'), /evil\.example/);
  assert.match(T.stopLink(unsafe, byId, '東京'), /^https:\/\/www\.google\.com\/maps\/search\//);
  const safe = {...unsafe, map_query:'https://maps.google.com/?q=tokyo'};
  assert.equal(T.stopLink(safe, byId, '東京'), safe.map_query);
});

test('Cloudflare Pages security headers are present and CSP is enforced for Umami Cloud', () => {
  const headers = fs.readFileSync(require.resolve('../dist/_headers'), 'utf8');
  for (const name of ['X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', 'Content-Security-Policy:']) {
    assert.match(headers, new RegExp(name));
  }
  assert.doesNotMatch(headers, /Content-Security-Policy-Report-Only/);
  assert.match(headers, /script-src 'self' https:\/\/cloud\.umami\.is;/);
  assert.match(headers, /connect-src 'self' https:\/\/cloud\.umami\.is https:\/\/gateway\.umami\.is https:\/\/api-gateway\.umami\.dev;/);
});
