// Run on a fresh local preview at 390px; leaves a demo stop on day 2.
(async()=>{
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], passed=[], popups=[];
  const check=(ok,label)=>{if(!ok)throw Error(label);passed.push(label)};
  const inspect=step=>{
    const layers=all('dialog[open],[role="dialog"],[aria-modal="true"],[popover]').filter(e=>e.getClientRects().length);
    check(!layers.length&&!popups.length,`no popup: ${step}`);
    const view=$('.page-scroll');
    check(view.scrollWidth===view.clientWidth&&document.documentElement.scrollWidth===innerWidth,`no overflow: ${step}`);
  };
  const filters=['alert','confirm','prompt','open'];
  const native=filters.map(k=>window[k]);
  filters.forEach(k=>window[k]=()=>{popups.push(k);return null});
  try {
    for(let i=0;i<20&&!$('.card');i++) await new Promise(r=>setTimeout(r,100));
    check(innerWidth===390,'390px viewport'); inspect('initial');
    const set=(s,v)=>{const el=$(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));};
    set('#startDate','2027-01-10');set('#endDate','2027-01-12');$('#saveTrip').click();set('#planningDay','1');
    check($('#planningStatus').textContent==='正在規劃：第 2 天','day 2 selected');inspect('day');
    $('#filters [data-tag="動漫・遊戲"]').click();inspect('filter');
    const card=all('.card').find(el=>el.querySelector('h4').textContent==='Animate 池袋總店');
    check(Boolean(card),'v2 Animate appears under the anime tag');
    check(/示意圖|地點實景/.test(card.querySelector('.card-photo').textContent)&&card.querySelector('img').getAttribute('src').startsWith('assets/'),'local photo has a truthful label');
    card.querySelector('summary').click();inspect('inline details');
    check(card.querySelector('details').open,'details expand inline');card.querySelector('summary').click();
    card.querySelector('[data-add]').click();inspect('add');
    check($('#navcount').textContent==='1','fixed entry shows one place');
    $('.jump-plan').click();
    for(let i=0;i<25&&$('#planner').getBoundingClientRect().top>90;i++)await new Promise(r=>setTimeout(r,75));
    inspect('planner');
    check(location.hash==='#planner' && $('#planner').getBoundingClientRect().top<=90,'fixed entry opens inline planner');
    check($('[data-day="1"]').getAttribute('aria-pressed')==='true'&&$('.stop h4').textContent.includes('Animate 池袋總店'),'new location on day 2');
    check($('.page-scroll').getBoundingClientRect().bottom<=$('.plan-dock').getBoundingClientRect().top,'fixed entry does not cover content');
    return passed;
  }finally{filters.forEach((k,i)=>window[k]=native[i]);}
})()
