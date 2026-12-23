const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const places=require('../dist/tokyo-places.json');
const fair=/^https:\/\/creativecommons\.org\/(?:licenses\/by(?:-sa)?\/(?:[1-4]\.0|2\.5)|publicdomain\/(?:zero|mark)\/1\.0)\/$/;

test('every public place has a matching audited local WebP real image with a safe license',()=>{
  const ledger=JSON.parse(fs.readFileSync(path.join(root,'data/tokyo-image-ledger.json'),'utf8'));
  assert.equal(places.length,80);
  assert.deepEqual(Object.keys(ledger.entries).sort(),places.map(p=>p.id).sort());
  for(const p of places){
    const image=ledger.entries[p.id];
    assert.deepEqual(p.image,image);
    assert.equal(image.kind,'real',`${p.id}: must use a real location photo`);
    assert.match(image.url,/^assets\/locations\/tokyo-\d+\.webp$/);
    const bytes=fs.readFileSync(path.join(root,'dist',image.url));
    assert.equal(bytes.subarray(8,12).toString(),'WEBP');
    assert.equal(bytes.length,image.bytes);
    assert.ok(bytes.length<=160000);
    for(const f of ['credit','risk','subject','license_url','source_url']) assert.ok(image[f],`${p.id}: ${f}`);
    assert.match(image.source_url,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(image.original_url,/^https:\/\/upload\.wikimedia\.org\//);
    assert.match(image.license_url,fair);
    assert.match(image.downloaded_at,/^\d{4}-\d\d-\d\d$/);
    assert.ok(image.original_width>=640&&image.original_height>=360);
    assert.ok(!image.pending_reason);
  }
});

test('published cards identify all 80 real images including the safe teamLab exterior',()=>{
  assert.equal(places.filter(p=>p.image.kind==='real').length,80);
  const teamlab=places.find(p=>p.id==='tokyo-37');
  assert.equal(teamlab.image.kind,'real');
  assert.match(teamlab.image.subject,/麻布台/);
  assert.ok(!teamlab.image.pending_reason);
  const app=fs.readFileSync(path.join(root,'dist/app.js'),'utf8');
  for(const marker of ['地點實景','loading="lazy"','decoding="async"','圖片授權']) assert.ok(app.includes(marker));
});
