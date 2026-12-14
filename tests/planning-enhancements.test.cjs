const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../dist/trip-utils.js');
const T=globalThis.TripUtils;
const catalog=require('../dist/tokyo-places.json');
const byId=new Map(catalog.map(p=>[p.id,p]));
const stop=(id,mins=50)=>({id:`tokyo-${id}`,mins});
const meal=(name,mins=T.MEALS[name].mins)=>({meal:name,mins});
const landing=(time,clearance)=>[{type:'arrival',time:`2026-12-02T${time}`,clearance}];

test('all 80 public places have coarse planning groups; meals do not create a region',()=>{
  assert.equal(catalog.length,80);
  assert.ok(catalog.every(p=>p.planning_area?.trim()));
  assert.equal(T.countAreas([stop('01'),stop('08'),stop('07'),meal('lunch')],byId),1);
  assert.equal(T.countAreas([stop('01'),stop('18'),stop('27'),stop('08'),meal('lunch')],byId),3);
});

test('hotel area round-trips, and late return requires an area and a night activity before providing a directions URL',()=>{
  const restore=trip=>T.restoreState({trip},catalog).trip;
  assert.equal(restore({hotelName:'A'}).hotelArea,'');
  assert.equal(restore({hotelArea:'新宿'}).hotelArea,'新宿');
  assert.equal(restore({hotelArea:'not allowed'}).hotelArea,'');
  assert.equal(T.lateReturn([stop('01')],byId,restore({hotelArea:'新宿'}),false),null);
  assert.equal(T.lateReturn([stop('18')],byId,restore({hotelName:'A'}),false),null);
  assert.equal(T.lateReturn([stop('18'),meal('dinner')],byId,restore({hotelArea:'新宿'}),false).url,'');
  assert.equal(T.lateReturn([meal('dinner')],byId,restore({hotelArea:'新宿',hotelName:'A'}),true).url,'');
  const route=T.lateReturn([stop('18'),stop('01'),meal('dinner')],byId,restore({hotelArea:'新宿',hotelName:'A',hotelAddress:'東京都新宿区1-1'}),false);
  const url=new URL(route.url);
  assert.equal(url.origin+url.pathname,'https://www.google.com/maps/dir/');
  assert.equal(url.searchParams.get('origin'),'浅草寺');
  assert.equal(url.searchParams.get('destination'),'東京都新宿区1-1');
  assert.equal(T.lateReturn([stop('80')],byId,restore({hotelArea:'新宿'}),false).area,'新宿');
});

test('meal suggestions occur at the first eligible boundary and night suggestion follows an actual dinner',()=>{
  const items=[stop('01',150),stop('02',390),stop('03',45)];
  assert.deepEqual(T.daySchedule(items,[]),{start:540,suggestions:[{kind:'lunch',index:1,minutes:690},{kind:'dinner',index:2,minutes:1080}]});
  assert.deepEqual(T.daySchedule([items[0],meal('lunch'),stop('02',330),meal('dinner'),items[2]],[]).suggestions,[{kind:'night',index:4,minutes:1170}]);
  assert.deepEqual(T.daySchedule([meal('lunch'),meal('dinner'),stop('01',470)],[]).suggestions,[]);
});

test('clearance anchors the first day and overnight, resting and early-departure scenarios avoid misleading suggestions',()=>{
  assert.deepEqual(T.daySchedule([],landing('10:30','2026-12-02T11:30')),{start:690,suggestions:[{kind:'lunch',index:0,minutes:690}]});
  assert.deepEqual(T.daySchedule([stop('01')],landing('17:00','2026-12-02T18:00')).suggestions,[{kind:'dinner',index:0,minutes:1080}]);
  assert.deepEqual(T.daySchedule([meal('dinner')],landing('19:00','2026-12-02T20:00')).suggestions,[]);
  assert.deepEqual(T.daySchedule([stop('01')],landing('23:45','2026-12-03T00:45')),{start:1485,suggestions:[]});
  assert.deepEqual(T.daySchedule([stop('01',600)],[{type:'departure',time:'2026-12-02T11:59'}]).suggestions,[]);
  assert.ok(T.daySchedule([stop('01')],landing('16:00','2026-12-02T17:00')).suggestions.every(s=>s.kind!=='lunch'));
  assert.ok(T.daySchedule([meal('lunch'),stop('01')],landing('16:00','2026-12-02T17:00')).suggestions.every(s=>s.kind!=='lunch'));
});

test('fixed appointments and transfer arrivals anchor the estimate without guessing transport',()=>{
  const conflict=T.daySchedule([{id:'tokyo-01',mins:90},{id:'tokyo-02',mins:30,fixedTime:'10:00'}],[],{});
  assert.deepEqual(conflict.conflicts,[{id:'tokyo-02',name:'',fixedTime:'10:00',lateBy:30}]);
  assert.equal(T.daySchedule([],[],{transferArrival:'14:00'}).start,840);
  assert.equal(T.daySchedule([],[]).start,540);
});
