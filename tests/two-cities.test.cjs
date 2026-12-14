const test=require('node:test'), a=require('node:assert/strict'), fs=require('node:fs');
require('../dist/trip-utils.js'); const T=globalThis.TripUtils;
const tokyo=require('../dist/tokyo-places.json');
const osakaLedger=require('../data/osaka-image-ledger.json').entries;
const sample=[{id:'tokyo-01',city:'東京',stay_minutes:45},{id:'osaka-01',city:'大阪',stay_minutes:75,tags:['夜景・展望台'],map_query:'梅田'}];
test('160 approved public places; Osaka metadata and audited local images match review',()=>{
 const osaka=JSON.parse(fs.readFileSync(require.resolve('../research/osaka-80-candidates.md').replace('/research/osaka-80-candidates.md','/dist/osaka-places.json'),'utf8'));
 const rows=fs.readFileSync(require.resolve('../research/osaka-80-candidates.md'),'utf8').split('\n').filter(l=>/^\| osaka-\d{2} \|/.test(l));
 a.equal(tokyo.length,80); a.equal(osaka.length,80); a.equal(rows.length,80);
 a.equal(new Set([...tokyo,...osaka].map(p=>p.id)).size,160);
 for(const [i,p] of osaka.entries()) {const [id,name,area,region,tags,stay,reason,query,booking,official,guide]=rows[i].trim().slice(1,-1).split('|').map(s=>s.trim()); a.deepEqual([p.id,p.name_zh_hant,p.area,p.planning_area,p.tags,p.stay_minutes,p.reason,p.map_query,p.reservation_note],[id,name,area,region,tags.split('、'),Number(stay),reason,query,booking]);a.equal(p.official_url,official.match(/\((https:\/\/.*)\)$/)[1]);a.deepEqual(p.source_urls,[guide.match(/\((https:\/\/.*)\)$/)[1]]);a.equal(p.city,'大阪');a.equal(p.public_pick,true);a.deepEqual(p.image,osakaLedger[p.id]);a.equal(p.image.kind,'real');a.match(p.image.url,/^assets\/locations\/osaka-\d{2}\.webp$/);a.equal(p.image.width,640);a.equal(p.image.height,360);}
 a.ok(tokyo.every(p=>p.image.url.endsWith('.webp')));
 for(const p of [...tokyo,...osaka]) {
   a.match(p.official_url||'',/^https:\/\//,p.id);
   a.ok(p.reservation_note?.trim(),p.id);
   a.ok(p.area&&p.planning_area&&p.map_query&&p.reason&&p.source_urls.length&&p.tags.length&&p.stay_minutes>=15,p.id);
 }
});
test('day allocation validates the total and permits Tokyo-only or Osaka-only',()=>{
 a.equal(T.validSplit('2','1',3),true);a.equal(T.validSplit('0','3',3),true);a.equal(T.validSplit('2','2',3),false);a.equal(T.validSplit('','3',3),false);a.equal(T.validSplit('1.5','1.5',3),false);
 a.deepEqual([0,1,2].map(i=>T.dayCity({tokyoDays:'2',osakaDays:'1'},i)),['東京','東京','大阪']);
});
test('city-locked places; affected days detected before changing allocation',()=>{
 const trip={tokyoDays:'1',osakaDays:'1'};
 a.equal(T.canPlaceOnDay(sample[0],trip,1),false);a.equal(T.canPlaceOnDay(sample[1],trip,1),true);
 a.deepEqual(T.changedOccupiedDays([[{id:'tokyo-01'}],[{meal:'lunch'}]],trip,{tokyoDays:'2',osakaDays:'0'}),[1]);
});
test('Osaka-first order, saved list and aliases survive backward-compatible restore',()=>{
 const s=T.restoreState({trip:{tokyoDays:'1',osakaDays:'2',cityOrder:'osaka-first',transferArrival:'14:00'},days:[[{id:'osaka-01'}],[{id:'osaka-01'}],[{id:'tokyo-01'}]],saved:['osaka-01','tokyo-01']},sample);
 a.deepEqual([0,1,2].map(i=>T.dayCity(s.trip,i)),['大阪','大阪','東京']);
 a.deepEqual(s.saved,['osaka-01','tokyo-01']);a.equal(s.trip.transferArrival,'14:00');
 a.equal(T.rankPlaces([{...sample[0],name_zh_hant:'淺草寺'}],'','',[],'浅草','').length,1);
 a.equal(T.rankPlaces([{...sample[1],dining_hint:'拉麵街'}],'','',[],'拉面','').length,0);
 a.equal(T.nearbyDiningMatches([{...sample[1],dining_hint:'拉麵街'}],'','',[],'拉面','').length,1);
});
test('old Tokyo state migrates without dropping saved content and share restores the two-city split',()=>{
 let s=T.restoreState({trip:{hotelName:'Tokyo Hotel'},days:[[{id:'tokyo-01',mins:99},{meal:'lunch',mins:60}],[]],day:1},sample);
 a.equal(s.trip.tokyoDays,'2');a.equal(s.trip.osakaDays,'0');a.equal(s.trip.hotelName,'Tokyo Hotel');a.equal(s.days[0][0].mins,99);a.equal(s.days[0][1].meal,'lunch');
 s=T.restoreState({trip:{tokyoDays:'1',osakaDays:'1',osakaHotelArea:'梅田・大阪站'},days:[[{id:'tokyo-01'},{id:'osaka-01'}],[{id:'osaka-01'}]]},sample);
 const round=T.restoreState(T.decodeShare(T.encodeShare(s,{includeHotels:true,includeFlights:true,includeNotes:true})),sample);
 a.deepEqual(s,round);a.deepEqual(s.days.map(d=>d.map(x=>x.id)),[['tokyo-01'],['osaka-01']]);
 a.match(T.formatItineraryText(s,new Map(sample.map(p=>[p.id,p]))),/第 2 天.*大阪/);
});
test('legacy Daikanyama district is preserved as a private stop, not replaced by a bookstore',()=>{
 const restored=T.restoreState({days:[[{id:'t3',mins:127},{id:'t3',mins:150}],[]]},tokyo);
 a.deepEqual(restored.days[0].map(({name,mins,custom})=>({name,mins,custom})),[{name:'代官山',mins:127,custom:true}]);
 a.equal(restored.trip.tokyoDays,'2');
 a.deepEqual(T.restoreState(T.decodeShare(T.encodeShare(restored)),tokyo),restored);
});

test('all airport codes and city-specific accommodation including transition route',()=>{
 const state=T.restoreState({trip:{arrivalAirport:'KIX',departureAirport:'ITM',hotelName:'A',hotelAddress:'東京住所',osakaHotelName:'B',osakaHotelArea:'梅田・大阪站',tokyoDays:'1',osakaDays:'1'},days:[[],[]]},sample), tr=state.trip;
 const html=fs.readFileSync(require.resolve('../dist/index.html'),'utf8'), cities=fs.readFileSync(require.resolve('../dist/cities.json'),'utf8');
 const airportCodes=['FUK','HND','ITM','KIX','NRT','OKA'];
 for (const code of airportCodes) a.match(cities,new RegExp(`"${code}"`),`${code} must be selectable from cities data`);
 a.equal(tr.arrivalAirport,'KIX');a.equal(tr.departureAirport,'ITM');
 a.equal(T.hotelDestination(T.cityHotel(tr,'大阪')),'B 大阪');a.equal(T.hotelDestination(T.cityHotel(tr,'東京')),'東京住所');
 a.equal(new URL(T.transferLink(tr)).searchParams.get('destination'),'B 大阪');
 a.equal(T.transferLink({...tr,osakaHotelName:''}),'');
});
