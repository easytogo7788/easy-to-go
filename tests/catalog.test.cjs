const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const schema = require('../data/place.schema.json');
function read(name) { return fs.readFileSync(path.join(__dirname, '..', name), 'utf8'); }

test('original 50 research rows keep their IDs, map data and archive status', () => {
  const rows = read('research/tokyo-50-candidates.md').split('\n').filter(s => /^\| \d+ \|/.test(s))
    .map(s => s.slice(1, -1).split('|').map(x => x.trim()));
  const publicPlaces = JSON.parse(read('dist/tokyo-places.json'));
  const archive = JSON.parse(read('dist/tokyo-archived-places.json'));
  assert.deepEqual(archive.filter(p=>Number(p.id.slice(6))<=50).map(p=>p.id), ['tokyo-04','tokyo-44']);
  const places = [...publicPlaces,...archive].filter(p=>Number(p.id.slice(6))<=50).sort((a,b)=>a.id.localeCompare(b.id));
  const allowed = schema.properties.tags.items.enum;
  assert.equal(places.length, 50);
  assert.equal(new Set(places.map(p => p.id)).size, 50);
  assert.deepEqual(places.filter(p=>p.public_pick===false).map(p=>p.id), ['tokyo-04','tokyo-44']);
  assert.equal(places.filter(p=>p.public_pick===true).length, 48);
  assert.ok(places.every(p=>typeof p.dining_hint==='string' && p.dining_hint.length > 6));
  assert.deepEqual(new Set(places.flatMap(p => p.tags)), new Set(allowed));
  for (const [i, p] of places.entries()) {
    const [id, name, area, tags, stay, reason, urls] = rows[i];
    assert.equal(p.id, `tokyo-${id.padStart(2, '0')}`);
    assert.equal(p.city, '東京');
    assert.equal(p.name_zh_hant, name);
    assert.equal(p.area, area);
    assert.deepEqual(p.tags, tags.split('、'));
    assert.equal(p.stay_minutes, Number(stay));
    assert.equal(p.reason, reason);
    assert.deepEqual(p.source_urls, urls.split(' · '));
    assert.ok(p.source_urls.every(url => new URL(url).protocol === 'https:'));
    assert.match(p.checked_at, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(p.map_query.length > 2);
    assert.match(p.image.url, /^assets\/(?:locations\/tokyo-\d+|[a-z-]+)\.webp$/);
    assert.ok(new URL(p.image.source_url).protocol === 'https:');
    assert.ok(p.image.credit && p.image.license_note && (p.image.kind==='real' || p.image.license_note.includes('商用')));
    const bytes = fs.readFileSync(path.join(__dirname,'..','dist',p.image.url));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
  }
});
