const fs = require('node:fs');
const path = require('node:path');
const schema = require('../data/place.schema.json');
const dining = require('../data/tokyo-dining.json');
const planning = require('../data/tokyo-planning-areas.json');
const areaById = new Map();
for (const [area, ids] of Object.entries(planning.areas)) for (const n of ids) {
  const id = `tokyo-${String(n).padStart(2,'0')}`;
  if (areaById.has(id)) throw new Error(`Duplicate planning area for ${id}`);
  areaById.set(id,area);
}
const diningHints = new Map();
for (const {entries, hint} of dining.areas) {
  for (const id of entries) {
    if (diningHints.has(id)) throw new Error(`Duplicate dining hint for candidate ${id}`);
    diningHints.set(id,hint);
  }
}
const {images, license_url, license_note} = require('../data/editorial-images.json');
function photoFor(tags) {
  const rules = [['美食必吃','food'], ['夜景・展望台','night'], ['美術館・展覽','architecture'], ['文青散步','garden'], ['經典景點','classic'], ['逛街購物','architecture'], ['動漫・遊戲','architecture'], ['親子景點','garden']];
  const picked = images[rules.find(([tag]) => tags.includes(tag))[1]];
  return {...picked, license_url, license_note};
}
const root = path.resolve(__dirname, '..');
const checked = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(checked || '') || new Date(checked).toJSON()?.slice(0,10) !== checked) {
  throw new Error('Usage: node scripts/build-catalog.cjs YYYY-MM-DD (date reviewed against research)');
}
// Stable research IDs; use distinct names/entrances instead of generic complex names.
const queries = `浅草寺|浅草 仲見世商店街 雷門|かっぱ橋道具街|浅草牛かつ 雷門|隅田公園 台東区|東京スカイツリー|すみだ水族館|上野恩賜公園|上野動物園 正門|東京国立博物館|国立科学博物館 上野|アメ横商店街|谷中銀座商店街|根津神社|明治神宮 南参道 鳥居|原宿 竹下通り|表参道 東京 神宮前|SHIBUYA SKY|渋谷スクランブル交差点|渋谷PARCO|代々木公園 原宿門|新宿御苑 新宿門|東京都庁 展望室|花園神社 新宿|ワーナー ブラザース スタジオツアー東京|サンシャイン水族館|東京駅 丸の内中央口|皇居東御苑 大手門|GINZA SIX|歌舞伎座 東京|築地場外市場|JR秋葉原駅 電気街口|東京キャラクターストリート 東京駅一番街|東京タワー|増上寺|麻布台ヒルズ|チームラボボーダレス 麻布台ヒルズ|東京シティビュー 六本木ヒルズ|国立新美術館|お台場海浜公園|東京ジョイポリス|チームラボプラネッツ TOKYO 豊洲|豊洲 千客万来|寿司大 豊洲市場|清澄庭園|下北沢駅 東京|目黒川 桜並木 中目黒駅|井の頭恩賜公園 吉祥寺|三鷹の森ジブリ美術館|昭和記念公園 西立川口`.split('|');
const source = fs.readFileSync(path.join(root, 'research/tokyo-50-candidates.md'), 'utf8');
const rows = source.split(/\r?\n/).filter(line => /^\| \d+ \|/.test(line));
if (rows.length !== 50 || queries.length !== 50) throw new Error('Expected 50 Tokyo entries');
const places = rows.map((row, index) => {
  const [seq, name, area, rawTags, stay, reason, urls] = row.slice(1,-1).split('|').map(s => s.trim());
  const tags = rawTags.split('、');
  const source_urls = urls.split(' · ');
  if (Number(seq) !== index + 1 || !name || !area || !reason || !tags.every(t => schema.properties.tags.items.enum.includes(t)) || !source_urls.every(s => new URL(s).protocol === 'https:')) throw new Error(`Invalid research row ${seq}`);
  const dining_hint = diningHints.get(Number(seq));
  if (!dining_hint) throw new Error(`Missing dining hint for candidate ${seq}`);
  return {id:`tokyo-${seq.padStart(2,'0')}`, name_zh_hant:name, city:'東京', area, tags, stay_minutes:Number(stay), reason, source_urls, checked_at:checked, map_query:queries[index], image:photoFor(tags), public_pick:!dining.private_entries.includes(Number(seq)), dining_hint};
});
// Review CSV controls public membership, order and approved fields. Research supplies editorial copy.
const reviewed = fs.readFileSync(path.join(root,'docs/東京80個目的地審閱清單.csv'),'utf8').trim().split(/\r?\n/);
if (reviewed.shift().replace(/^\uFEFF/,'') !== '序號,地點,固定標籤,區域,狀態,需預約,官方連結,攻略來源' || reviewed.length !== 80) {
  throw new Error('Reviewed CSV must contain exactly 80 destinations');
}
const expansionRows = fs.readFileSync(path.join(root,'research/tokyo-32-expansion-candidates.md'),'utf8')
  .split(/\r?\n/).filter(row => /^\| \d+ \|/.test(row));
