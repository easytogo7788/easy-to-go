(async()=>{
 const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], result=[];
 const ok=(condition,label)=>{if(!condition)throw Error(label);result.push(label)};
 const set=(s,v)=>{const e=$(s);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))};
 const click=s=>$(s).click(), add=id=>click(`[data-add="${id}"]`);
 const native=Object.fromEntries(['alert','confirm','prompt','open'].map(k=>[k,window[k]]));let dialogs=0;for(const k in native)window[k]=()=>{dialogs++;return false};
 try{
 for(let i=0;i<35&&!$('.card');i++)await new Promise(r=>setTimeout(r,80));
 ok(innerWidth===390,'390px');ok(!!$('#tokyoDays')&&!!$('#osakaDays'),'city split controls exist');
 set('#startDate','2027-01-10');set('#endDate','2027-01-12');set('#tokyoDays','2');set('#osakaDays','2');click('#saveTrip');
 ok($('#feedback').textContent.includes('合計')&&all('[data-day]').length===1,'wrong total rejected');
 set('#tokyoDays','2');set('#osakaDays','1');$('#flightFields').open=true;
 set('#hotelName','Tokyo Inn');set('#hotelAddress','東京都千代田区丸の内');set('#hotelArea','東京站・銀座');
 set('#osakaHotelName','Osaka Inn');set('#osakaHotelAddress','大阪市北区梅田');set('#osakaHotelArea','梅田・大阪站');
 set('#arrivalAirport','NRT');set('#landing','2027-01-10T10:00');set('#departureAirport','KIX');set('#departure','2027-01-12T20:00');click('#saveTrip');
 ok(all('[data-day]').map(x=>x.dataset.city).join()==='東京,東京,大阪','days fixed Tokyo then Osaka');
 const photo=$('.card img'), image=new Image(); image.src=photo.src;
 await Promise.race([image.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Tokyo WebP decode timed out')),3000))]);
 ok(image.naturalWidth>0&&photo.src.includes('.webp')&&photo.loading==='lazy','Tokyo WebP decodes, card remains lazy');
 add('tokyo-01');set('#planningDay','2');
 ok(all('.card').every(c=>c.dataset.place.startsWith('osaka-'))&&!$('.card img'),'Osaka cards have no images');
 const count=performance.getEntriesByType('resource').filter(r=>r.initiatorType==='img').length;
 set('#searchInput','梅田藍天');ok(all('.card').length===1,'Osaka search is scoped');
 const c=$('.card');c.querySelector('summary').click();ok(c.querySelector('details').open&&c.textContent.includes('展望台；愛心鎖另查'),'Osaka inline booking notes');
 c.querySelector('[data-add]').dataset.add='tokyo-18';c.querySelector('[data-add]').click();ok(!$('#stops [data-stop="tokyo-18"]'),'cross-city add blocked in handler');
 c.querySelector('[data-add]').dataset.add='osaka-01';add('osaka-01');click('.jump-plan');
 for(let i=0;i<20&&$('#planner').getBoundingClientRect().top>90;i++)await new Promise(r=>setTimeout(r,50));
 ok(location.hash==='#planner'&&!!$('[data-stop="osaka-01"]'),'added on Osaka day, inline planner');
 ok([...$('[data-stop="osaka-01"] select').options].every(o=>o.value==='2'),'cross-city move targets unavailable');
 const route=s=>new URL($(s).href).searchParams;
 ok(route('#cityTransfer a').get('origin')==='東京都千代田区丸の内'&&route('#cityTransfer a').get('destination')==='大阪市北区梅田'&&$('#cityTransfer').querySelectorAll('a').length===1,'only hotel-to-hotel transfer route');
 ok(route('#lateReturn a').get('destination')==='大阪市北区梅田'&&$('#dayFlight').textContent.includes('KIX'),'Osaka lodging and airport');
 ok(!$('.card img')&&performance.getEntriesByType('resource').filter(r=>r.initiatorType==='img').length===count,'no image requests on Osaka day');
 set('#tokyoDays','3');set('#osakaDays','0');click('#saveTrip');
 ok(!$('#splitConfirmation').hidden&&$('#splitConfirmation').textContent.includes('第 3 天')&&!!$('[data-stop="osaka-01"]'),'occupied day change needs inline confirmation');
 click('#cancelSplit');ok(!!$('[data-stop="osaka-01"]'),'cancel preserves plan');
 const scroll=$('.page-scroll');ok(!dialogs&&!$('dialog[open],[aria-modal=true]')&&scroll.scrollWidth===scroll.clientWidth&&scroll.getBoundingClientRect().bottom<=$('.plan-dock').getBoundingClientRect().top,'no dialogs, overflow or dock overlap');
 return result;
 }finally{Object.assign(window,native)}
})()
