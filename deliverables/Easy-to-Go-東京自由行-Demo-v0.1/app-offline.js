(() => {
  'use strict';
  const T = globalThis.TripUtils;
  const KEY = 'easy-to-go-v1';
  const TAGS = ['美食必吃','逛街購物','文青散步','經典景點','夜景・展望台','動漫・遊戲','親子景點','美術館・展覽'];
  // Editorial picks go first within each tag; remaining candidates follow research order.
  const picks = [[31,43,12],[12,17,29],[46,45,13],[1,19,34],[18,6,23],[32,20,49],[9,7,11],[37,42,39]];
  const FEATURED = [1,31,46,18,20,37].map(n => `tokyo-${String(n).padStart(2,'0')}`);
  const BATCH = 10;
  let visibleLimit = FEATURED.length;
  const ranked = new Map(TAGS.map((tag,i) => [tag, picks[i].map(n => `tokyo-${String(n).padStart(2,'0')}`)]));
  const messages = {
    nearby:'預計出關時間已達 15:00，建議先安排住宿附近的景點或晚餐。',
    rest:'預計出關時間已達 20:00 或跨日，建議先到住宿休息。',
    'early-departure':'回程航班在 12:00 前起飛，不建議當天安排景點。',
    busy:'地點停留合計超過 6 小時，行程偏滿。'
  };
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const external = (url, text, css = '') => `<a class="${css}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
  const fmt = value => value.replace('T',' ');
  const form = $('#tripForm');
  let mainTag = '', secondaryTag = '';
  let places = [], byId = new Map(), state, timer;

  function toast(text) {
    $('#toast').textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => { $('#toast').textContent = ''; }, 2800);
  }
  function storageWarning(text) {
    const warning = $('#storageWarning');
    warning.textContent = text;
    warning.hidden = !text;
  }
  function commit(success) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      storageWarning('');
      if (success) toast(success);
      return true;
    } catch {
      const message = '無法儲存到此瀏覽器；重新整理或關閉頁面可能遺失本次變更。';
      storageWarning(message);
      toast(message);
      return false;
    }
  }
  function feedback(text) {
    $('#feedback').textContent = text;
    $('#feedback').hidden = !text;
  }
  function tripCount() { return T.dateCount(state.trip.start, state.trip.end); }
  function wantDays() { return state.days.length; }
  function hasDates() { return tripCount() >= 1 && tripCount() <= T.MAX_DAYS; }
  function dayOptions(current, max) {
    return Array.from({length:max}, (_, i) => {
      const date = i < (tripCount() || 0) ? T.dateAt(state.trip.start,i) : '';
      return `<option value="${i}"${i === current ? ' selected' : ''}>第 ${i+1} 天${date ? ' · '+date : ''}</option>`;
    }).join('');
  }
  function hotelLink(trip) { return T.directions(T.AIRPORTS[trip.arrivalAirport]?.query || '', T.hotelDestination(trip)); }
  function readForm() { return Object.fromEntries([...new FormData(form)].map(([key,value]) => [key,value.trim()])); }
  function updateTripPreview() {
    const trip = readForm();
    const exit = T.addMinutes(trip.landing, 60);
    const preview = $('#clearancePreview');
    preview.hidden = !exit;
    preview.textContent = exit ? `預計出關時間：${fmt(exit)}（日本時間，落地後 60 分鐘估算）` : '';
    const route = hotelLink(trip);
    const link = $('#hotelRoute');
    link.hidden = !route;
    if (route) link.href = route; else link.removeAttribute('href');
  }
  function renderFilters() {
    for (const button of $('#filters').children) button.setAttribute('aria-pressed', String(button.dataset.tag === mainTag));
    $('#resetFilters').hidden = !mainTag;
    const select = $('#secondaryTag');
    select.disabled = !mainTag;
    for (const option of select.options) option.disabled = Boolean(mainTag && option.value === mainTag);
    select.value = secondaryTag;
  }
  function matchingPlaces() {
    return T.rankPlaces(places,mainTag,secondaryTag,ranked.get(mainTag) || FEATURED);
  }
  function renderCards(append = false) {
    const found = matchingPlaces();
    const visible = Math.min(visibleLimit,found.length);
    const more = $('#showMore');
    $('#resultTitle').textContent = mainTag ? `${mainTag}｜${found.length >= BATCH ? 'Top 10 編輯推薦' : '編輯推薦'}` : '東京編輯精選';
    $('#resultCount').textContent = `已顯示 ${visible} / ${found.length} 個地點`;
    const list = $('#cards');
    const start = append ? list.childElementCount : 0;
    const cards = found.slice(start,visible).map(p => `<article class="card" data-place="${p.id}">
      <div class="card-photo"><img src="${esc(p.image.url)}" width="640" height="360" loading="lazy" decoding="async" alt=""><span>示意圖</span></div>
      <div class="card-body"><p class="card-place">${esc(p.area)}</p><h4 tabindex="-1">${esc(p.name_zh_hant)}</h4><p>${esc(p.reason)}</p>
      <div class="tags">${p.tags.map(tag => `<span class="tag">${esc(tag)}</span>`).join('')}</div></div>
      <p class="fine">建議停留 ${p.stay_minutes} 分鐘</p>
      <details class="sources" name="place-details"><summary>${p.official_url ? '參觀資訊與攻略來源' : '攻略來源'}</summary>
        ${p.planning_note ? `<p class="fine">建議規劃：${esc(p.planning_note)}</p>` : ''}
        ${typeof p.requires_reservation === 'boolean' ? `<p class="fine">${p.requires_reservation ? '一般入場須預約' : '一般入場無須預約'}；請以官方公告為準。</p>` : ''}
        <div class="source-links">${p.official_url ? external(p.official_url,'官方資訊') : ''}${p.source_urls.map((url,i) => external(url,`來源 ${i+1} · ${new URL(url).hostname.replace(/^www\./,'')}`)).join('')}${external(p.image.source_url, `圖片來源 · ${p.image.credit}`,'image-credit')} ${external(p.image.license_url,'圖片授權')}</div></details>
      <div class="card-add"><button type="button" class="button primary" data-add="${p.id}" aria-label="加入行程：${esc(p.name_zh_hant)}">＋ 加入行程</button></div>
      </article>`).join('');
    if (append) list.insertAdjacentHTML('beforeend', cards);
    else list.innerHTML = cards || '<p class="empty">找不到符合這些標籤的地點。</p>';
    more.hidden = visible >= found.length;
    if (append) list.children[start]?.querySelector('h4')?.focus({preventScroll:true});
  }
  function filterChanged() {
    visibleLimit = mainTag ? BATCH : FEATURED.length;
    renderFilters(); renderCards();
  }
  function renderFlight(flights) {
    const tr = state.trip;
    const flight = flights.map(f => {
      const isArrival = f.type === 'arrival';
      const title = isArrival ? '落地時間' : '回程起飛時間';
      const detail = [T.AIRPORTS[f.airport]?.label, f.number].filter(Boolean).join(' · ');
      const stay = [tr.hotelName,tr.hotelAddress].filter(Boolean).map(esc).join(' · ');
      const route = isArrival && hotelLink(tr);
      return `<div class="flight-card"><p><strong>${title}</strong>：${esc(fmt(f.time))}（日本時間）${detail ? ' · '+esc(detail) : ''}</p>
        ${isArrival && f.clearance ? `<p>預計出關時間：<strong>${esc(fmt(f.clearance))}</strong>（落地後 60 分鐘估算）</p>` : ''}
        ${isArrival && stay ? `<p>住宿：${stay}</p>` : ''}
        ${route ? external(route,'在 Google Maps 查詢機場 → 住宿','text-link') : ''}</div>`;
    });
    const count = tripCount();
    if (count && [tr.landing, tr.departure].some(t => t && (t.slice(0,10) < tr.start || t.slice(0,10) > tr.end))) {
      flight.push('<p class="feedback">有航班日期不在旅程日期內，請核對日本當地日期。</p>');
    } else if (!hasDates() && (tr.landing || tr.departure)) {
      flight.push('<p class="feedback">設定出發與回程日期後，航班會出現在對應行程天數。</p>');
    }
    $('#dayFlight').innerHTML = flight.join('');
  }
  function renderTotals(items, flights) {
    const total = T.durations(items);
    $('#dayTotal').textContent = `地點停留合計：${total.places} 分鐘（不含交通、排隊和用餐時間）${total.meals ? `；另計用餐 ${total.meals} 分鐘` : ''}`;
    const list = T.dayWarnings(flights,total.places);
    $('#dayWarnings').hidden = list.length === 0;
    $('#dayWarnings').innerHTML = list.map(code => `<li>${messages[code]}</li>`).join('');
  }
  function clockLabel(minutes) {
    const clock = [Math.floor(minutes / 60) % 24, minutes % 60].map(n=>String(n).padStart(2,'0')).join(':');
    return (minutes >= 1440 ? '隔日 ' : '') + clock;
  }
  function renderSchedule(items, flights) {
    const areaCount = T.countAreas(items,byId);
    const warning = $('#areaWarning');
    warning.hidden = areaCount <= 2;
    warning.textContent = areaCount > 2 ? `今天跨了 ${areaCount} 個區域，可能較趕` : '';
    const {start,suggestions} = T.daySchedule(items,flights);
    const arrival = flights.some(f=>f.type==='arrival' && f.clearance);
    $('#scheduleEstimate').textContent = `粗略時段：從${arrival?'預計出關時間 ':''}${clockLabel(start)} 起算，只加總地點停留與已加入的用餐時間，不含交通、排隊與候位。`;
    const late = T.lateReturn(items,byId,state.trip,suggestions.some(s=>s.kind==='night'));
    const info = $('#lateReturn');
    info.hidden = !late;
    info.innerHTML = late ? `<p><strong>晚間回程提醒</strong>：住宿在${esc(late.area)}，出發前可確認返回住宿的路線與末班車。</p>${late.url ? external(late.url,'在 Google Maps 查詢最後一站 → 住宿','text-link') : ''}` : '';
    for (const slot of document.querySelectorAll('[data-schedule-slot]')) {
      slot.innerHTML = suggestions.filter(s=>s.index===Number(slot.dataset.scheduleSlot)).map(s=>s.kind==='night'
        ? `<p class="schedule-suggestion" data-night-tip>約 ${clockLabel(s.minutes)} 後，可考慮安排夜景或晚間商圈。</p>`
        : `<div class="schedule-suggestion"><p>約 ${clockLabel(s.minutes)}，可在這裡安排${T.MEALS[s.kind].label}。</p><button type="button" class="button quiet" data-suggest-meal="${s.kind}">＋ 加入${T.MEALS[s.kind].label}（${T.MEALS[s.kind].mins} 分鐘）</button></div>`).join('');
    }
  }
  function addMeal(meal, index) {
    const items = state.days[state.day];
    if (!Object.hasOwn(T.MEALS,meal) || items.some(item=>item.meal===meal)) return;
    items.splice(index ?? items.length,0,{meal, mins:T.MEALS[meal].mins});
    commit(`已將${T.MEALS[meal].label}加入第 ${state.day+1} 天。`);
    renderPlan();
    $(`[data-meal="${meal}"] input`).focus({preventScroll:true});
  }
  function renderPlanningDay() {
    const status = $('#planningStatus');
    const label = `正在規劃：第 ${state.day+1} 天`;
    if (status.textContent !== label) status.textContent = label;
    const select = $('#planningDay');
    select.innerHTML = dayOptions(state.day,wantDays());
    select.disabled = false;
    for (const button of [$('#addDay'),$('#addPlanningDay')]) {
      button.hidden = hasDates();
      button.disabled = wantDays() >= T.MAX_DAYS;
    }
  }
  function selectDay(day) {
    if (!Number.isInteger(day) || day < 0 || day >= wantDays()) return;
    state.day = day;
    commit(); renderPlan();
  }
  function addPlanningDay() {
    if (hasDates() || wantDays() >= T.MAX_DAYS) return;
    state.days.push([]);
    selectDay(wantDays()-1);
  }
  function renderPlan() {
    renderPlanningDay();
    const tr = state.trip;
    const items = state.days[state.day];
    const hadFocus = $('#days').contains(document.activeElement);
    $('#navcount').textContent = state.days.reduce((n,day) => n + day.filter(item => !T.isMeal(item)).length,0);
    $('#tripSummary').textContent = `${hasDates() ? tr.start+' ～ '+tr.end : '未設定旅程日期'} · ${tr.people}`;
    $('#days').innerHTML = state.days.map((items,i) => {
      const day = i < (tripCount() || 0) ? T.dateAt(tr.start,i) : '';
      const placesCount = items.filter(item => !T.isMeal(item)).length;
      return `<button type="button" data-day="${i}" aria-pressed="${state.day===i}">第 ${i+1} 天${day ? ' · '+day : ''}（${placesCount} 個地點）</button>`;
    }).join('');
    if (hadFocus) $(`#days [data-day="${state.day}"]`).focus({preventScroll:true});
    for (const button of document.querySelectorAll('[data-add-meal]')) {
      const meal = button.dataset.addMeal;
      const added = items.some(item => item.meal === meal);
      button.disabled = added;
      button.textContent = added ? `${T.MEALS[meal].label}已加入` : `＋ ${T.MEALS[meal].label}（${T.MEALS[meal].mins} 分鐘）`;
    }
    $('#clearPlan').disabled = !state.days.some(day => day.length);
    const flights = T.flightForDay(tr,state.day);
    renderFlight(flights);
    renderTotals(items, flights);
    const options = dayOptions(state.day,hasDates() ? wantDays() : T.MAX_DAYS);
    const slot = index => `<div data-schedule-slot="${index}"></div>`;
    $('#stops').innerHTML = items.map((item,i) => {
      const meal = T.isMeal(item);
      const p = byId.get(item.id);
      const name = esc(meal ? T.MEALS[item.meal].label : p.name_zh_hant);
      const next = !meal && byId.get(items.slice(i+1).find(stop => !T.isMeal(stop))?.id);
      const leg = next ? `<div class="leg" data-leg="${i}">下一個地點：${esc(next.name_zh_hant)} · ${external(T.directions(p.map_query,next.map_query),'查乘車','text-link')} ${external(T.directions(p.map_query,next.map_query,'walking'),'查步行','text-link')}</div>` : '';
      const context = meal && T.mealContext(items,i,byId);
      const details = !meal ? `<p class="fine">${esc(p.area)}</p>` : context
        ? `<div class="meal-context"><p><strong>${esc(context.area)}</strong></p><p class="fine">${esc(context.hint)}</p>${external(context.url,'在 Google Maps 找附近吃的','text-link nearby-food')}</div>`
        : '<p class="fine meal-context">前面還沒有地點。把用餐時段移到某個地點後，就能看附近的用餐提示。</p>';
      return `${slot(i)}<article class="stop${meal?' meal-stop':''}" ${meal?`data-meal="${item.meal}"`:`data-stop="${p.id}"`}><h4>${i+1}. ${name}</h4>${details}
        <label class="stop-minutes">${meal?'用餐':'停留'} <input data-min="${i}" aria-label="${name}分鐘" type="number" min="5" max="1440" step="1" value="${item.mins}"> 分鐘</label>
        <div class="stop-actions"><button type="button" class="button quiet" data-up="${i}" aria-label="將${name}往上移" ${i===0?'disabled':''}>↑</button>
        <button type="button" class="button quiet" data-down="${i}" aria-label="將${name}往下移" ${i===items.length-1?'disabled':''}>↓</button>
        <select data-move-day="${i}" aria-label="將${name}移至其他天" ${hasDates() && wantDays()===1?'disabled':''}>${options}</select>
        <button type="button" class="button quiet" data-remove="${i}" aria-label="移除${name}">移除</button>
        ${meal?'':external(T.search(p.map_query),'查看地點','text-link')}</div></article>${leg}`;
    }).join('') + slot(items.length) + (items.length ? '' : '<p class="empty">這天還沒有安排。到 <a href="#explore">探索東京</a> 加入地點，或先加入用餐時段。</p>');
    renderSchedule(items,flights);
  }
  function validTarget(target) {
    return Number.isInteger(target) && target >= 0 && target < (hasDates() ? wantDays() : T.MAX_DAYS);
  }
  function ensureDay(target) { while (target >= wantDays()) state.days.push([]); }

  function bind() {
    form.addEventListener('input', updateTripPreview);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const trip = readForm();
      const count = T.dateCount(trip.start, trip.end);
      if ((trip.start || trip.end) && count === null) return feedback('請完整填寫出發日期與回程日期。');
      if (count !== null && count < 1) return feedback('回程日期不可早於出發日期。');
      if (count > T.MAX_DAYS) return feedback(`最多支援 ${T.MAX_DAYS} 天，請調整日期。`);
      const next = count === null ? state.days : T.reconcileDays(state.days,count);
      if (!next) return feedback(`第 ${count+1} 天之後仍有地點或用餐時段。請先移動或移除，再縮短旅程。`);
      state.trip = trip;
      state.days = next;
      state.day = Math.min(state.day,next.length-1);
      const ok = commit();
      feedback(ok ? `旅程已儲存${count ? `，共 ${count} 天` : ''}。` : '瀏覽器未能儲存；目前的變更只保留到重新整理或關閉頁面為止。');
      renderPlan();
      updateTripPreview();
    });
    $('#filters').innerHTML = TAGS.map(tag => `<button type="button" data-tag="${esc(tag)}" aria-pressed="false">${esc(tag)}</button>`).join('');
    $('#filters').addEventListener('click', event => {
      const tag = event.target.closest('[data-tag]')?.dataset.tag;
      if (!TAGS.includes(tag)) return;
      mainTag = mainTag === tag ? '' : tag;
      if (!mainTag || mainTag === secondaryTag) secondaryTag = '';
      filterChanged();
    });
    $('#secondaryTag').insertAdjacentHTML('beforeend', TAGS.map(tag => `<option value="${esc(tag)}">${esc(tag)}</option>`).join(''));
    $('#secondaryTag').addEventListener('change', event => {
      const value = event.target.value;
      secondaryTag = mainTag && value !== mainTag && TAGS.includes(value) ? value : '';
      filterChanged();
    });
    $('#resetFilters').addEventListener('click', () => { mainTag = ''; secondaryTag = ''; filterChanged(); $('#filters button').focus(); });
    $('#showMore').addEventListener('click', () => { visibleLimit += BATCH; renderCards(true); });
    $('.jump-plan').addEventListener('click', () => $('#planner').focus({preventScroll:true}));
    $('#cards').addEventListener('click', event => {
      const btn = event.target.closest('[data-add]');
      if (!btn) return;
      const p = byId.get(btn.dataset.add);
      const target = state.day;
      if (!p?.public_pick) return;
      if (state.days[target].some(item => item.id === p.id)) return toast(`這個地點已在第 ${target+1} 天。`);
      state.days[target].push({id:p.id,mins:p.stay_minutes});
      commit(`已加入第 ${target+1} 天。`);
      renderPlan();
    });
    $('#days').addEventListener('click', event => {
      const button = event.target.closest('[data-day]');
      if (!button) return;
      selectDay(Number(button.dataset.day));
    });
    $('#planningDay').addEventListener('change', e => selectDay(Number(e.target.value)));
    for (const button of [$('#addDay'),$('#addPlanningDay')]) button.addEventListener('click', addPlanningDay);
    for (const button of document.querySelectorAll('[data-add-meal]')) button.addEventListener('click', () => addMeal(button.dataset.addMeal));
    $('#clearPlan').addEventListener('click', () => {
      if (!confirm('確定清空所有天數的地點與用餐？旅程日期、航班與住宿資料會保留。')) return;
      state.days = state.days.map(() => []);
      commit('已清空地點與用餐，保留旅程日期。'); renderPlan();
    });
    $('#stops').addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const items = state.days[state.day];
      const {up,down,remove,suggestMeal} = button.dataset;
      if (suggestMeal) return addMeal(suggestMeal,Number(button.closest('[data-schedule-slot]').dataset.scheduleSlot));
      if (remove !== undefined) {
        const [item] = items.splice(+remove,1);
        commit(T.isMeal(item) ? '已移除用餐時段。' : '已移除地點。'); renderPlan();
        ($(`#stops [data-remove="${Math.min(+remove, items.length-1)}"]`) || $(`#days [data-day="${state.day}"]`)).focus({preventScroll:true});
        return;
      }
      const i = Number(up ?? down), j = i + (up !== undefined ? -1 : 1);
      if (!items[i] || !items[j]) return;
      [items[i],items[j]] = [items[j],items[i]];
      commit(); renderPlan();
      const selector = up !== undefined ? 'up' : 'down';
      ($(`#stops [data-${selector}="${j}"]:not(:disabled)`) || $(`#stops [data-${selector==='up'?'down':'up'}="${j}"]`))?.focus({preventScroll:true});
    });
    $('#stops').addEventListener('change', event => {
      const field = event.target;
      const items = state.days[state.day];
      if (field.dataset.min !== undefined) {
        const item = items[+field.dataset.min];
        if (!item) return;
        item.mins = Math.max(5, Math.min(1440, Math.round(field.valueAsNumber || item.mins)));
        field.value = item.mins;
        commit();
        const flights = T.flightForDay(state.trip,state.day);
        renderTotals(items,flights);
        renderSchedule(items,flights);
      } else if (field.dataset.moveDay !== undefined) {
        const from = state.day, target = Number(field.value), index = Number(field.dataset.moveDay);
        if (target === from || !validTarget(target) || !items[index]) return;
        ensureDay(target);
        const moving = items[index];
        if (state.days[target].some(item => T.isMeal(moving) ? item.meal === moving.meal : item.id === moving.id)) {
          field.value = from;
          const name = T.isMeal(moving) ? T.MEALS[moving.meal].label : '這個地點';
          return toast(`${name}已在第 ${target+1} 天。`);
        }
        state.days[target].push(items.splice(index,1)[0]);
        commit(`已移至第 ${target+1} 天。`); renderPlan();
        ($(`#stops [data-move-day="${Math.min(index,items.length-1)}"]`) || $(`#days [data-day="${from}"]`)).focus({preventScroll:true});
      }
    });
  }
  async function init() {
    const readCatalog = id => JSON.parse(document.getElementById(id).textContent);
    const publicCatalog = readCatalog('places-public');
    const archived = readCatalog('places-archived');
    places = publicCatalog;
    // The archive only restores old, manually saved entries; cards never read from it.
    const catalog = [...publicCatalog,...archived];
    byId = new Map(catalog.map(p => [p.id,p]));
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem('tabibiyori-v1')); }
    catch { storageWarning('未能讀取先前的行程；本次會從空白行程開始。'); }
    state = T.restoreState(saved,catalog);
    $('#hotelArea').insertAdjacentHTML('beforeend',T.HOTEL_AREAS.map(area=>`<option>${esc(area)}</option>`).join(''));
    for (const [key,value] of Object.entries(state.trip)) if (form.elements[key]) form.elements[key].value = value;
    if (Object.entries(state.trip).some(([key,value]) => value && !['start','end','people'].includes(key))) $('#flightFields').open = true;
    bind(); updateTripPreview(); renderFilters(); renderPlan(); renderCards();
  }
  init().catch(error => {
    $('#resultCount').textContent = '載入失敗';
    $('#cards').textContent = '無法載入東京地點。請重新完整解壓縮，再開啟包內 index.html。';
    $('#saveTrip').disabled = true;
    console.error(error);
  });
})();
