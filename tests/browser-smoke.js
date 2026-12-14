// Run in Chrome DevTools on a fresh local preview origin. This replaces its demo itinerary.
(async () => {
  const $ = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)];
  const passed = [];
  const check = (condition, label) => {
    if (!condition) throw new Error(label);
    passed.push(label);
  };
  const set = (s,v,event='input') => { const f = $(s); f.value = v; f.dispatchEvent(new Event(event,{bubbles:true})); };
  const click = s => $(s).click();
  const add = id => click(`[data-add="${id}"]`);
  const tags = ['美食街區','逛街購物','文青散步','經典景點','夜景・展望台','動漫・遊戲','親子景點','美術館・展覽'];
  for (let i=0;i<30 && !all('.card').length;i++) await new Promise(resolve=>setTimeout(resolve,100));
  const expand = () => { while (!$('#showMore').hidden) $('#showMore').click(); };
  expand();
  check(all('.card').length === 80,'80 public destination cards');
  check(all('#filters button').map(e=>e.textContent).join('|')===tags.join('|'),'exact fixed tags');
  check(all('.card').every(c=>c.querySelector('.sources a')?.href.startsWith('https://')),'source per card');
  for (const [i,tag] of tags.entries()) {
    const b=all('#filters button')[i]; b.click();
    check(all('.card').length>0 && all('.card').every(c=>[...c.querySelectorAll('.tag')].some(t=>t.textContent===tag)),`filter ${tag}`);
    b.click();
  }
  all('#filters button')[0].click();
  check($('.card').dataset.place === 'tokyo-31','featured picks precede other matches');
  all('#filters button')[1].click();
  expand();
  check(all('.card').length>0 && all('.card').every(c=>[...c.querySelectorAll('.tag')].some(t=>t.textContent==='逛街購物')),'last selected main tag replaces the earlier one');
  click('#resetFilters');
  expand();
  set('#startDate','2026-12-30'); set('#endDate','2027-01-02');
  $('#flightFields').open=true;
  set('#arrivalAirport','NRT'); set('#landing','2026-12-30T23:35');
  set('#departureAirport','HND'); set('#departure','2027-01-02T11:59');
  set('#hotelName','Hotel & 新宿');
  check($('#clearancePreview').textContent.includes('2026-12-31 00:35'),'live clearance crosses midnight');
  const hotel=new URL($('#hotelRoute').href);
  check(hotel.host==='www.google.com' && hotel.searchParams.get('origin')==='成田国際空港' && hotel.searchParams.get('destination')==='Hotel & 新宿 東京','airport → hotel name');
  set('#hotelAddress','東京都新宿区 1-1');
  check(new URL($('#hotelRoute').href).searchParams.get('destination')==='東京都新宿区 1-1','airport → hotel address');
  click('#saveTrip');
  check(all('[data-day]').length===4 && $('[data-day="1"]').textContent.includes('2026-12-31'),'inclusive dated days');
  check($('#dayWarnings').textContent.includes('休息'),'late arrival reminder');
  set('#planningDay','1','change'); add('tokyo-01'); add('tokyo-02'); add('tokyo-02');
  check(all('.stop').map(e=>e.dataset.stop).join(',')==='tokyo-01,tokyo-02','add to selected day without duplicates');
  const links=all('[data-leg] a').map(e=>new URL(e.href));
  check(links.every(u=>u.host==='www.google.com' && u.searchParams.get('origin')==='浅草寺') && links.map(u=>u.searchParams.get('travelmode')).join(',')==='transit,walking','Google Maps adjacent links');
  click('[data-up="1"]');
  check(all('.stop')[0].dataset.stop==='tokyo-02' && new URL($('[data-leg] a').href).searchParams.get('destination')==='浅草寺','reorder updates adjacent links');
  set('[data-min="0"]','361','change');
  check($('#dayWarnings').textContent.includes('超過 6 小時') && $('#dayTotal').textContent.includes('不含交通、排隊和用餐時間'),'busy reminder and duration scope');
  set('[data-move-day="0"]','3','change'); click('[data-day="3"]');
  check(all('.stop')[0].dataset.stop==='tokyo-02','move to another day');
  check($('#dayFlight').textContent.includes('羽田機場 HND') && !$('#dayFlight').textContent.includes('NRT'),'separate departure airport');
  check($('#dayWarnings').textContent.includes('不建議當天安排'),'early departure reminder');
  set('#endDate','2026-12-31'); click('#saveTrip');
  check($('#feedback').textContent.includes('請先移動') && all('[data-day]').length===4,'shortening cannot drop stops');
  check(document.documentElement.scrollWidth===innerWidth,'no horizontal viewport overflow');
  console.log(`Browser smoke: ${passed.length} checks passed`, passed);
  return passed;
})()