// Search terms, not verified coordinates. Keep scopes distinct for places sharing a building or station.
const addedQueries = `蔵前駅 東京 蔵前散策|神田神保町 古書店街|兵庫横丁 神楽坂|高円寺純情商店街|中野ブロードウェイ|代官山 蔦屋書店|柴又帝釈天 題経寺|葛飾区 山本亭|亀戸天神社|巣鴨地蔵通り商店街|小石川後楽園|六義園 正門|浜離宮恩賜庭園 大手門|富岡八幡宮 深川|深川江戸資料館|江戸東京たてもの園|根津美術館 南青山|森美術館 六本木ヒルズ|21_21 DESIGN SIGHT|東京国立近代美術館 竹橋|すみだ北斎美術館|東京都現代美術館 木場公園|マクセル アクアパーク品川|東京ドームシティ アトラクションズ|サンリオピューロランド|東京おもちゃ美術館 四谷|KITTEガーデン 丸の内|恵比寿ガーデンプレイスタワー スカイラウンジ|晴海ふ頭公園|新宿ゴールデン街|あらかわ遊園|高尾山口駅`.split('|');
if (expansionRows.length !== 38 || addedQueries.length !== 32) throw new Error('Expected 32 original and 6 replacement research entries');
const expansion = new Map(expansionRows.map((row,i) => {
  const [seq, name, area, tags, stay, reason, booking, official, source, region, query, diningHint] = row.slice(1,-1).split('|').map(s=>s.trim());
  if (Number(seq) !== i + 1 || !name || !reason || !region || !Number.isInteger(Number(stay)) || Number(stay)<15) throw new Error(`Invalid expansion row ${seq}`);
  return [name, {id:`tokyo-${51+i}`, area, tags, stay_minutes:Number(stay), reason, booking, official, source, planning_area:region, map_query:query || addedQueries[i], dining_hint:diningHint}];
}));
const legacy = new Map(places.filter(p=>p.public_pick).map(p=>[p.name_zh_hant,p]));
const publicPlaces = reviewed.map((line,i) => {
  // The reviewed CSV is an eight-column, unquoted export; fail closed on format changes.
  const cells = line.split(',');
  const [seq, name, rawTags, area, status, booking, official, sources] = cells;
  const tags = rawTags?.split('、');
  const source_urls = sources?.split('；');
  const https = value => new URL(value).protocol==='https:';
  if (cells.length!==8 || Number(seq)!==i+1 || !name || !area || !tags.every(tag=>schema.properties.tags.items.enum.includes(tag)) || !source_urls.every(https)) throw new Error(`Invalid reviewed row ${i+1}`);
  if (status === '既有公開地點' && legacy.has(name)) return {...legacy.get(name), area, tags, source_urls};
  const extra = expansion.get(name);
  if (status !== '新增候選（未上架）' || !extra || extra.area!==area || extra.tags!==rawTags || extra.booking!==booking || extra.official!==official || extra.source!==sources || !['是','否'].includes(booking) || !https(official)) {
    throw new Error(`Review CSV and research disagree on ${name}`);
  }
  const hint = extra.dining_hint || places.find(p=>p.area===area)?.dining_hint || (tags.includes('美食必吃')
    ? '可沿街看餐飲選擇與門口價目，再決定是否停留；不指定店家。'
    : `可在${area.split('・').at(-1)}一帶找定食、簡餐或小吃；想縮短步行，先看往下一站方向的選項。`);
  return {id:extra.id, name_zh_hant:name, city:'東京', area, tags, stay_minutes:extra.stay_minutes, reason:extra.reason, source_urls,
    checked_at:checked, map_query:extra.map_query, image:photoFor(tags), public_pick:true, dining_hint:hint,
    requires_reservation:booking==='是', official_url:official, planning_area:extra.planning_area};
});
if (new Set(publicPlaces.map(p=>p.name_zh_hant)).size !== 80 || new Set(publicPlaces.map(p=>p.id)).size !== 80 ||
    !publicPlaces.some(p=>p.name_zh_hant==='新宿黃金街') || publicPlaces.some(p=>p.name_zh_hant.includes('Park View Garden'))) throw new Error('Public destination list failed review checks');
function writeCatalog(file, entries) {
  const catalog = entries.map(({planning_area:planning_note,...place}) => {
    const planning_area = areaById.get(place.id);
    if (!planning_area) throw new Error(`Missing planning area for ${place.id}`);
    return {...place, planning_area, ...(planning_note ? {planning_note} : {}),
      ...(planning.evening_places.includes(Number(place.id.slice(6))) ? {evening_activity:true} : {})};
  });
  fs.writeFileSync(path.join(root,'dist',file), `${JSON.stringify(catalog, null, 2)}\n`);
}
const {entries:imagesById} = require('../data/tokyo-image-ledger.json');
if (Object.keys(imagesById).length !== publicPlaces.length || publicPlaces.some(p=>!imagesById[p.id])) throw new Error('Image ledger must cover every public place');
const visitInfo = require('../data/tokyo-visit-info.json');
writeCatalog('tokyo-places.json',publicPlaces.map(p=>{
  const visit = visitInfo[p.id] || {reservation_note:p.requires_reservation?'入場須預約，請先查官方場次。':'一般參觀無須預約；展覽及活動另查。'};
  const out={...p,...visit,image:imagesById[p.id]};
  if(!out.official_url || !out.reservation_note) throw Error(`Missing visit information for ${p.id}`);
  return out;
}));
const active = new Set(publicPlaces.map(p=>p.id));
const retired = [...expansion.entries()].filter(([,row])=>!active.has(row.id)).map(([name,row])=>{
  const tags = row.tags.split('、');
  return {id:row.id, name_zh_hant:name, city:'東京', area:row.area, tags, stay_minutes:row.stay_minutes,
    reason:row.reason, source_urls:[row.source], checked_at:checked, map_query:row.map_query, image:photoFor(tags),
    public_pick:false, dining_hint:places.find(p=>p.area===row.area)?.dining_hint || `可在${row.area.split('・').at(-1)}附近找餐點。`,
    requires_reservation:row.booking==='是', official_url:row.official, planning_area:row.planning_area};
});
const archive = [...places.filter(p=>!p.public_pick), ...retired];
writeCatalog('tokyo-archived-places.json',archive);
console.log(`Generated ${publicPlaces.length} public Tokyo destinations; ${archive.length} entries archived for saved itineraries only.`);
