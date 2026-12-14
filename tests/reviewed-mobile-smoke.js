// Run on a fresh local preview at 390px. Creates a demo itinerary.
(async () => {
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], passed=[];
  const check=(ok,label)=>{if(!ok)throw new Error(label);passed.push(label);};
  const popups=[];
  const inspect=(step)=>{
    const layers=all('dialog[open], [role="dialog"], [aria-modal="true"], [popover]').filter(e=>e.getClientRects().length);
    check(layers.length===0 && popups.length===0,`no popup at ${step}`);
    const view=$('.page-scroll');
    check(view.scrollWidth===view.clientWidth && document.documentElement.scrollWidth===innerWidth,`no horizontal overflow at ${step}`);
  };
  const originals={};
  for(const name of ['alert','confirm','prompt','open']) { originals[name]=window[name];window[name]=()=>{popups.push(name);return null;}; }
  const set=(s,v,type='change')=>{const f=$(s);f.value=v;f.dispatchEvent(new Event(type,{bubbles:true}));};
  const click=s=>$(s).click();
  try {
    for(let i=0;i<25&&!$('.card');i++) await new Promise(r=>setTimeout(r,100));
    inspect('initial');
    set('#startDate','2026-12-10');set('#endDate','2026-12-12');click('#saveTrip');set('#planningDay','1');
    check($('#planningStatus').textContent==='正在規劃：第 2 天','day 2 selected');inspect('day selection');
    click('#filters [data-tag="美食街區"]');inspect('tag filter');
    const card=all('.card').find(c=>c.querySelector('h4')?.textContent==='新宿黃金街');
    check(Boolean(card),'approved Golden Gai is reachable in food filter');
    card.querySelector('summary').click();
    check(card.querySelector('details').open && all('.card details[open]').length===1,'details expand inline only');inspect('inline details open');
    check(card.querySelector('details').textContent.includes('新宿夜晚；接東京都廳或歌舞伎町') && card.querySelector('details a[href="https://www.gotokyo.org/tc/spot/62/index.html"]'),'approved planning area and official link are available inline');
    card.querySelector('summary').click();
    check(!card.querySelector('details').open,'inline details closes');
    card.querySelector('[data-add]').click();inspect('add to active day');
    check($('#navcount').textContent==='1','fixed dock shows one destination');
    click('.jump-plan');
    for(let i=0;i<20&&$('#planner').getBoundingClientRect().top>90;i++) await new Promise(r=>setTimeout(r,75));
    check(location.hash==='#planner' && $('#planner').getBoundingClientRect().top<=90,'fixed dock opens inline planner');inspect('planner');
    check($('[data-day="1"]').getAttribute('aria-pressed')==='true' && $('.stop h4').textContent.includes('新宿黃金街'),'Golden Gai was added to day 2');
    check($('.page-scroll').getBoundingClientRect().bottom <= $('.plan-dock').getBoundingClientRect().top,'dock does not overlap content');
    return passed;
  } finally { for(const [name,value] of Object.entries(originals)) window[name]=value; }
})()
