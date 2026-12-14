const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'data/halfday-routes.json'), 'utf8');
const routes = JSON.parse(source);
assert.equal(fs.readFileSync(path.join(root, 'dist/halfday-routes.json'), 'utf8'), source, 'published route data matches curated source exactly');
assert.equal(routes.length, 8, 'has eight curated routes');
assert.equal(routes.filter(route => route.city === '東京').length, 4, 'has four Tokyo routes');
assert.equal(routes.filter(route => route.city === '大阪').length, 4, 'has four Osaka routes');

const catalogs = new Map([
  ['東京', JSON.parse(fs.readFileSync(path.join(root, 'dist/tokyo-places.json'), 'utf8'))],
  ['大阪', JSON.parse(fs.readFileSync(path.join(root, 'dist/osaka-places.json'), 'utf8'))]
]);
for (const route of routes) {
  const catalog = new Map(catalogs.get(route.city).map(place => [place.id, place]));
  const stops = route.stop_ids.map(id => catalog.get(id));
  assert.ok(stops.every(Boolean), `${route.id} uses only matching-city catalog stops`);
  assert.equal(stops.reduce((total, stop) => total + stop.stay_minutes, 0), route.total_stay_minutes, `${route.id} stay total is exact`);
}
