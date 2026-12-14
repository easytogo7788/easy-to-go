const fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'..');
const schema=require('../data/place.schema.json');
const text=fs.readFileSync(path.join(root,'research/osaka-80-candidates.md'),'utf8');
const rows=text.split(/\r?\n/).filter(l=>/^\| osaka-\d{2} \|/.test(l));
const url=cell=>{const u=cell.match(/^\[[^\]]+\]\((https:\/\/[^\s)]+)\)$/)?.[1]; if(!u)throw Error(`Invalid source ${cell}`); return u;};
if(rows.length!==80)throw Error('Expected exactly 80 reviewed Osaka entries');
const places=rows.map((row,i)=>{
 const cols=row.trim().slice(1,-1).split('|').map(c=>c.trim());
 const [id,name_zh_hant,area,planning_area,tagText,stay,reason,map_query,reservation_note,official,guide]=cols;
 if(cols.length!==11||cols.some(v=>!v)||id!==`osaka-${String(i+1).padStart(2,'0')}`)throw Error(`Invalid reviewed row ${i+1}`);
 const tags=tagText.split('、'), stay_minutes=Number(stay);
 if(tags.length>3||new Set(tags).size!==tags.length||tags.some(t=>!schema.properties.tags.items.enum.includes(t))||!Number.isInteger(stay_minutes)||stay_minutes<15||reason.length>80)throw Error(`Invalid tags, stay or reason for ${id}`);
 return {id,name_zh_hant,city:'大阪',area,planning_area,tags,stay_minutes,reason,map_query,reservation_note,requires_reservation:/^是|^需日期指定/.test(reservation_note),official_url:url(official),source_urls:[url(guide)],checked_at:'2026-12-10',public_pick:true,dining_hint:`可在${planning_area}一帶找定食、小吃或商場餐飲；依下一站方向挑選，不指定店家。`};
});
for(const key of ['id','name_zh_hant','map_query'])if(new Set(places.map(p=>p[key].normalize('NFKC'))).size!==80)throw Error(`Duplicate ${key}`);
fs.writeFileSync(path.join(root,'dist/osaka-places.json'),JSON.stringify(places,null,2)+'\n');
console.log(`Generated ${places.length} reviewed Osaka places without images`);
