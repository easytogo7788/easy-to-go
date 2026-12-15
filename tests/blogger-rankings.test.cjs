const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

test('scoring keeps one best vote, applies title/half-life, and guards batch edits', () => {
  const code = String.raw`
import importlib.util, json
s=importlib.util.spec_from_file_location('rank', 'scripts/sync-blogger-rankings.py')
m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
posts=[{'modified':'2026-12-01','date':'2025-01-01'} for _ in range(10)]
guard=m.apply_batch_edit_guard(posts)
votes=[
 {'place_id':'tokyo-01','blog_id':'one','blog_name':'One','title':'new','url':'https://x/new','updated_at':'2026-12-14','title_match':False},
 {'place_id':'tokyo-01','blog_id':'one','blog_name':'One','title':'old title','url':'https://x/old','updated_at':'2025-12-14','title_match':True},
 {'place_id':'tokyo-01','blog_id':'two','blog_name':'Two','title':'title','url':'https://y','updated_at':'2026-12-14','title_match':True},
]
single=m.score_posts([votes[2]], m.dt.date(2026,12,14))['tokyo-01']['score']
decay=m.score_posts([{**votes[0], 'updated_at':'2025-12-14'}], m.dt.date(2026,12,14))['tokyo-01']['score']
all=m.score_posts(votes, m.dt.date(2026,12,14))['tokyo-01']
print(json.dumps({'guard':guard[0]['updated_at'], 'single':single, 'decay':decay, 'all':all}))
`;
  const result = JSON.parse(execFileSync('/usr/bin/python3', ['-c', code], {cwd: root, encoding: 'utf8'}));
  assert.equal(result.guard, '2025-01-01');
  assert.equal(result.single, 1.5);
  assert.equal(result.decay, 0.5);
  assert.equal(result.all.total_bloggers, 2);
  assert.equal(result.all.recent_bloggers, 2);
  assert.equal(result.all.score, 2.5);
});

test('generated rankings only contain allowed metadata for valid catalog places', () => {
  const payload = read('dist/blogger-rankings.json');
  const cityList = read('dist/cities.json').cities;
  const places = cityList.flatMap(city => read(`dist/${city.places_file.replace(/^\.\//, '')}`));
  const cities = new Map(places.map(place => [place.id, place.city]));
  assert.equal(payload.source_count, 47);
  assert.ok(payload.active_sources_hit > 0);
  assert.ok(payload.posts_scanned > 0);
  const counts = new Map(cityList.map(city => [city.name_zh_hant, 0]));
  for (const [id, ranking] of Object.entries(payload.rankings)) {
    assert.ok(cities.has(id), `unknown place id ${id}`);
    counts.set(cities.get(id), counts.get(cities.get(id)) + 1);
    assert.ok(ranking.total_bloggers > 0);
    assert.ok(ranking.recent_bloggers >= 0 && ranking.recent_bloggers <= ranking.total_bloggers);
    assert.equal(typeof ranking.score, 'number');
    for (const post of ranking.top_posts) {
      assert.deepEqual(Object.keys(post).sort(), ['blog_name', 'title', 'updated_at', 'url']);
      assert.ok(post.title && post.url && post.updated_at);
      assert.ok(!Object.keys(post).some(key => /body|content|excerpt|image/i.test(key)));
    }
  }
  // A polite live crawl may legitimately find no current article for a city;
  // its city is still present in the query configuration and catalog.
  assert.ok([...counts.values()].some(Boolean), 'expected at least one live ranking');
  assert.ok(!JSON.stringify(payload).match(/"(?:body|content|excerpt|image)"\s*:/i));
});
