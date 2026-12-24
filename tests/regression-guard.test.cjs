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
