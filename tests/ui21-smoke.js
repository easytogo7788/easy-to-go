// Run in DevTools on a fresh local preview. Creates one demo stop.
(async () => {
  const $ = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)];
  const ids = () => all('.card').map(e=>e.dataset.place);
  const passed = [];
  const check = (ok,label) => { if(!ok) throw Error(label); passed.push(label); };
  const catalog = (await fetch('./tokyo-places.json').then(r=>r.json())).filter(p=>p.public_pick);
  for(let i=0;i<30&&!ids().length;i++) await new Promise(r=>setTimeout(r,100));
  check(ids().length===6,'six unfiltered featured cards, not 50');
  check($('#resultTitle').textContent.includes('編輯精選') && $('#filterHint').textContent.includes('標籤'),'unfiltered view prompts users to choose a tag');
  const featured = ids();
  const select = tag => all('#filters button').find(b=>b.textContent===tag).click();
  for (const tag of all('#filters button').map(b=>b.textContent)) {
    const expected = catalog.filter(p=>p.tags.includes(tag)).map(p=>p.id);
    select(tag);
    check(ids().length===Math.min(10,expected.length) && ids().every(id=>expected.includes(id)),`${tag}: top ten or fewer`);
    if(expected.length>=10) check($('#resultTitle').textContent.includes('Top 10 編輯推薦'),`${tag}: top ten heading`);
    while(!$('#showMore').hidden) $('#showMore').click();
    check(ids().length===expected.length && new Set(ids()).size===expected.length,`${tag}: remaining entries available`);
    select(tag);
    check(ids().join()===featured.join(),`${tag}: deselect restores featured`);
  }
  while(!$('#showMore').hidden) {
    const before=ids(); $('#showMore').click();
    check(ids().length===Math.min(before.length+10,catalog.length) && ids().slice(0,before.length).join()===before.join(),'append more without replacing prior cards');
  }
  check(ids().length===catalog.length && new Set(ids()).size===catalog.length,'all public destinations can be reached without selecting a tag');
  const images=all('.card img');
  check(images.length===catalog.length && images.every(i=>i.loading==='lazy' && i.getAttribute('src').startsWith('assets/')),'all card photos lazy load locally');
  check(all('.card .image-credit').length===catalog.length,'photo sources are accessible on every card');
  $('[data-add="tokyo-01"]').click();
  check($('#navcount').textContent==='1','floating itinerary count updates');
  const dock=$('.plan-dock'); const view=$('.page-scroll');
  check(dock.getBoundingClientRect().bottom===innerHeight && view.getBoundingClientRect().bottom<=dock.getBoundingClientRect().top,'fixed dock has its own space and cannot overlap content');
  check($('.jump-plan').getBoundingClientRect().height>=44,'mobile tap target at least 44px');
  $('.jump-plan').click();
  for(let i=0;i<25&&$('#planner').getBoundingClientRect().top>90;i++) await new Promise(r=>setTimeout(r,75));
  check(location.hash==='#planner' && $('#planner').getBoundingClientRect().top<=90,'floating link jumps to itinerary');
  check(getComputedStyle(view).scrollBehavior===(matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'),'smooth scroll respects reduced motion');
  return passed;
})()
