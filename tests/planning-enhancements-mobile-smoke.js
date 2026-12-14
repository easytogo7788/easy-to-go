// Run at 390px on a fresh local preview. Leaves a demo plan for reload checks.
(async()=>{
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], passed=[];
  const check=(ok,label)=>{if(!ok)throw Error(label);passed.push(label);};
  const inspect=step=>{
    const view=$('.page-scroll'), dock=$('.plan-dock');
    const dialog=all('dialog[open],[role="dialog"],[aria-modal="true"],[popover]').some(e=>e.getClientRects().length);
    check(!dialog&&!prompts.length&&view.scrollWidth===view.clientWidth&&document.documentElement.scrollWidth===innerWidth&&view.getBoundingClientRect().bottom<=dock.getBoundingClientRect().top,`inline, contained layout: ${step}`);
  };
  const prompts=[], native=Object.fromEntries(['alert','confirm','prompt','open'].map(k=>[k,window[k]]));
  for(const k of Object.keys(native)) window[k]=()=>{prompts.push(k);return null;};
  const set=(s,v,event='input')=>{const e=$(s);e.value=v;e.dispatchEvent(new Event(event,{bubbles:true}));};
  const click=s=>$(s).click();
  const ids=()=>all('#stops article').map(e=>e.dataset.stop||e.dataset.meal);
  const query=()=>new URL($('#lateReturn a').href).searchParams;
  try {
    for(let i=0;i<25&&!$('.card');i++)await new Promise(r=>setTimeout(r,80));
    check(innerWidth===390,'390px viewport');
    set('#startDate','2027-01-10');set('#endDate','2027-01-12');$('#flightFields').open=true;
    const area=$('#hotelArea');
    check([...area.options].slice(1).map(e=>e.value).join('|')==='上野・淺草|新宿|澀谷・原宿|東京站・銀座|池袋|台場・舞濱|其他','exact hotel options');
    set('#hotelArea','新宿');set('#landing','2027-01-10T10:30');set('#departure','2027-01-12T11:20');click('#saveTrip');
    check($('#scheduleEstimate').textContent.includes('預計出關時間 11:30')&&$('[data-schedule-slot="0"] [data-suggest-meal=lunch]'),'arrival-day clearance triggers lunch in place');
    check(!$('#lateReturn').querySelector('a'),'no hotel fallback link without hotel name/address');
    set('#planningDay','1','change');inspect('day selection');
    const tag=t=>click(`#filters [data-tag="${t}"]`);
    tag('經典景點');click('[data-add=tokyo-01]');
    set('[data-stop=tokyo-01] input','150','change');
    tag('夜景・展望台');click('[data-add=tokyo-18]');
    set('[data-stop=tokyo-18] input','330','change');
    click('#resetFilters');while(!$('#showMore').hidden) click('#showMore');click('[data-add=tokyo-27]');
    inspect('filter and add');click('.jump-plan');
    for(let i=0;i<20&&$('#planner').getBoundingClientRect().top>90;i++) await new Promise(r=>setTimeout(r,75));
    check(location.hash==='#planner' && $('#planner').getBoundingClientRect().top<=90,'fixed entry jumps to planner');
    check($('#areaWarning').textContent==='今天跨了 3 個區域，可能較趕' && !$('#areaWarning').hidden,'three-region warning at planner top');
    check($('#scheduleEstimate').textContent.includes('09:00')&&$('#scheduleEstimate').textContent.includes('不含交通、排隊與候位'),'prominent time estimate disclaimer');
    check(!$('#lateReturn').hidden&&$('#lateReturn').textContent.includes('新宿')&&!$('#lateReturn a'),'night-view and hotel area show advice without link');
    click('[data-schedule-slot="1"] [data-suggest-meal=lunch]');
    check(ids().join() === 'tokyo-01,lunch,tokyo-18,tokyo-27','lunch inserted after first stop, not appended');
    click('[data-schedule-slot="3"] [data-suggest-meal=dinner]');
    check(ids().join() === 'tokyo-01,lunch,tokyo-18,dinner,tokyo-27','dinner inserted before final stop, not appended');
    check($('[data-night-tip]').textContent.includes('19:30')&&$('#navcount').textContent==='3','night suggestion after dinner does not add a stop');
    check($('#areaWarning').textContent.includes('3 個區域'),'meal blocks do not change area count');
    set('#hotelName','Sample Hotel');click('#saveTrip');
    check(query().get('origin')==='東京駅 丸の内中央口'&&query().get('destination')==='Sample Hotel 東京','hotel name enables route from last real place');
    set('#hotelAddress','東京都新宿区1-1');click('#saveTrip');
    check(query().get('destination')==='東京都新宿区1-1','hotel address takes precedence');
    click('[data-day="2"]');
    check($('#dayWarnings').textContent.includes('不建議當天安排')&&!$('[data-suggest-meal]')&&$('#areaWarning').hidden&&$('#lateReturn').hidden,'early departure warning retained; day-specific suggestions reset');
    click('[data-day="1"]');inspect('return to day with suggestions');
    return passed;
  }finally{for(const [k,v] of Object.entries(native))window[k]=v;}
})()
