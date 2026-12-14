const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const catalog = JSON.parse(read('dist/tokyo-places.json'));
const reviewed = read('docs/東京80個目的地審閱清單.csv').trim().split(/\r?\n/).slice(1).map(row => row.split(','));
const expanded = new Map(read('research/tokyo-32-expansion-candidates.md').split(/\r?\n/)
  .filter(row=>/^\| \d+ \|/.test(row)).map(row=>row.slice(1,-1).split('|').map(v=>v.trim()))
  .map(([,name,area,tags,stay,reason,booking,official,source,region])=>[name,{area,tags,stay,reason,booking,official,source,region}]));

test('the public JSON has exactly 80 approved destinations with stable distinct IDs', () => {
  assert.equal(catalog.length,80);
  assert.equal(new Set(catalog.map(p=>p.id)).size,80);
  assert.deepEqual(catalog.map(p=>p.name_zh_hant),reviewed.map(r=>r[1]));
  assert.ok(catalog.every(p=>p.city==='東京' && p.public_pick===true));
});

test('approved Golden Gai replaces Hibiya and neither standalone restaurant is public', () => {
  const names = catalog.map(p=>p.name_zh_hant);
  assert.equal(names.filter(n=>n==='新宿黃金街').length,1);
  assert.ok(names.every(n=>!n.includes('Park View Garden')&&!n.includes('淺草牛かつ')&&!n.includes('壽司大')));
});

test('expanded public entries reproduce approved fields and link to existing licensed assets', () => {
  const byName = new Map(catalog.map(p=>[p.name_zh_hant,p]));
  assert.equal(expanded.size,38);
  assert.equal(reviewed.filter(r=>r[4]!=='既有公開地點').length,32);
  for(const [,name,tags,area,status,booking,official,source] of reviewed) {
    const p = byName.get(name);
    assert.ok(p, `Missing approved place: ${name}`);
    assert.deepEqual(p.tags,tags.split('、'));
    assert.equal(p.area,area);
    assert.deepEqual(p.source_urls,source.split('；'));
    if(status==='既有公開地點') continue;
    const row = expanded.get(name);
    assert.ok(row);
    assert.equal(p.reason,row.reason);
    assert.equal(p.stay_minutes,Number(row.stay));
    assert.equal(p.requires_reservation,booking==='是');
    assert.equal(p.official_url,official);
    assert.equal(p.planning_note,row.region);
    assert.match(p.image.url,/^assets\/(?:locations\/tokyo-\d+|[a-z-]+)\.webp$/);
    assert.ok(p.image.license_url.startsWith('https://'));
    assert.ok(fs.existsSync(path.join(__dirname,'..','dist',p.image.url)));
    assert.ok(p.map_query && p.dining_hint);
  }
});
