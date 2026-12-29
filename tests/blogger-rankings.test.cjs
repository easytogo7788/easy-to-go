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
  assert.equal(result.all.consensus_tier, 'editorial');
});

test('ranking fairness filters coupon noise and down-weights heavy affiliate or sponsored posts', () => {
  const code = String.raw`
import importlib.util, json
s=importlib.util.spec_from_file_location('rank', 'scripts/sync-blogger-rankings.py')
m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
noise_body_only = m.is_noise_article('2026唐吉訶德折價券總整理', False)
noise_in_title = m.is_noise_article('表參道折價券與散步攻略', True)
aff_sponsored = m.detect_affiliate_weight('淺草寺一日遊（合作文）', '<p>hello</p>')
aff_links = m.detect_affiliate_weight('東京自由行', ' '.join(['https://www.klook.com/zh-TW/a'] * 5))
aff_clean = m.detect_affiliate_weight('淺草寺散步日記', '<p>https://www.klook.com/zh-TW/a</p>')
votes = [
  {'place_id':'tokyo-17','blog_id':'a','blog_name':'A','title':'2026唐吉訶德折價券總整理','url':'https://a/1','updated_at':'2026-12-14','title_match':False,'affiliate_weight':1.0},
  {'place_id':'tokyo-17','blog_id':'b','blog_name':'B','title':'表參道建築散步','url':'https://b/1','updated_at':'2026-12-14','title_match':True,'affiliate_weight':0.5},
  {'place_id':'tokyo-17','blog_id':'c','blog_name':'C','title':'表參道咖啡','url':'https://c/1','updated_at':'2026-12-14','title_match':True,'affiliate_weight':1.0},
  {'place_id':'tokyo-17','blog_id':'d','blog_name':'D','title':'表參道逛街','url':'https://d/1','updated_at':'2026-12-14','title_match':False,'affiliate_weight':1.0},
]
scored = m.score_posts(votes, m.dt.date(2026,12,14))['tokyo-17']
print(json.dumps({'noise_body_only':noise_body_only,'noise_in_title':noise_in_title,'aff_sponsored':aff_sponsored,'aff_links':aff_links,'aff_clean':aff_clean,'scored':scored}))
`;
  const res = JSON.parse(execFileSync('/usr/bin/python3', ['-c', code], {cwd: root, encoding: 'utf8'}));
  assert.equal(res.noise_body_only, true);
  assert.equal(res.noise_in_title, false);
  assert.equal(res.aff_sponsored, 0.5);
  assert.equal(res.aff_links, 0.5);
  assert.equal(res.aff_clean, 1.0);
  assert.equal(res.scored.total_bloggers, 3);
  assert.equal(res.scored.consensus_tier, 'consensus');
  assert.equal(res.scored.score, 3.25);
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
