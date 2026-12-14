const test=require('node:test');
const assert=require('node:assert/strict');
const rows=require('../dist/tokyo-places.json');
const archive=require('../dist/tokyo-archived-places.json');
const removed=['龜戶天神社','小石川後樂園','六義園','富岡八幡宮','晴海碼頭公園','KITTE 丸之內屋頂花園'];
const additions={
  '月島文字燒街':['美食街區'], '新宿回憶橫丁':['美食街區'], '吉祥寺口琴橫丁':['美食街區','逛街購物'],
  'Animate 池袋總店':['動漫・遊戲','逛街購物'], '杉並動畫博物館':['動漫・遊戲','美術館・展覽'],
  '東京動漫中心 in DNP PLAZA SHIBUYA':['動漫・遊戲','美術館・展覽']
};

test('v2 retains exactly 80 public locations and removes all six retired locations',()=>{
  assert.equal(rows.length,80);
  assert.equal(new Set(rows.map(p=>p.name_zh_hant)).size,80);
  assert.deepEqual(rows.map(p=>p.name_zh_hant).filter(n=>removed.includes(n)),[]);
  assert.ok(rows.every(p=>p.public_pick===true && !['淺草牛かつ','壽司大（豐洲市場店）'].includes(p.name_zh_hant)));
});

test('v2 publishes all six replacements with exactly the approved tags and complete planning data',()=>{
  const byName=new Map(rows.map(p=>[p.name_zh_hant,p]));
  assert.deepEqual(Object.keys(additions).filter(name=>!byName.has(name)),[]);
  for(const [name,tags] of Object.entries(additions)) {
    const p=byName.get(name);
    assert.deepEqual(p.tags,tags);
    for(const field of ['area','reason','map_query','dining_hint','planning_area']) assert.ok(p[field]?.trim(),`${name}: ${field}`);
    assert.ok(Number.isInteger(p.stay_minutes)&&p.stay_minutes>0);
    assert.equal(typeof p.requires_reservation,'boolean');
    assert.ok(p.source_urls.length&&[p.official_url,...p.source_urls].every(url=>new URL(url).protocol==='https:'));
    assert.match(p.image.url,/^assets\/(?:locations\/tokyo-\d+|[a-z-]+)\.webp$/);
    assert.ok(p.image.license_url.startsWith('https://'));
  }
  for(const [tag,count] of [['美食街區',11],['動漫・遊戲',10],['文青散步',32]]) assert.equal(rows.filter(p=>p.tags.includes(tag)).length,count,tag);
});

test('retired destinations retain their original saved itinerary IDs and are not reassigned',()=>{
  for(const [id,name] of Object.entries({'tokyo-59':removed[0],'tokyo-61':removed[1],'tokyo-62':removed[2],'tokyo-64':removed[3],'tokyo-79':removed[4],'tokyo-77':removed[5]})) {
    const saved=archive.find(p=>p.id===id);
    assert.equal(saved?.name_zh_hant,name,id);
    assert.equal(saved.public_pick,false);
    assert.ok(!rows.some(p=>p.id===id));
  }
});
