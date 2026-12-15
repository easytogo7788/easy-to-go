const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'data/halfday-routes.json'), 'utf8');
const routes = JSON.parse(source);
assert.equal(fs.readFileSync(path.join(root, 'dist/halfday-routes.json'), 'utf8'), source, 'published route data matches curated source exactly');
const cityList = JSON.parse(fs.readFileSync(path.join(root, 'dist/cities.json'), 'utf8')).cities;
assert.equal(routes.length, cityList.length * 4, `has ${cityList.length * 4} curated routes`);
for (const city of cityList) assert.equal(routes.filter(route => route.city === city.name_zh_hant).length, 4, `has four ${city.name_zh_hant} routes`);

const catalogs = new Map(
  cityList.map(city => [
    city.name_zh_hant,
    JSON.parse(fs.readFileSync(path.join(root, 'dist', city.places_file.replace(/^\.\//, '')), 'utf8'))
  ])
);
for (const route of routes) {
  assert.ok(route.city_id, `${route.id} has city_id`);
  const catalog = new Map(catalogs.get(route.city).map(place => [place.id, place]));
  const stops = route.stop_ids.map(id => catalog.get(id));
  assert.ok(stops.every(Boolean), `${route.id} uses only matching-city catalog stops`);
  assert.equal(stops.reduce((total, stop) => total + stop.stay_minutes, 0), route.total_stay_minutes, `${route.id} stay total is exact`);
}
