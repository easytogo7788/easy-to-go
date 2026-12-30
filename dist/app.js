(() => {
  'use strict';
  const T = globalThis.TripUtils;
  const KEY = 'easy-to-go-v1';
  const MAX_IMPORT_BYTES = 1024 * 1024;
  const TAGS = ['美食街區','逛街購物','文青散步','經典景點','夜景・展望台','動漫・遊戲','親子景點','美術館・展覽'];
  const EDITORIAL_TAG = '__editorial__', BLOGGER_TAG = '__blogger__';
  const BATCH = 10;
  let visibleLimit = 6;
  const messages = {
    nearby:'預計出關時間已達 15:00，建議先安排住宿附近的景點或晚餐。',
    rest:'預計出關時間已達 20:00 或跨日，建議先到住宿休息。',
    'early-departure':'回程航班在 12:00 前起飛，不建議當天安排景點。',
    busy:'地點停留合計超過 6 小時，行程偏滿。'
  };
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const external = (url, text, css = '') => `<a class="${css}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
  const bloggerExternal = (url, text) => {
    try {
      const target = new URL(url);
      if (target.protocol !== 'https:' && target.protocol !== 'http:') return '';
      target.searchParams.set('utm_source','easytogo'); target.searchParams.set('utm_medium','ranking');
      return `<a href="${esc(target.href)}" target="_blank" rel="noopener" referrerpolicy="origin">${esc(text)} ↗</a>`;
    }
    catch { return ''; }
  };
  const fmt = value => value.replace('T',' ');
  const tripTemplate = $('#tripSettingsTemplate');
  if (tripTemplate && !$('#tripSettings')) {
    $('#tripSettingsMount')?.append(tripTemplate.content.cloneNode(true));
    tripTemplate.remove();
  }
  const form = $('#tripForm');
  let mainTag = EDITORIAL_TAG, secondaryTag = '', searchQuery = '', areaFilter = '', accessFilter = '', practicalFilter = '';
  const TOOLBOX_KEY = 'etg_toolbox_v1';
  const PRETRIP_KEY = 'etg_pretrip_v1';
  let activeToolTab = 'tax';
  let toolboxState = null;
  let mustBuyData = null, mustBuyCountry = 'JP', mustBuyCat = '', mustBuyQuery = '';
  let pretripData = null, pretripTab = 'checklist', pretripCountry = 'ALL', pretripSeason = 'winter', pretripChecked = new Set(), pbMah = 20000, pbVolt = 3.7;
  let places = [], catalog = [], routes = [], byId = new Map(), state, pendingShare = null, pendingShareSource = 'share', timer, bloggerRanking = {}, rankingMeta = {}, rankingSort = 'editorial';
  let cities = [], cityByName = new Map(), cityById = new Map(), airportMeta = {...T.AIRPORTS}, loadedCities = new Set(), homepageP0 = null, popularHotelsByCity = {};
  let exchangeRates = { updated_at: '2026-12-23', JPY_TWD: 0.212, KRW_TWD: 0.0232, source: '公開參考匯率' };
  const PRIMARY_HERO_CITY_IDS = new Set(['tokyo', 'osaka', 'kyoto', 'fukuoka', 'okinawa', 'seoul', 'busan']);
  let routesFoldUserToggled = false;
  let hadStoredTrip = false, returnEditTracked = false, firstManualPickTracked = false;
  function roundTwd(amount) {
    const n = Math.round(amount);
    if (n >= 100) return Math.round(n / 10) * 10;
    return Math.max(1, n);
  }
  function formatBudgetWithTwd(raw) {
    const text = String(raw || '').trim();
    if (!text || /NT\$|台幣/i.test(text)) return text;
    const jpyRate = Number(toolboxState?.rates?.JPY || exchangeRates.JPY_TWD || 0.212);
    const krwRate = Number(toolboxState?.rates?.KRW || exchangeRates.KRW_TWD || 0.0232);
    const parseNum = s => Number(String(s).replace(/,/g, ''));
    const rangeMatch = text.match(/([¥₩])\s*([\d,]+)\s*[–\-~～]\s*[¥₩]?\s*([\d,]+)/);
    if (rangeMatch) {
      const rate = rangeMatch[1] === '₩' ? krwRate : jpyRate;
      const a = roundTwd(parseNum(rangeMatch[2]) * rate);
      const b = roundTwd(parseNum(rangeMatch[3]) * rate);
      return `${text}（約 NT$${a.toLocaleString('en-US')}–${b.toLocaleString('en-US')}）`;
    }
    const singleMatch = text.match(/([¥₩])\s*([\d,]+)/);
    if (singleMatch) {
      const rate = singleMatch[1] === '₩' ? krwRate : jpyRate;
      const val = parseNum(singleMatch[2]);
      if (val > 0) return `${text}（約 NT$${roundTwd(val * rate).toLocaleString('en-US')}）`;
    }
    return text;
  }
  function trackEvent(name) {
    if (typeof window.umami?.track === 'function') window.umami.track(name);
  }
  function markTripEdited() {
    if (hadStoredTrip && !returnEditTracked) {
      trackEvent('return_edit');
      returnEditTracked = true;
    }
  }
  function initUmami() {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]') return;
    const cfg = globalThis.SiteConfig || {};
    if (!String(cfg.umamiWebsiteId || '').trim() || !T.isHttpUrl(String(cfg.umamiScriptUrl || ''))) return;
    if (document.querySelector('script[data-easy-to-go-umami]')) return;
    const script = document.createElement('script');
    script.defer = true;
    script.src = String(cfg.umamiScriptUrl).trim();
    script.dataset.websiteId = String(cfg.umamiWebsiteId).trim();
    script.dataset.easyToGoUmami = 'true';
    document.head.append(script);
  }
  function feedbackUrl(place = '') {
    const cfg = globalThis.SiteConfig || {};
    const raw = String(cfg.feedbackFormUrl || '').trim();
    const repo = T.isHttpUrl(cfg.repoUrl) ? cfg.repoUrl.trim().replace(/\/+$/, '') : '';
    const base = T.isHttpUrl(raw) ? raw : (repo ? `${repo}/issues/new/choose` : '');
    if (!base) return '';
    try {
      const url = new URL(base, location.href);
      url.searchParams.set('page', `${location.pathname}${location.hash}`);
      if (place) url.searchParams.set('place', place);
      return url.href;
    } catch { return base; }
  }

  let undoAction = null;
  function toast(text, undoFn = null) {
    const el = $('#toast');
    if (!el) return;
    undoAction = typeof undoFn === 'function' ? undoFn : null;
    if (undoAction) {
      el.innerHTML = `<span>${esc(text)}</span><button type="button" class="toast-undo" id="toastUndoBtn">復原</button>`;
    } else {
      el.textContent = text;
    }
    clearTimeout(timer);
    timer = setTimeout(() => { el.textContent = ''; undoAction = null; }, undoAction ? 5200 : 2800);
  }
  function snapshotState() {
    return JSON.parse(JSON.stringify(state));
  }
  function restoreUndoSnapshot(snap, msg = '已復原上一步操作。') {
    state = snap;
    syncFormFromState();
    commit(msg);
    renderPlan();
    updateTripPreview();
  }
  function initOfflinePwa() {
    const syncOnline = () => {
      const banner = $('#offlineBanner');
      if (banner) banner.hidden = navigator.onLine !== false;
    };
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    const okHost = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if ('serviceWorker' in navigator && okHost) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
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
  const currentCity = () => T.dayCity(state.trip,state.day);
  let browseCity = '';
  const currentPlaces = () => places.filter(p=>p.city===browseCity);
  const cityInfo = city => cityByName.get(city) || {};
  const mapProvider = city => cityInfo(city).map_provider || 'google';
  const mapLabel = city => cityInfo(city).map_provider_label || 'Google Maps';
  const timezoneLabel = city => cityInfo(city).timezone_label || '日本時間';
  const featured = () => cityInfo(browseCity).featured_ids || [];
  const ranked = () => cityInfo(browseCity).ranked_by_tag || {};
  let seasonalData = null, seasonalLive = null, activeSeasonalTab = 'autumn', seasonalTabManual = false;
  let heroChosenCity = '';
  let shownCity = '';
  function wantDays() { return state.days.length; }
  function hasDates() { return tripCount() >= 1 && tripCount() <= T.MAX_DAYS; }
  function dayOptions(current, max, cityLock = null) {
    return Array.from({length:max}, (_, i) => {
      const date = i < (tripCount() || 0) ? T.dateAt(state.trip.start,i) : '';
      const city = T.dayCity(state.trip,i);
      if (cityLock && city!==cityLock) return '';
      return `<option value="${i}"${i === current ? ' selected' : ''}>第 ${i+1} 天 · ${city}${date ? ' · '+date : ''}</option>`;
    }).join('');
  }
  function hotelLink(trip, city) {
    const hotel = T.cityHotel(trip, city);
    const provider = mapProvider(city);
    const dest = T.hotelDestination(hotel);
    if (dest) return T.directions(airportMeta[trip.arrivalAirport]?.query || '', dest, 'transit', provider);
    return T.hotelDirectMapUrl(hotel, provider);
  }
  function readForm() {
    const trip = Object.fromEntries([...new FormData(form)].map(([key,value]) => [key,value.trim()]));
    trip.cityPlan = [...document.querySelectorAll('[data-city-plan-row]')].flatMap(row => {
      const city = row.querySelector('[data-city]')?.value || '', days = Number(row.querySelector('[data-city-days]')?.value);
      return city && Number.isInteger(days) && days > 0 ? [{city,days}] : [];
    });
    trip.hotels = Object.fromEntries([...document.querySelectorAll('[data-hotel-row]')].map(row => {
      const city = row.dataset.hotelRow;
      return [city,{hotelName:row.querySelector('[data-hotel-name]')?.value.trim() || '',hotelAddress:row.querySelector('[data-hotel-address]')?.value.trim() || '',hotelArea:row.querySelector('[data-hotel-area]')?.value || ''}];
    }));
    // Old fields remain in persisted data, but this is the single generic model.
    return trip;
  }
  function renderTripEditors() {
    const plan = T.cityPlan(state?.trip || {cityPlan:[{city:cities[0]?.name_zh_hant || '',days:1}]});
    const options = cities.map(city=>`<option value="${esc(city.name_zh_hant)}">${esc(city.name_zh_hant)}</option>`).join('');
    $('#cityPlanRows').innerHTML = plan.map((row,index)=>`<div class="form-grid city-plan-row" data-city-plan-row><label>城市<select data-city>${options}</select></label><label>天數<input data-city-days type="number" min="1" max="${T.MAX_DAYS}" value="${row.days}"></label><button type="button" class="button quiet" data-remove-city-row="${index}" ${plan.length===1?'disabled':''}>移除</button></div>`).join('');
    [...document.querySelectorAll('[data-city-plan-row]')].forEach((row,index)=>row.querySelector('[data-city]').value=plan[index].city);
    const hotels = state?.trip?.hotels || {};
    $('#hotelRows').innerHTML = plan.map(row => {
      const h = hotels[row.city] || T.cityHotel(state.trip,row.city);
      const info = cityInfo(row.city);
      const mapHint = mapProvider(row.city) === 'naver' ? '可輸入地址，或直接貼 Naver Map／Google Maps 飯店連結' : '可輸入地址，或直接貼 Google Maps 飯店連結';
      const localLang = mapProvider(row.city) === 'naver' ? '韓文' : '日文';
      return `<div class="city-hotel-row" data-hotel-row="${esc(row.city)}"><p class="filter-label">${esc(row.city)}住宿（選填）</p><div class="hotel-ac-wrap"><label>住宿名稱（打繁中／英文／${localLang}自動聯想）<input data-hotel-name autocomplete="off" maxlength="120" placeholder="輸入關鍵字聯想熱門飯店（支援繁中、英文、${localLang}）" value="${esc(h.hotelName || '')}"></label><div class="hotel-ac-list" data-hotel-ac role="listbox" hidden></div></div><label>住宿地址或地圖連結<input data-hotel-address maxlength="240" placeholder="${esc(mapHint)}" value="${esc(h.hotelAddress || '')}"></label><label>住宿區域<select data-hotel-area><option value="">未選擇（填飯店名自動推測）</option>${(info.hotel_areas || []).map(area=>`<option ${h.hotelArea===area?'selected':''}>${esc(area)}</option>`).join('')}</select></label></div>`;
    }).join('');
  }
  function updateTripPreview() {
    const trip = readForm();
    const exit = T.addMinutes(trip.landing, 60);
    const landingDay = T.dateCount(trip.start,trip.landing.slice(0,10));
    const landingCity = T.dayCity(trip,landingDay>0 ? landingDay-1 : state.day);
    const preview = $('#clearancePreview');
    preview.hidden = !exit;
    preview.textContent = exit ? `預計出關時間：${fmt(exit)}（${timezoneLabel(landingCity)}，落地後 60 分鐘估算）` : '';
    const route = hotelLink(trip,landingCity);
    const link = $('#hotelRoute');
    link.hidden = !route;
    if (route) { link.href = route; link.textContent = `在 ${mapLabel(landingCity)} 查詢機場 → 住宿`; } else link.removeAttribute('href');
  }
  function renderFilters() {
    for (const button of $('#filters').children) button.setAttribute('aria-pressed', String(button.dataset.tag === mainTag));
    const pBar = $('#practicalFilters');
    if (pBar) {
      const isBusan = cityInfo(browseCity).id === 'busan';
      if (!isBusan && practicalFilter === 'busan_pass') practicalFilter = '';
      for (const button of pBar.children) {
        if (button.dataset.practical === 'busan_pass') button.hidden = !isBusan;
        button.setAttribute('aria-pressed', String(button.dataset.practical === practicalFilter));
      }
    }
    $('#resetFilters').hidden = !(TAGS.includes(mainTag) || searchQuery || areaFilter || accessFilter || practicalFilter);
    const select = $('#secondaryTag');
    select.disabled = !TAGS.includes(mainTag);
    for (const option of select.options) option.disabled = Boolean(mainTag && option.value === mainTag);
    select.value = secondaryTag;
    $('#areaFilter').value = areaFilter;
    if ($('#searchInput').value !== searchQuery) $('#searchInput').value = searchQuery;
    const access = $('#accessFilters');
    if (access) { access.hidden = !cityInfo(browseCity).show_access_badge; for (const button of access.children) button.setAttribute('aria-pressed', String(button.dataset.access === accessFilter)); }
    const activeCount = [areaFilter, accessFilter, secondaryTag, practicalFilter].filter(Boolean).length;
    const count = $('#moreFiltersCount');
    if (count) count.textContent = activeCount ? `（已選 ${activeCount}）` : '';
    const more = $('#moreFilters');
    if (more) more.open = matchMedia('(min-width: 34rem)').matches || activeCount > 0;
    const rankToggle = $('[data-ranking-sort]');
    if (rankToggle) {
      rankToggle.hidden = !TAGS.includes(mainTag);
      rankToggle.setAttribute('aria-pressed', String(rankingSort === 'popularity'));
      rankToggle.textContent = rankingSort === 'popularity' ? '改回編輯排序 ↕' : '按部落客熱度排序 ↕';
    }
  }
  function matchesPractical(p) {
    if (!practicalFilter) return true;
    const pr = p.practical || {};
    if (practicalFilter === 'rainy_day') return Boolean(pr.rainy_day);
    if (practicalFilter === 'solo_friendly') return pr.solo_friendly !== false;
    if (practicalFilter === 'accessible') return pr.accessible !== false;
    if (practicalFilter === 'no_cash_only') return !pr.cash_only;
    if (practicalFilter === 'busan_pass') return pr.busan_pass === 'free';
    return true;
  }
  function matchingPlaces() {
    const topic = TAGS.includes(mainTag) ? mainTag : '';
    const order = mainTag === EDITORIAL_TAG ? featured() : (ranked()[topic] || featured());
    const found = T.rankPlaces(currentPlaces(),topic,secondaryTag,order,searchQuery,areaFilter)
      .filter(p => (!accessFilter || p.access_mode === accessFilter) && matchesPractical(p));
    return (mainTag === BLOGGER_TAG || rankingSort === 'popularity') ? found.slice().sort((a,b) => (bloggerRanking[b.id]?.score || 0) - (bloggerRanking[a.id]?.score || 0)) : found;
  }
  function popularityBadge(place) {
    const rank = bloggerRanking[place.id];
    const total = Number(rank?.total_bloggers || rank?.unique_bloggers || 0);
    const recent = Number(rank?.recent_bloggers || 0);
    const date = String(rankingMeta.synced_at || '').slice(0,10);
    const suffix = date ? `（同步 ${esc(date)}）` : '';
    if (total >= 3 && recent > 0 && recent !== total) return `<p class="popularity-badge hot">🔥 近一年 ${recent} 位台灣部落客推薦（累計 ${total} 位）${suffix}</p>`;
    if (total >= 3) return `<p class="popularity-badge">📌 ${total} 位台灣部落客收錄推薦${suffix}</p>`;
    return '<p class="popularity-badge niche">✨ 小眾口袋推薦</p>';
  }
  function bloggerSources(place) {
    const posts = bloggerRanking[place.id]?.top_posts || [];
    if (!posts.length) return '';
    return posts.map(post => bloggerExternal(post.url, `${post.blog_name}（${String(post.updated_at || '').slice(0,7)} 更新）`)).join('');
  }
  function renderRankingAttribution() {
    const line = $('#rankingAttribution');
    if (!rankingMeta.source_count || !rankingMeta.synced_at) { line.hidden = true; return; }
    const date = String(rankingMeta.synced_at).slice(0,10);
    line.textContent = `已追蹤 ${rankingMeta.source_count} 位台灣獨立部落客（${rankingMeta.active_sources_hit || 0} 站同步成功 · 更新於 ${date}）`;
    line.hidden = false;
  }
  function renderRoutes() {
    const active = Boolean(browseCity) && !((TAGS.includes(mainTag)) || searchQuery || areaFilter);
    const section = $('#routesSection');
    section.hidden = !active;
    if (!active) return;
    const cityRoutes = routes.filter(route => route.city === browseCity);
    const fold = $('#routesFold');
    const titleEl = $('#routesTitle');
    if (titleEl) {
      titleEl.textContent = `🗺️ ${browseCity}精選半日遊路線（${cityRoutes.length} 條・展開一鍵加入）`;
    }
    if (fold && !routesFoldUserToggled) {
      fold.open = matchMedia('(min-width: 48rem)').matches;
    }
    $('#routeCards').innerHTML = cityRoutes.map(route => {
      const first = byId.get(route.stop_ids[0]);
      const chain = route.stop_ids.map(id => byId.get(id)?.name_zh_hant || id).join(' → ');
      const detailsOpen = matchMedia('(min-width: 34rem)').matches ? ' open' : '';
      return `<article class="route-card panel" data-route="${esc(route.id)}">
        ${first?.image ? `<div class="card-photo"><img src="${esc(first.image.url)}" width="640" height="360" loading="lazy" decoding="async" alt=""></div>` : ''}
        <h4>${esc(route.title)}</h4><p class="fine">${esc(route.subtitle)}</p>
        <p class="route-meta">${route.stop_ids.length} 站 · 停留共 ${route.total_stay_minutes} 分鐘（${esc(route.excluded_note)}）</p>
        <details class="route-details"${detailsOpen}><summary>路線說明與站點</summary><p class="route-meta">最佳時段：${esc(route.best_time)}<br>適合：${esc(route.fit_for)}</p><p class="route-chain">${esc(chain)}</p><p class="route-tip">小提醒：${esc(route.tip)}</p></details>
        <div class="route-actions"><button type="button" class="button quiet" data-route-save="${esc(route.id)}">＋ 收藏這條路線</button><button type="button" class="button primary" data-route-add="${esc(route.id)}">＋ 整條加入行程</button></div>
      </article>`;
    }).join('');
  }
  function renderCards(append = false) {
    if (!append) renderRoutes();
    if (!browseCity) {
      $('#resultTitle').textContent = '先選一個目的地城市';
      $('#resultCount').textContent = '尚未選擇';
      $('#cards').innerHTML = '<div class="postcard-empty" style="grid-column:1 / -1">✈︎ 請從上方選擇一座日韓城市。</div>';
      $('#showMore').hidden = true;
      return;
    }
    const found = matchingPlaces();
    const topic = TAGS.includes(mainTag) ? mainTag : '';
    const dining = T.nearbyDiningMatches(currentPlaces(),topic,secondaryTag,ranked()[topic] || featured(),searchQuery,areaFilter);
    const otherCity = cities.find(city => city.name_zh_hant !== browseCity && loadedCities.has(city.id))?.name_zh_hant || '';
    const other = otherCity ? T.rankPlaces(places.filter(p=>p.city===otherCity),topic,secondaryTag,(cityInfo(otherCity).ranked_by_tag || {})[topic] || cityInfo(otherCity).featured_ids || [],searchQuery,'') : [];
    const visible = Math.min(visibleLimit,found.length);
    const more = $('#showMore');
    const heading = mainTag === EDITORIAL_TAG
      ? `${browseCity}編輯精選`
      : mainTag === BLOGGER_TAG
        ? `${browseCity}台灣部落客推薦`
      : mainTag
      ? `${mainTag}｜${ranked()[mainTag]?.length ? 'Top 10 編輯推薦' : '全部地點'}`
      : (searchQuery || areaFilter)
        ? `${areaFilter ? `${areaFilter}｜` : ''}搜尋結果`
      : `${browseCity}${rankingSort === 'popularity' ? '部落客熱度' : '編輯精選'}`;
    $('#resultTitle').textContent = heading;
    $('#resultCount').textContent = !found.length && dining.length
      ? `找到 ${dining.length} 個附近用餐建議`
      : `已顯示 ${visible} / ${found.length} 個地點`;
    const list = $('#cards');
    const start = append ? list.childElementCount : 0;
    const renderCompactBadges = p => {
      const chips = [];
      const rank = bloggerRanking[p.id];
      const total = Number(rank?.total_bloggers || rank?.unique_bloggers || 0);
      const recent = Number(rank?.recent_bloggers || 0);
      if (recent > 0) chips.push(`<span class="chip-pill is-hot">🔥 ${recent} 位部落客</span>`);
      else if (total >= 3) chips.push(`<span class="chip-pill">📌 ${total} 位部落客</span>`);
      for (const tag of (p.tags || []).slice(0, 2)) chips.push(`<span class="tag">${esc(tag)}</span>`);
      const pr = p.practical || {};
      if (pr.rainy_day) chips.push('<span class="practical-badge is-rainy">☔ 雨天備案</span>');
      if (pr.cash_only) chips.push('<span class="practical-badge is-cash">⚠️ 現金</span>');
      if (pr.busan_pass === 'free') chips.push('<span class="practical-badge is-pass">🎟️ Pass 免費</span>');
      const micro = p.micro;
      if (micro) {
        const booking = {free:'🟢 免預約',recommended:'🟡 建議預約',must_book:'🔴 須提前預約'}[micro.booking_level] || '';
        if (booking) chips.push(`<span class="chip-pill booking-badge ${esc(micro.booking_level)}">${booking}</span>`);
        if (micro.budget) chips.push(`<span class="chip-pill" title="參考匯率更新：${esc(exchangeRates.updated_at)}">💴 ${esc(formatBudgetWithTwd(micro.budget))}</span>`);
      }
      if (cityInfo(p.city).show_access_badge && p.access_mode) {
        chips.push(`<span class="chip-pill">${p.access_mode === 'driving' ? '🚗 建議自駕' : '🚝 不自駕可達'}</span>`);
      }
      return chips.length ? `<div class="card-meta-strip">${chips.join('')}</div>` : '';
    };
    const renderMicroHtml = p => {
      const micro = p.micro;
      if (!micro) return '';
      const booking = {free:'🟢 免預約',recommended:'🟡 建議預約',must_book:'🔴 須提前預約'}[micro.booking_level] || '';
      const budgetText = micro.budget ? formatBudgetWithTwd(micro.budget) : '';
      return `<div class="micro-decisions">${micro.station_exit ? `<span>🚇 ${esc(micro.station_exit)}</span>` : ''}${micro.closed_best_time ? `<span>🕒 ${esc(micro.closed_best_time)}</span>` : ''}${budgetText ? `<span title="參考匯率更新：${esc(exchangeRates.updated_at)}">💴 ${esc(budgetText)}</span>` : ''}${booking ? `<span class="booking-badge ${esc(micro.booking_level)}">${booking}${micro.booking_note ? ` · ${esc(micro.booking_note)}` : ''}</span>` : ''}${micro.must_do_tip ? `<p>💡 ${esc(micro.must_do_tip)}</p>` : ''}</div>`;
    };
    const photoLink = p => (p.image?.kind === 'mood' || (p.tags || []).includes('美食街區'))
      ? external(T.search(p.map_query || `${p.name_zh_hant} ${p.city}`, mapProvider(p.city)), '📸 看實拍', 'button quiet photo-proof-link') : '';
    const cards = found.slice(start,visible).map(p => {
      const pr = p.practical || {};
      const phoneBtn = pr.jeju_phone
        ? `<button type="button" class="button quiet jeju-phone-btn" data-copy-text="${esc(pr.jeju_phone)}" data-copy-label="已複製濟州導航電話：${esc(pr.jeju_phone)}">📞 ${esc(pr.jeju_phone)}</button>`
        : '';
      const accessDetail = cityInfo(p.city).show_access_badge && p.access_mode
        ? (() => { const note = p.access_mode==='driving' ? (p.access_note || '').replace(/^建議自駕(?:前往)?[，、\s]*/, '') : (p.access_note || ''); return `<p class="access-badge ${esc(p.access_mode)}">${p.access_mode==='driving' ? '🚗 建議自駕' : esc(cityInfo(p.city).transit_access_label || '🚝 大眾運輸可達')}${note ? ` · ${esc(note)}` : ''}</p>`; })()
        : '';
      return `<article class="card" data-place="${p.id}">
      <div class="card-main">
        <div class="card-photo${p.image ? '' : ' card-placeholder'}">${p.image ? `<img src="${esc(p.image.url)}" width="640" height="360" loading="lazy" decoding="async" alt=""><span>${p.image.kind==='mood' ? '氛圍示意' : '地點實景'}</span>` : `<span class="placeholder-city">${esc(p.city || '')}</span>`}<button type="button" class="favorite-toggle${state.saved.includes(p.id) ? ' is-saved' : ''}" data-save="${esc(p.id)}" aria-label="${state.saved.includes(p.id) ? '取消收藏' : '收藏'}：${esc(p.name_zh_hant)}" aria-pressed="${state.saved.includes(p.id)}">${state.saved.includes(p.id) ? '♥' : '♡'}</button></div>
        <div class="card-body">
          <p class="card-place">${esc(p.area)} · 停留 ${p.stay_minutes} 分</p>
          <h4 tabindex="-1">${esc(p.name_zh_hant)}</h4>
          <p class="card-reason">${esc(p.reason)}</p>
          ${renderCompactBadges(p)}
        </div>
      </div>
      ${p.seasonal_note ? `<p class="seasonal-badge">${esc(p.seasonal_note)}</p>` : ''}
      <div class="card-footer">
        <details class="sources" name="place-details"><summary>詳情・預約・來源</summary>
          <div class="card-detail-drawer">
            ${popularityBadge(p)}
            ${renderMicroHtml(p)}
            ${accessDetail}
            <p class="card-decision">${p.reservation_note ? `預約：${esc(p.reservation_note)}` : typeof p.requires_reservation === 'boolean' ? (p.requires_reservation ? '一般入場須預約' : '一般入場無須預約') : '預約資訊請見官方公告'}${pr.payment_note ? `<br>付款：${esc(pr.payment_note)}` : ''}${pr.weather_note ? `<br>天候：${esc(pr.weather_note)}` : ''}${p.planning_note ? `<br>建議：${esc(p.planning_note)}` : ''}${(pr.payment_note || pr.accessible !== undefined) ? `<br><span class="fine">核驗日期：2026-12 · ${external(p.official_url || (cityInfo(p.city).country_code === 'KR' ? 'https://english.visitkorea.or.kr/' : 'https://www.japan.travel/en/plan/'), '官方旅遊／場館資訊 ↗', 'text-link')}</span>` : ''}</p>
            ${photoLink(p)}
            <div class="source-links">${mapProvider(p.city)==='naver' ? external(T.search(p.map_query,'naver'),'在 Naver Map 查看') : ''}${p.official_url ? external(p.official_url,'官方資訊') : ''}${(p.source_urls || []).map((url,i) => external(url,`來源 ${i+1} · ${new URL(url).hostname.replace(/^www\./,'')}`)).join('')}${bloggerSources(p)}${p.image ? external(p.image.source_url, `圖片 · ${p.image.credit}`,'image-credit')+' '+external(p.image.license_url,`${p.image.license || '圖片授權'}${p.image.kind==='real' && /^CC BY/i.test(p.image.license || '') ? '（裁切）' : ''}`) : ''}${feedbackUrl(p.id) ? external(feedbackUrl(p.id), '💬 資料有誤／哪裡不好用？', 'text-link') : ''}</div>
          </div>
        </details>
        <div class="card-add">${phoneBtn}<button type="button" class="button primary" data-add="${p.id}" aria-label="加入行程：${esc(p.name_zh_hant)}">＋ 加入</button></div>
      </div>
      </article>`;
    }).join('');
    const diningHtml = !append && dining.length ? `<section class="nearby-dining"><h4>附近用餐建議</h4><p class="fine">這些是景點附近的用餐提示，不是餐廳清單。</p>${dining.slice(0,BATCH).map(p=>`<p><strong>${esc(p.name_zh_hant)}</strong>：${esc(p.dining_hint || '')}</p>`).join('')}</section>` : '';
    const cityHint = !append && searchQuery && other.length && (found.length < other.length || !found.length) ? `<p class="city-search-hint">${esc(otherCity)}有 ${other.length} 個相關地點 <button type="button" class="button quiet" data-switch-city="${otherCity}">切換查看</button></p>` : '';
    if (append) list.insertAdjacentHTML('beforeend', cards);
    else list.innerHTML = cityHint + (cards || (diningHtml ? '' : '<p class="empty">找不到符合這些標籤的地點。</p>')) + diningHtml;
    more.hidden = visible >= found.length;
    if (append) list.children[start]?.querySelector('h4')?.focus({preventScroll:true});
  }
  function filterChanged() {
    visibleLimit = (TAGS.includes(mainTag) || mainTag === BLOGGER_TAG || searchQuery || areaFilter || practicalFilter) ? BATCH : featured().length;
    renderFilters(); renderCards();
  }
  function renderFlight(flights) {
    const tr = state.trip;
    const city = currentCity(), hotel = T.cityHotel(tr,city), provider = mapProvider(city), mLabel = mapLabel(city);
    const flight = flights.map(f => {
      const isArrival = f.type === 'arrival';
      const title = isArrival ? '落地時間' : '回程起飛時間';
      const detail = [airportMeta[f.airport]?.label, f.number].filter(Boolean).join(' · ');
      const stay = [hotel.hotelName,hotel.hotelAddress].filter(Boolean).map(esc).join(' · ');
      const route = isArrival ? hotelLink(tr,city) : T.directions(T.hotelDestination(hotel),airportMeta[f.airport]?.query || '','transit',provider);
      return `<div class="flight-card"><p><strong>${title}</strong>：${esc(fmt(f.time))}（${esc(timezoneLabel(city))}）${detail ? ' · '+esc(detail) : ''}</p>
        ${isArrival && f.clearance ? `<p>預計出關時間：<strong>${esc(fmt(f.clearance))}</strong>（落地後 60 分鐘估算）</p>` : ''}
        ${isArrival && stay ? `<p>住宿：${stay}</p>` : ''}
        ${route ? external(route,isArrival?`在 ${mLabel} 查詢機場 → 住宿`:`在 ${mLabel} 查詢住宿 → 機場`,'text-link') : ''}</div>`;
    });
    const count = tripCount();
    if (count && [tr.landing, tr.departure].some(t => t && (t.slice(0,10) < tr.start || t.slice(0,10) > tr.end))) {
      flight.push('<p class="feedback">有航班日期不在旅程日期內，請核對目的地當地日期。</p>');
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
    const areas = items.filter(item => !T.isMeal(item) && !T.isCustom(item)).map(item => byId.get(item.id)?.planning_area).filter(Boolean);
    const backtrack = areas.find((area, index) => index > 1 && area === areas[index - 2] && area !== areas[index - 1]);
    warning.hidden = !(backtrack || areaCount > 2);
    warning.textContent = backtrack ? `⚠️ 偵測到跨區折返（例：${areas.join(' → ')}），建議把同區景點排在一起` : areaCount > 2 ? `今天跨了 ${areaCount} 個區域，可能較趕` : '';
    const transition = state.day>0 && currentCity()!==T.dayCity(state.trip,state.day-1);
    const schedule = T.daySchedule(items,flights,{transferArrival:transition ? state.trip.transferArrival : ''});
    const {start,suggestions} = schedule;
    const arrival = flights.some(f=>f.type==='arrival' && f.clearance);
    $('#scheduleEstimate').textContent = transition && !state.trip.transferArrival ? '交通待確認：城市移動日尚未設定抵達時間；以下為粗略節奏參考（不含交通與排隊）。' : `粗略節奏參考：從${arrival?'預計出關時間 ':''}${clockLabel(start)} 起算，只加總地點停留與已加入的用餐時間，不含交通與排隊。`;
    if (schedule.conflicts?.length) $('#areaWarning').textContent=`固定時間衝突：${schedule.conflicts.map(c=>`${c.name || '行程'}晚 ${c.lateBy} 分`).join('；')}`;
    const cityNow = currentCity(), providerNow = mapProvider(cityNow), mLabelNow = mapLabel(cityNow);
    const late = T.lateReturn(items,byId,T.cityHotel(state.trip,cityNow),suggestions.some(s=>s.kind==='night'),providerNow,cityInfo(cityNow).hotel_areas);
    const info = $('#lateReturn');
    info.hidden = !late;
    info.innerHTML = late ? `<p><strong>晚間回程提醒</strong>：住宿在${esc(late.area)}，出發前可確認返回住宿的路線與末班車。</p>${late.url ? external(late.url,`在 ${mLabelNow} 查詢最後一站 → 住宿`,'text-link') : ''}` : '';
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
  function isCityUnpicked() {
    return !heroChosenCity && !T.hasUserData(state);
  }
  function renderPlanningDay() {
    const status = $('#planningStatus');
    const select = $('#planningDay');
    const addPlanBtn = $('#addPlanningDay');
    if (isCityUnpicked()) {
      status.textContent = '正在規劃';
      $('#planningCity').textContent = '尚未選擇目的地';
      select.innerHTML = '<option value="0">先點選上方城市</option>';
      select.disabled = true;
      for (const button of [$('#addDay'), addPlanBtn]) {
        button.hidden = true;
      }
      return;
    }
    const label = `正在規劃：第 ${state.day+1} 天`;
    $('#planningCity').textContent = currentCity();
    if (status.textContent !== label) status.textContent = label;
    select.innerHTML = dayOptions(state.day,wantDays());
    select.disabled = false;
    for (const button of [$('#addDay'),addPlanBtn]) {
      button.hidden = hasDates();
      button.disabled = wantDays() >= T.MAX_DAYS;
    }
    if (addPlanBtn) addPlanBtn.textContent = `＋ 新增 1 天${browseCity}`;
  }
  function currentSeasonKey() {
    const m = new Date().getMonth() + 1;
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }
  function renderBoardingPass(cityName, animate = false) {
    const passEl = $('#heroPass');
    if (!passEl) return;
    const c = cityName ? cityByName.get(cityName) : null;
    const cc = c?.country_code || 'JP';
    const flag = cc === 'KR' ? '🇰🇷' : '🇯🇵';
    const codes = (c?.airports || []).map(a => a.code);
    const mainCode = codes[0] || c?.id?.toUpperCase().slice(0, 3) || '???';
    const altCodes = codes.length > 1 ? ` · 或 ${codes.slice(1).join('/')}` : '';
    const now = new Date();
    const postmarkYm = `${now.getFullYear()} · ${String(now.getMonth() + 1).padStart(2, '0')}`;
    const seasonText = c?.seasonal_picks?.[currentSeasonKey()] || '四季皆宜';
    const spotLabel = c?.hero_spot || c?.name_zh_hant || '';
    const boardingPassImage = c?.hero_image || (c ? `assets/locations/${c.id}-01.webp` : '');
    passEl.className = `bp-pass ${c ? (cc === 'KR' ? 'kr' : 'jp') : 'empty'}`;
    passEl.innerHTML = `
      <div class="bp-main">
        <div class="bp-top"><span>BOARDING PASS · 登機證</span><b>${c ? `${flag} ${esc(c.country_zh_hant || '日本')}` : '目的地未定'}</b></div>
        <div class="bp-route">
          <div class="bp-apt"><span class="c">TPE</span><span class="n">台北 · 桃園</span></div>
          <div class="bp-line"><span>✈︎</span></div>
          <div class="bp-apt to"><span class="c">${esc(mainCode)}</span><span class="n">${c ? `${esc(c.name_zh_hant)}${esc(altCodes)}` : '← 先選目的地'}</span></div>
        </div>
        <div class="bp-fields">
          <div class="bp-f"><small>時差</small><b>${c ? esc(c.tz_offset || '+1 小時') : '—'}</b></div>
          <div class="bp-f"><small>飛行時間</small><b>${c && c.flight_time ? `約 ${esc(c.flight_time)}` : '—'}</b></div>
          <div class="bp-f"><small>地圖導航</small><b>${c ? esc(c.map_provider_label || 'Google Maps') : '—'}</b></div>
          <div class="bp-f"><small>這季推薦</small><b>${c ? esc(seasonText) : '—'}</b></div>
        </div>
        <div class="bp-barcode" aria-hidden="true"></div>
      </div>
      <div class="bp-stub">
        <figure class="bp-polaroid">${c ? `<img src="${esc(boardingPassImage)}" alt="${esc(spotLabel)}"><figcaption>${esc(spotLabel)}</figcaption>` : '<div class="blank">等你決定<br>下一站</div><figcaption>&nbsp;</figcaption>'}</figure>
        ${c ? `<div class="bp-postmark"><span><b>${esc(c.en_code || c.id.toUpperCase())}</b>EASY TO GO<br>${esc(postmarkYm)}</span></div>` : ''}
      </div>`;
    if (animate && c) {
      void passEl.offsetWidth;
      passEl.classList.add('flip', 'stamp');
    }
  }
  function renderHeroPostcards(cityName) {
    const rail = $('#heroPostcards'), titleEl = $('#postcardsTitle'), hintEl = $('#postcardsHint');
    if (!rail) return;
    const c = cityName ? cityByName.get(cityName) : null;
    if (!c) {
      if (titleEl) titleEl.textContent = '城市明信片・先逛氛圍';
      if (hintEl) hintEl.textContent = '選好目的地後，這裡會出現該城市的明信片。';
      rail.innerHTML = '<div class="postcard-empty">✈︎ 選一座日韓城市，先逛它的旅行氛圍</div>';
      return;
    }
    const cityPlaces = places.filter(p => p.city === c.name_zh_hant && p.image?.url);
    const featuredOrder = new Map((c.featured_ids || []).map((id, i) => [id, i]));
    const picks = [...cityPlaces]
      .sort((a, b) => (featuredOrder.get(a.id) ?? 999) - (featuredOrder.get(b.id) ?? 999) || a.id.localeCompare(b.id))
      .slice(0, 8);
    if (titleEl) titleEl.textContent = `${c.name_zh_hant}明信片`;
    if (hintEl) hintEl.textContent = '往右滑看更多 · 點 ♡ 直接加入收藏';
    rail.innerHTML = picks.map((p, i) => {
      const saved = state?.saved?.includes(p.id);
      return `<article class="postcard" style="animation-delay:${i * 55}ms">
        <img src="${esc(p.image.url)}" width="640" height="360" alt="" loading="lazy" decoding="async">
        <button type="button" class="postcard-save${saved ? ' is-saved' : ''}" data-save="${esc(p.id)}" aria-pressed="${Boolean(saved)}" aria-label="${saved ? '取消收藏' : '收藏'}：${esc(p.name_zh_hant)}">${saved ? '♥' : '♡'}</button>
        <b>${esc(p.name_zh_hant)}</b><small>${esc(p.area)}</small>
      </article>`;
    }).join('') + `<button type="button" class="postcard more" data-more-city="${esc(c.name_zh_hant)}" style="animation-delay:${picks.length * 55}ms"><span><b>→</b><br>看更多${esc(c.name_zh_hant)}地點</span></button>`;
    rail.scrollTo({ left: 0 });
  }
  function renderStarterTemplates() {
    const box = $('#starterTemplates');
    if (!box) return;
    const city = browseCity || heroChosenCity || '';
    const templates = homepageP0?.starter_templates || [];
    if (!city) {
      box.innerHTML = '';
      return;
    }
    const aiBtn = `<button type="button" class="button quiet ai-card-btn" data-open-ai-card="${esc(city)}">🤖 複製 AI 規劃卡</button>`;
    const matched = templates.filter(t => t.city === city);
    if (matched.length) {
      box.innerHTML = `<span class="starter-label">⚡ ${esc(city)}新手範本</span>${matched.map(t => `<button type="button" class="button quiet" data-starter-template="${esc(t.id)}" title="${esc(t.tagline || '')}">一鍵載入：${esc(t.badge)}</button>`).join('')}${aiBtn}`;
      return;
    }
    const cityRoutes = routes.filter(r => r.city === city);
    const dayCount = Math.min(3, Math.max(1, cityRoutes.length));
    box.innerHTML = `<span class="starter-label">⚡ ${esc(city)}新手範本</span><button type="button" class="button quiet" data-starter-city="${esc(city)}">一鍵建立 ${esc(city)} ${dayCount} 日經典行程</button>${aiBtn}`;
  }
  async function applyCityStarterTemplate(cityName) {
    const city = cityByName.get(cityName);
    if (!city) return;
    await loadCity(city.id);
    const cityRoutes = routes.filter(r => r.city === city.name_zh_hant);
    const used = new Set();
    let days = cityRoutes.slice(0, 3).map(route => route.stop_ids.filter(id => byId.has(id) && !used.has(id)).map(id => {
      used.add(id);
      return {id, mins: byId.get(id).stay_minutes};
    })).filter(day => day.length);
    if (!days.length) {
      const picks = (city.featured_ids || []).filter(id => byId.has(id)).slice(0, 6);
      if (picks.length) days = [picks.slice(0, 3), picks.slice(3, 6)].filter(d => d.length).map(d => d.map(id => ({id, mins: byId.get(id).stay_minutes})));
    }
    if (!days.length) return toast('此城市範本資料尚未載入完成，請稍後再試。');
    state.trip = {...state.trip, start:'', end:'', cityPlan:[{city:city.name_zh_hant, days:days.length}]};
    state.days = days;
    state.day = 0;
    heroChosenCity = city.name_zh_hant;
    browseCity = city.name_zh_hant;
    shownCity = city.name_zh_hant;
    areaFilter = ''; secondaryTag = ''; searchQuery = ''; practicalFilter = '';
    syncFormFromState();
    markTripEdited(); trackEvent('trip_start_template');
    commit(`已建立 ${city.name_zh_hant} ${days.length} 日經典行程！`);
    renderBoardingPass(city.name_zh_hant, true);
    renderHeroPostcards(city.name_zh_hant);
    renderStarterTemplates();
    renderPlan();
    renderSeasonalRadar();
    filterChanged();
    $('#planner')?.scrollIntoView({behavior:'smooth', block:'start'});
  }
  async function applyStarterTemplate(templateId) {
    const template = (homepageP0?.starter_templates || []).find(item => item.id === templateId);
    if (!template || !cityByName.has(template.city) || !Array.isArray(template.days)) return;
    await loadCity(template.city_id);
    const days = template.days.map(day => day.filter(id => byId.has(id)).map(id => ({id, mins: byId.get(id).stay_minutes})));
    if (!days.length || days.some(day => !day.length)) return toast('範本資料尚未完整載入，請稍後再試。');
    state.trip = {...state.trip, start:'', end:'', cityPlan:[{city:template.city, days:days.length}]};
    state.days = days;
    state.day = 0;
    heroChosenCity = template.city;
    browseCity = template.city;
    shownCity = template.city;
    areaFilter = ''; secondaryTag = ''; searchQuery = ''; practicalFilter = '';
    syncFormFromState();
    markTripEdited(); trackEvent('trip_start_template');
    commit(`已載入「${template.badge}」${days.length} 日行程！`);
    renderBoardingPass(template.city, true);
    renderHeroPostcards(template.city);
    renderPlan();
    renderSeasonalRadar();
    filterChanged();
    $('#planner')?.scrollIntoView({behavior:'smooth', block:'start'});
  }
  function syncBrowseCityUI() {
    for (const button of document.querySelectorAll('#citySwitcher [data-browse-city]')) {
      const active = button.dataset.browseCity === browseCity;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('primary', active);
      button.classList.toggle('quiet', !active);
    }
    for (const stamp of document.querySelectorAll('#heroStamps [data-hero-city]')) {
      const active = Boolean(heroChosenCity) && stamp.dataset.heroCity === heroChosenCity;
      stamp.setAttribute('aria-pressed', String(active));
      stamp.classList.toggle('active', active);
    }
    const mobileCityName = $('#mobileCityName');
    if (mobileCityName && browseCity) mobileCityName.textContent = browseCity;
    const moreCitiesBox = $('#heroMoreCities');
    const moreCitiesBtn = $('#toggleMoreCities');
    const chosenId = cityByName.get(heroChosenCity)?.id;
    if (moreCitiesBox && moreCitiesBtn && chosenId && !PRIMARY_HERO_CITY_IDS.has(chosenId)) {
      moreCitiesBox.hidden = false;
      moreCitiesBtn.setAttribute('aria-expanded', 'true');
      moreCitiesBtn.textContent = '− 收起更多城市';
    }
    const heroCta = $('#heroCta');
    if (heroCta) {
      heroCta.textContent = '⚡ 套用精選行程';
      heroCta.href = '#routesSection';
      heroCta.removeAttribute('aria-disabled');
    }
    const note = $('#browseCityNote');
    if (note && state) {
      const mismatch = Boolean(browseCity) && !isCityUnpicked() && browseCity !== currentCity();
      note.hidden = !mismatch;
      if (mismatch) {
        const matchDayIdx = state.days.findIndex((_, i) => T.dayCity(state.trip, i) === browseCity);
        note.innerHTML = matchDayIdx >= 0
          ? `目前排程在第 ${state.day+1} 天・${esc(currentCity())} <button type="button" class="button quiet note-quick-btn" data-jump-day="${matchDayIdx}">切到第 ${matchDayIdx+1} 天・${esc(browseCity)}</button>`
          : `目前排程在第 ${state.day+1} 天・${esc(currentCity())}，可點下方「＋ 新增 1 天${esc(browseCity)}」或先收藏。`;
      } else {
        note.textContent = '';
      }
    }
    const addPlanBtn = $('#addPlanningDay');
    if (addPlanBtn && browseCity) addPlanBtn.textContent = `＋ 新增 1 天${browseCity}`;
  }
  async function setBrowseCity(city, options = {}) {
    if (!cityByName.has(city)) return;
    await loadCity(cityByName.get(city).id);
    const changedHero = Boolean(options.selectHero) && heroChosenCity !== city;
    const wasEmptyTrip = state && !T.hasUserData(state);
    if (options.selectHero) heroChosenCity = city;
    if (options.selectHero && wasEmptyTrip) {
      state.trip.cityPlan = [{city, days: state.days.length}];
      syncFormFromState();
    }
    browseCity=city; shownCity=city; areaFilter='';
    const mismatchBox = $('#cityMismatch'); if (mismatchBox) mismatchBox.hidden = true;
    const areas=[...new Set(currentPlaces().map(p=>p.planning_area))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));
    $('#areaFilter').innerHTML='<option value="">全部區域</option>'+areas.map(area=>`<option value="${esc(area)}">${esc(area)}</option>`).join('');
    if (options.selectHero) {
      renderBoardingPass(heroChosenCity, changedHero);
      renderHeroPostcards(heroChosenCity);
    }
    renderStarterTemplates();
    if (options.selectHero && wasEmptyTrip) renderPlan();
    else syncBrowseCityUI();
    renderSeasonalRadar();
    filterChanged();
  }
  function selectDay(day) {
    if (!Number.isInteger(day) || day < 0 || day >= wantDays()) return;
    state.day = day;
    browseCity = currentCity();
    commit(); renderPlan();
  }
  function addCityDay(city) {
    if (hasDates() || wantDays() >= T.MAX_DAYS) return -1;
    if (!cityByName.has(city)) return -1;
    const plan = T.cityPlan(state.trip).map(row=>({...row}));
    let row = plan.find(item=>item.city===city), insertAt;
    if (row) { insertAt = plan.slice(0,plan.indexOf(row)+1).reduce((n,item)=>n+item.days,0); row.days++; }
    else { insertAt = state.days.length; plan.push({city,days:1}); }
    state.days.splice(insertAt, 0, []);
    state.trip.cityPlan = plan;
    syncFormFromState();
    return insertAt;
  }
  function addPlanningDay(city = browseCity) {
    const targetCity = cityByName.has(city) ? city : currentCity();
    const index = addCityDay(targetCity);
    if (index < 0) return;
    selectDay(index);
    toast(`已新增第 ${index + 1} 天・${targetCity}。`);
  }
  function stopTitle(item) {
    if (T.isMeal(item)) return T.MEALS[item.meal].label;
    if (T.isCustom(item)) return item.name;
    return byId.get(item.id)?.name_zh_hant || '';
  }
  function syncFormFromState() {
    for (const [key,value] of Object.entries(state.trip)) if (form.elements[key]) form.elements[key].value = value;
    $('#flightFields').open = Object.entries(state.trip).some(([key,value]) => value && !['start','end','people','tokyoDays','osakaDays','cityOrder','cityPlan','hotels'].includes(key));
    renderTripEditors(); syncTwoCityFields();
  }
  async function copyText(text, successMessage) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return toast(successMessage);
      }
    } catch {}
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand?.('copy');
    area.remove();
    toast(ok ? successMessage : '瀏覽器未允許自動複製，請手動匯出或選取複製。');
  }
  function showShareBanner(sharedState, source = 'share') {
    pendingShare = sharedState;
    pendingShareSource = source;
    const summary = T.summarizeState(sharedState);
    const customNote = summary.customStops ? `，含 ${summary.customStops} 個自訂地點` : '';
    const prefix = source === 'ai' ? '偵測到 AI 規劃的行程' : '偵測到分享的行程';
    $('#shareBannerText').textContent = `${prefix}（共 ${summary.dayCount} 天 · ${summary.stops} 個地點${customNote}）。要匯入並取代目前瀏覽器內的行程嗎？`;
    $('#shareBanner').hidden = false;
  }
  function updateSharePreview() {
    const line = $('#sharePreview');
    if (!line) return;
    const summary = T.summarizeState(state);
    const fields = [
      ['航班', $('#shareFlights').checked],
      ['住宿', $('#shareHotels').checked],
      ['自訂地點備註', $('#shareNotes').checked]
    ];
    const included = fields.filter(([, checked]) => checked).map(([name]) => name);
    const excluded = fields.filter(([, checked]) => !checked).map(([name]) => name);
    line.textContent = `分享預覽：${summary.dayCount} 天、${summary.stops} 個地點（自訂 ${summary.customStops} 個）、收藏 ${state.saved.length} 個；包含${included.length ? `：${included.join('、')}` : '：不含選填敏感欄位'}；不包含${excluded.length ? `：${excluded.join('、')}` : '：無'}。`;
  }
  function savePreviousState() {
    try { localStorage.setItem(`${KEY}-prev`, JSON.stringify(state)); return true; }
    catch { toast('無法建立上一次行程備份；已取消取代。'); return false; }
  }
  function readPreviousState() {
    try {
      const raw = JSON.parse(localStorage.getItem(`${KEY}-prev`) || 'null');
      if (!raw || typeof raw !== 'object' || (!Array.isArray(raw.days) && !raw.trip)) return null;
      return T.restoreState(raw, catalog);
    } catch { return null; }
  }
  function updateRestoreButton() {
    const button = $('#restorePrevPlan');
    if (button) button.hidden = !readPreviousState();
  }
  function renderPlan() {
    renderPlanningDay();
    const city = currentCity();
    if (browseCity && shownCity!==browseCity) setBrowseCity(browseCity);
    else syncBrowseCityUI();
    const tr = state.trip;
    const items = state.days[state.day];
    const hadFocus = $('#days').contains(document.activeElement);
    const totalStops = state.days.reduce((n,day) => n + day.filter(item => !T.isMeal(item)).length,0);
    $('#navcount').textContent = totalStops;
    $('#navcount').dataset.zero = String(totalStops === 0);
    $('#savedCount').textContent=state.saved.length;
    $('#savedDockCount').textContent=state.saved.length;
    $('#savedDockCount').dataset.zero = String(state.saved.length === 0);
    for (const btn of document.querySelectorAll('.favorite-toggle[data-save], .postcard-save[data-save], .radar-save[data-save]')) {
      const saved = state.saved.includes(btn.dataset.save);
      const place = byId.get(btn.dataset.save);
      btn.textContent = saved ? '♥' : '♡';
      btn.setAttribute('aria-pressed', String(saved));
      btn.classList.toggle('is-saved', saved);
      if (place) btn.setAttribute('aria-label', `${saved ? '取消收藏' : '收藏'}：${place.name_zh_hant}`);
    }
    $('#savedList').innerHTML=state.saved.length ? state.saved.map(id=>{ const place=byId.get(id); return `<li class="saved-item"><span>${esc(place?.name_zh_hant || id)}</span><span class="saved-city">[${esc(place?.city || '')}]</span><span class="saved-actions"><button type="button" class="button quiet" data-saved-add="${esc(id)}">＋ 加入行程</button><button type="button" class="button quiet" data-unsave="${esc(id)}">移除</button></span></li>`; }).join('') : '<li class="fine">還沒有收藏；先從上方探索城市，把想去的存起來。</li>';
    $('#tripSummary').textContent = `${hasDates() ? tr.start+' ～ '+tr.end : '未設定旅程日期'} · ${tr.people}`;
    const fhBtn = $('#openFlightHotelBtn');
    if (fhBtn) {
      const hasFlight = Boolean(tr.flightOut || tr.landing || tr.flightBack || tr.departure);
      const hasHotel = Boolean(tr.hotelName || tr.hotelAddress || tr.hotelArea || Object.keys(tr.hotels || {}).length);
      fhBtn.textContent = (hasFlight || hasHotel) ? '✈️ 編輯航班與住宿' : '✈️ 補填航班與住宿';
    }
    const pill = $('#tripSettingsPill');
    if (pill) {
      const planLabel = isCityUnpicked()
        ? '尚未選目的地'
        : T.cityPlan(tr).map(row => `${row.city} ${row.days} 天`).join(' → ');
      pill.textContent = `${hasDates() ? `${tr.start} ～ ${tr.end}` : '未定日期'} · ${planLabel}`;
    }
    $('#days').innerHTML = state.days.map((items,i) => {
      const day = i < (tripCount() || 0) ? T.dateAt(tr.start,i) : '';
      const placesCount = items.filter(item => !T.isMeal(item)).length;
      const dayLabelCity = isCityUnpicked() ? '尚未選目的地' : T.dayCity(tr,i);
      const delBtn = state.days.length > 1
        ? `<button type="button" class="day-del" data-delete-day="${i}" aria-label="刪除第 ${i+1} 天" title="刪除第 ${i+1} 天">✕</button>`
        : '';
      return `<span class="day-chip"><button type="button" data-day="${i}" data-city="${esc(dayLabelCity)}" aria-pressed="${state.day===i}">第 ${i+1} 天 · ${esc(dayLabelCity)}${day ? ' · '+day : ''}（${placesCount}）</button>${delBtn}</span>`;
    }).join('');
    const delCurBtn = $('#deleteCurrentDay');
    if (delCurBtn) delCurBtn.hidden = state.days.length <= 1;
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
    const provider = mapProvider(city), mLabel = mapLabel(city);
    const transfer = $('#cityTransfer');
    transfer.hidden = !(state.day>0 && city!==T.dayCity(tr,state.day-1));
    const route = transfer.hidden ? '' : T.transferLink(tr,state.day,provider);
    const from = T.dayCity(tr,state.day-1), to=city;
    transfer.innerHTML = transfer.hidden ? '' : `<p><strong>城市移動日：${from} → ${to}</strong></p>${tr.transferArrival ? `<p>預計抵達${to}：${esc(tr.transferArrival)}</p>` : '<p class="feedback">交通待確認：未設定預計抵達時間。</p>'}${route ? external(route,`在 ${mLabel} 查詢${from}住宿 → ${to}住宿`,'text-link') : '<p class="fine">填寫兩城市的住宿名稱或地址，即可查詢路線。</p>'}`;
    renderTotals(items, flights);
    const dayRouteBox = $('#dayRouteAction');
    if (dayRouteBox) {
      const action = T.buildDayRouteAction(items, byId, city, provider);
      dayRouteBox.hidden = !action;
      if (!action) {
        dayRouteBox.innerHTML = '';
      } else if (action.type === 'link') {
        dayRouteBox.innerHTML = external(action.url, action.label, 'button quiet');
      } else {
        dayRouteBox.innerHTML = `<button type="button" class="button quiet" data-copy-text="${esc(action.text)}" data-copy-label="已複製本日 ${action.count} 站韓文，可貼到 Naver Map！">${esc(action.label)}</button>`;
      }
    }
    const max = wantDays();
    const options = dayOptions(state.day,max);
    const localOptions = dayOptions(state.day,max,city);
    const canMoveLocally = Array.from({length:max},(_,i)=>i).some(i=>i!==state.day && T.dayCity(tr,i)===city);
    const slot = index => `<div data-schedule-slot="${index}"></div>`;
    const firstStopIndex = items.findIndex(item => !T.isMeal(item));
    const hasArrivalFlight = flights.some(f => f.type === 'arrival' && f.clearance);
    const dayStartVal = firstStopIndex >= 0 ? (items[firstStopIndex].fixedTime || '09:00') : '09:00';
    const dayStartBar = firstStopIndex >= 0 && !hasArrivalFlight
      ? `<div class="day-start-bar"><label>🕘 今日出發時間 <input type="time" data-day-start-time="${firstStopIndex}" value="${esc(dayStartVal)}"></label><span class="fine">（只設開頭一次，其餘站點自動順推）</span></div>`
      : '';
    $('#stops').innerHTML = dayStartBar + items.map((item,i) => {
      const meal = T.isMeal(item);
      const custom = T.isCustom(item);
      const p = !meal && !custom ? byId.get(item.id) : null;
      const rawName = stopTitle(item);
      const name = esc(rawName);
      const nextItem = !meal ? items.slice(i+1).find(stop => !T.isMeal(stop)) : null;
      const currentQuery = !meal ? T.stopQuery(item, byId, city) : '';
      const nextQuery = nextItem ? T.stopQuery(nextItem, byId, city) : '';
      const leg = nextItem && currentQuery && nextQuery
        ? (provider === 'naver'
          ? `<div class="leg" data-leg="${i}">下一個地點：${esc(stopTitle(nextItem))} · ${external(T.search(nextQuery,'naver'),'在 Naver Map 開啟下一站','text-link')} <button type="button" class="button quiet copy-naver-btn" data-copy-query="${esc(T.naverQuery(nextQuery))}">📋 複製韓文</button></div>`
          : `<div class="leg" data-leg="${i}">下一個地點：${esc(stopTitle(nextItem))} · ${external(T.directions(currentQuery,nextQuery),'查乘車','text-link')} ${external(T.directions(currentQuery,nextQuery,'walking'),'查步行','text-link')}${cityInfo(city).default_transport?.includes('driving') ? ' '+external(T.directions(currentQuery,nextQuery,'driving'),'🚗 查開車','text-link') : ''}</div>`)
        : '';
      const context = meal && T.mealContext(items,i,byId,city,cityInfo(city).nearby_food_suffix,provider);
      const customDetails = `${item.area ? `<p class="fine">${esc(item.area)}</p>` : ''}${item.note ? `<p class="fine">${esc(item.note)}</p>` : ''}`;
      const microLine = p?.micro?.station_exit
        ? `<p class="stop-micro-line">🚇 ${esc(p.micro.station_exit)}</p>`
        : (p?.micro?.closed_best_time ? `<p class="stop-micro-line">🕒 ${esc(p.micro.closed_best_time)}</p>` : '');
      const details = meal
        ? (context
          ? `<div class="meal-context"><p><strong>${esc(context.area)}</strong></p><p class="fine">${esc(context.hint)}</p>${external(context.url,`在 ${mLabel} 找附近吃的`,'text-link nearby-food')}</div>`
          : '<p class="fine meal-context">前面還沒有地點。把用餐時段移到某個地點後，就能看附近的用餐提示。</p>')
        : (custom ? customDetails : `<p class="fine">${esc(p.area)}</p>${microLine}`);
      const stopAttr = meal ? `data-meal="${item.meal}"` : `data-stop="${esc(item.id)}"`;
      const mapHref = !meal ? T.stopLink(item, byId, city, provider) : '';
      const dragHandle = items.length > 1 ? `<button type="button" class="stop-drag-handle" data-drag-handle="${i}" aria-label="拖曳調整「${name}」順序" title="按住拖曳調整順序">⋮⋮</button>` : '';
      const thumb = p?.image?.url ? `<img class="stop-thumb" src="${esc(p.image.url)}" width="84" height="56" loading="lazy" decoding="async" alt="${name}">` : '';
      const timeSummary = `${meal ? '用餐' : '停留'} ${item.mins} 分${!meal && item.fixedTime ? ` · ⏰ ${esc(item.fixedTime)}` : ''}`;
      const timeEditor = `<details class="stop-time-edit"><summary>⏱ ${timeSummary} ▾</summary><div class="stop-time-fields"><label class="stop-minutes">${meal?'用餐':'停留'} <input data-min="${i}" aria-label="${name}分鐘" type="number" min="5" max="1440" step="1" value="${item.mins}"> 分鐘</label>${!meal ? `<label class="stop-fixed">預約／固定時間（選填）<input data-fixed-time="${i}" type="time" value="${esc(item.fixedTime || '')}"></label>` : ''}</div></details>`;
      return `${slot(i)}<article class="stop${meal?' meal-stop':''}${custom?' custom-stop':''}" data-stop-index="${i}" ${stopAttr}><div class="stop-head">${dragHandle}${thumb}<div class="stop-main"><h4>${i+1}. ${name}${custom ? '<span class="custom-badge">自訂</span>' : ''}${item.fixedTime ? `<span class="fixed-time-badge">⏰ ${esc(item.fixedTime)}</span>` : ''}</h4>${details}${timeEditor}</div></div>
        <div class="stop-actions"><button type="button" class="button quiet" data-up="${i}" aria-label="將${name}往上移" ${i===0?'disabled':''}>↑</button>
        <button type="button" class="button quiet" data-down="${i}" aria-label="將${name}往下移" ${i===items.length-1?'disabled':''}>↓</button>
        <select data-move-day="${i}" aria-label="將${name}移至其他天" ${(meal || custom ? max===1 : !canMoveLocally)?'disabled':''}>${meal || custom ? options : localOptions}</select>
        <button type="button" class="button quiet" data-remove="${i}" aria-label="移除${name}">移除</button>
        ${mapHref ? external(mapHref,provider==='naver'?'在 Naver Map 查看':'查看地點','text-link') : ''}${!meal && provider==='naver' && currentQuery ? `<button type="button" class="button quiet copy-naver-btn" data-copy-query="${esc(T.naverQuery(currentQuery))}">📋 複製韓文</button>` : ''}</div></article>${leg}`;
    }).join('') + slot(items.length) + (items.length ? '' : '<p class="empty">這天還沒有安排。到 <a href="#explore">探索目的地</a> 加入地點，或先加入用餐／自訂地點。</p>');
    renderSchedule(items,flights);
    updateSharePreview();
    updateRestoreButton();
  }
  function validTarget(target) {
    return Number.isInteger(target) && target >= 0 && target < wantDays();
  }
  function syncTwoCityFields() {
    const plan = readForm().cityPlan;
    const count = T.dateCount($('#startDate')?.value, $('#endDate')?.value);
    const summary = $('#allocationSummary');
    if (!summary) return;
    const allocated = plan.reduce((n,row)=>n+row.days,0);
    summary.textContent = `${count > 0 ? `共 ${count} 天；` : ''}${plan.map(row=>`${row.city} ${row.days} 天`).join(' → ') || '請加入至少一個城市'}${count > 0 && allocated !== count ? `（目前配置 ${allocated} 天，請調整為 ${count} 天）` : ''}`;
  }
  function syncSplitFields() { renderTripEditors(); syncTwoCityFields(); }

  function bind() {
    let pending = null;
    const dismiss = () => {pending=null; $('#splitConfirmation').hidden=true;};
    const readTotal = () => T.dateCount($('#startDate').value,$('#endDate').value);
    const updateTotal = () => syncTwoCityFields();
    const save = (trip, next, count) => {
      dismiss();
      state.trip=trip;
      state.days=next;
      state.day=Math.min(state.day,next.length-1);
      const ok=commit();
      feedback(ok ? `旅程已儲存${count ? `，共 ${count} 天` : ''}。` : '瀏覽器未能儲存；目前的變更只保留到重新整理或關閉頁面為止。');
      if (!seasonalTabManual && trip.start) activeSeasonalTab = defaultSeasonalTabForMonth(Number(trip.start.slice(5, 7)) || (new Date().getMonth() + 1));
      renderPlan(); updateTripPreview(); renderSeasonalRadar();
    };
    for (const btn of document.querySelectorAll('[data-quick-days]')) {
      btn.addEventListener('click', () => {
        const targetDays = Number(btn.dataset.quickDays);
        if (!Number.isInteger(targetDays) || targetDays < 1 || targetDays > T.MAX_DAYS) return;
        const city = browseCity || currentCity() || cities[0]?.name_zh_hant || '東京';
        if (state.days.slice(targetDays).some(d => d.length)) {
          return toast(`第 ${targetDays + 1} 天以後已有地點，請先清空或用下方「套用旅程設定」確認調整。`);
        }
        const nextDays = Array.from({length: targetDays}, (_, i) => state.days[i] || []);
        state.days = nextDays;
        state.day = Math.min(state.day, targetDays - 1);
        state.trip.start = ''; state.trip.end = '';
        state.trip.cityPlan = [{city, days: targetDays}];
        if (!heroChosenCity) {
          heroChosenCity = city; browseCity = city; shownCity = city;
          renderBoardingPass(heroChosenCity, true);
          renderHeroPostcards(heroChosenCity);
        }
        syncFormFromState();
        commit(`已快速建立 ${city} ${targetDays} 天行程！`);
        renderPlan(); renderSeasonalRadar(); filterChanged();
      });
    }
    const renderHotelAc = row => {
      const city = row?.dataset.hotelRow;
      const input = row?.querySelector('[data-hotel-name]');
      const box = row?.querySelector('[data-hotel-ac]');
      if (!city || !input || !box) return;
      const q = input.value.trim();
      const pop = popularHotelsByCity[city] || [];
      if (!q || !pop.length) { box.hidden = true; box.innerHTML = ''; return; }
      const hits = T.searchPopularHotels(q, pop, 6);
      if (!hits.length || (hits.length === 1 && hits[0].zh === q)) { box.hidden = true; box.innerHTML = ''; return; }
      box.innerHTML = hits.map(h => {
        const sub = [h.en, h.local].filter(Boolean).join(' · ');
        return `<button type="button" class="hotel-ac-item" role="option" data-pick-hotel="${esc(h.zh)}" data-pick-area="${esc(h.area)}"><span><strong>${esc(h.zh)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span><em>${esc(h.area)}</em></button>`;
      }).join('');
      box.hidden = false;
    };
    $('#hotelRows')?.addEventListener('click', event => {
      const btn = event.target.closest('[data-pick-hotel]');
      if (!btn) return;
      const row = btn.closest('[data-hotel-row]');
      const nameInput = row?.querySelector('[data-hotel-name]');
      const areaSel = row?.querySelector('[data-hotel-area]');
      const box = row?.querySelector('[data-hotel-ac]');
      if (nameInput) nameInput.value = btn.dataset.pickHotel || '';
      if (areaSel && btn.dataset.pickArea) areaSel.value = btn.dataset.pickArea;
      if (box) { box.hidden = true; box.innerHTML = ''; }
      dismiss(); updateTotal(); updateTripPreview();
    });
    document.addEventListener('click', event => {
      if (!event.target.closest('.hotel-ac-wrap')) {
        for (const box of document.querySelectorAll('[data-hotel-ac]')) box.hidden = true;
      }
    });
    const onTripInput = event => {
      const target = event.target;
      if (target && (target.matches?.('[data-hotel-name]') || target.matches?.('[data-hotel-address]'))) {
        const row = target.closest('[data-hotel-row]');
        const city = row?.dataset.hotelRow;
        const areaSel = row?.querySelector('[data-hotel-area]');
        if (target.matches?.('[data-hotel-name]')) renderHotelAc(row);
        if (city && areaSel) {
          const nameVal = row.querySelector('[data-hotel-name]')?.value.trim() || '';
          const addrVal = row.querySelector('[data-hotel-address]')?.value.trim() || '';
          const extracted = T.extractMapPlaceQuery(addrVal) || T.extractMapPlaceQuery(nameVal);
          const pop = popularHotelsByCity[city] || [];
          const exactPop = pop.find(h => (h.zh || h.name) === nameVal);
          const guessed = exactPop?.area || T.guessHotelArea(`${nameVal} ${extracted || addrVal}`, cityInfo(city).hotel_areas || [], pop);
          if (guessed && (exactPop || !areaSel.value)) areaSel.value = guessed;
        }
      }
      dismiss();
      updateTotal(); updateTripPreview();
    };
    form.addEventListener('input',onTripInput);
    form.addEventListener('change',onTripInput);
    window.addEventListener('resize', () => {
      const more = $('#moreFilters');
      if (more && matchMedia('(min-width: 34rem)').matches) more.open = true;
      const fold = $('#routesFold');
      if (fold && !routesFoldUserToggled) fold.open = matchMedia('(min-width: 48rem)').matches;
    });
    $('#routesFold')?.addEventListener('toggle', () => { routesFoldUserToggled = true; });
    $('#heroCta')?.addEventListener('click', event => {
      const fold = $('#routesFold');
      if (fold) {
        routesFoldUserToggled = true;
        fold.open = true;
      }
      const target = $('#routesSection');
      if (target && !target.hidden) {
        event.preventDefault();
        target.scrollIntoView({behavior:'smooth', block:'start'});
      }
    });
    $('#addCityRow').addEventListener('click', () => {
      const plan = readForm().cityPlan;
      const next = cities.find(city=>!plan.some(row=>row.city===city.name_zh_hant)) || cities[0];
      if (!next || plan.length >= T.MAX_DAYS) return;
      state.trip.cityPlan = [...plan,{city:next.name_zh_hant,days:1}];
      renderTripEditors(); syncTwoCityFields();
    });
    $('#cityPlanRows').addEventListener('click', event => {
      const index = Number(event.target.closest('[data-remove-city-row]')?.dataset.removeCityRow);
      if (!Number.isInteger(index)) return;
      const plan = readForm().cityPlan; if (plan.length <= 1) return;
      state.trip.cityPlan = plan.filter((_,i)=>i!==index);
      renderTripEditors(); syncTwoCityFields();
    });
    updateTotal();
    $('#cancelSplit').addEventListener('click',()=>{dismiss();syncSplitFields();feedback('已取消城市天數調整，原行程保留。');});
    $('#confirmSplit').addEventListener('click',()=>{
      if(!pending) return;
      const {trip,count,original}=pending;
      if (JSON.stringify(state.days)!==original) {dismiss();return feedback('行程已有變更，請重新儲存並確認影響。');}
      const resized=T.resizeDays(state.days,count);
      if(!resized){dismiss();return feedback('無法調整行程天數，請重新確認設定。');}
      const next=resized.days;
      const displaced=[...resized.displaced,...next.flatMap((items,i)=>items.filter(item=>!T.isMeal(item)&&!T.isCustom(item)&&!T.canPlaceOnDay(byId.get(item.id),trip,i)))].filter(item=>!T.isMeal(item)&&!T.isCustom(item)).map(item=>item.id);
      state.saved=[...new Set([...state.saved,...displaced])];
      save(trip,next.map((items,i)=>items.filter(item=>T.isMeal(item)||T.isCustom(item)||T.canPlaceOnDay(byId.get(item.id),trip,i))),count);
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const trip = readForm();
      const count = T.dateCount(trip.start, trip.end);
      if ((trip.start || trip.end) && count === null) return feedback('請完整填寫出發日期與回程日期。');
      if (count !== null && count < 1) return feedback('回程日期不可早於出發日期。');
      if (count > T.MAX_DAYS) return feedback(`最多支援 ${T.MAX_DAYS} 天，請調整日期。`);
      const requested = count === null ? trip.cityPlan.reduce((n,row)=>n+row.days,0) : count;
      if (!Number.isInteger(requested) || requested < 1 || requested > T.MAX_DAYS) return feedback(`城市天數合計必須是 1 到 ${T.MAX_DAYS} 天。`);
      const resized = T.resizeDays(state.days,requested);
      if (!resized) return feedback('無法調整行程天數，請重新確認設定。');
      const next = resized.days;
      dismiss();
      if (!trip.cityPlan.length || trip.cityPlan.reduce((n,row)=>n+row.days,0)!==next.length) return feedback(`城市天數合計必須是 ${next.length} 天。`);
      const impacted=T.changedOccupiedDays(next,state.trip,trip);
      if(impacted.length || resized.displaced.length){
        pending={trip,count:next.length,original:JSON.stringify(state.days)};
        const details=impacted.map(i=>`第 ${i+1} 天（${T.dayCity(state.trip,i)} → ${T.dayCity(trip,i)}）`).join('、');
        const displaced=[...resized.displaced,...next.flatMap((items,i)=>items.filter(item=>!T.isMeal(item)&&!T.isCustom(item)&&!T.canPlaceOnDay(byId.get(item.id),trip,i)))];
        const names=displaced.filter(item=>!T.isMeal(item)&&!T.isCustom(item)).map(item=>byId.get(item.id)?.name_zh_hant).filter(Boolean);
        const truncation=resized.displaced.length ? `將縮減為 ${next.length} 天。` : '';
        $('#splitConfirmationText').textContent=`${truncation}${details ? `將調整 ${details}。` : ''}${names.length ? `受影響地點：${names.join('、')}，確認後會移入我的收藏。` : ''}${resized.displaced.some(item=>T.isMeal(item)||T.isCustom(item)) ? '被截除天數中的用餐與自訂項目不會保留。' : ''}`;
        $('#splitConfirmation').hidden=false;
        return;
      }
      save(trip,next,count ?? requested);
    });
    $('#clearDatesFlights').addEventListener('click', () => {
      for (const id of ['startDate','endDate','landing','departure','flightOut','flightBack','arrivalAirport','departureAirport']) $('#'+id).value='';
      for (const key of ['start','end','landing','departure','flightOut','flightBack','arrivalAirport','departureAirport']) state.trip[key]='';
      dismiss();
      commit('已清除日期與航班資訊。');
      feedback('已清除日期與航班資訊；城市天數與行程內容會保留。');
      syncFormFromState(); updateTripPreview(); renderPlan();
    });
    $('#filters').innerHTML = [`<button type="button" data-tag="${EDITORIAL_TAG}" aria-pressed="true">✨ 編輯精選</button>`, `<button type="button" data-tag="${BLOGGER_TAG}" aria-pressed="false">🔥 台灣部落客推薦</button>`, ...TAGS.map(tag => `<button type="button" data-tag="${esc(tag)}" aria-pressed="false">${esc(tag)}</button>`)].join('');
    $('#filters').addEventListener('click', event => {
      const tag = event.target.closest('[data-tag]')?.dataset.tag;
      if (![EDITORIAL_TAG, BLOGGER_TAG, ...TAGS].includes(tag)) return;
      mainTag = tag;
      if (!TAGS.includes(mainTag) || mainTag === secondaryTag) secondaryTag = '';
      rankingSort = mainTag === BLOGGER_TAG ? 'popularity' : 'editorial';
      filterChanged();
    });
    $('#secondaryTag').insertAdjacentHTML('beforeend', TAGS.map(tag => `<option value="${esc(tag)}">${esc(tag)}</option>`).join(''));
    $('#secondaryTag').addEventListener('change', event => {
      const value = event.target.value;
      secondaryTag = mainTag && value !== mainTag && TAGS.includes(value) ? value : '';
      filterChanged();
    });
    $('#searchInput').addEventListener('input', async event => {
      searchQuery = event.target.value.trim();
      // Cross-city search is opt-in by typing: then catalogs are fetched once
      // and retained, while first paint only fetched the active city.
      if (searchQuery) await Promise.all(cities.filter(city=>!loadedCities.has(city.id)).map(city=>loadCity(city.id)));
      filterChanged();
    });
    $('#areaFilter').addEventListener('change', event => {
      areaFilter = event.target.value;
      filterChanged();
    });
    $('#accessFilters').addEventListener('click', event => {
      const value = event.target.closest('[data-access]')?.dataset.access;
      if (value === undefined) return;
      accessFilter = value; filterChanged();
    });
    $('#practicalFilters')?.addEventListener('click', event => {
      const value = event.target.closest('[data-practical]')?.dataset.practical;
      if (!value) return;
      practicalFilter = practicalFilter === value ? '' : value;
      filterChanged();
    });
    document.addEventListener('click', async event => {
      const copyBtn = event.target.closest('[data-copy-text]');
      if (!copyBtn) return;
      const text = copyBtn.dataset.copyText || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        toast(copyBtn.dataset.copyLabel || `已複製：${text}`);
      } catch {
        toast(`請手動複製：${text}`);
      }
    });
    $('#resetFilters').addEventListener('click', () => { mainTag = EDITORIAL_TAG; secondaryTag = ''; searchQuery = ''; areaFilter = ''; accessFilter = ''; practicalFilter = ''; rankingSort = 'editorial'; filterChanged(); $('#filters button').focus(); });
    document.querySelector('[data-ranking-sort]')?.addEventListener('click', event => {
      const mode = event.target.closest('[data-ranking-sort]')?.dataset.rankingSort;
      if (mode !== 'popularity') return;
      rankingSort = rankingSort === 'popularity' ? 'editorial' : 'popularity';
      event.currentTarget.setAttribute('aria-pressed', String(rankingSort === 'popularity'));
      event.currentTarget.textContent = rankingSort === 'popularity' ? '改回編輯排序 ↕' : '按部落客熱度排序 ↕';
      visibleLimit = (TAGS.includes(mainTag) || searchQuery || areaFilter) ? BATCH : featured().length;
      renderCards();
    });
    $('#showMore').addEventListener('click', () => { visibleLimit += BATCH; renderCards(true); });
    $('.jump-plan').addEventListener('click', () => $('#planner').focus({preventScroll:true}));
    const showPrompt = box => {
      box.tabIndex = -1;
      box.hidden = false;
      box.scrollIntoView({behavior:'smooth',block:'center'});
      box.focus({preventScroll:true});
    };
    const savePlaces = (ids, message) => {
      const before = state.saved.length;
      state.saved = [...new Set([...state.saved,...ids.filter(id => byId.get(id)?.public_pick)])];
      commit(message || `已加入收藏 ${state.saved.length - before} 個地點。`);
      renderPlan();
      return state.saved.length - before;
    };
    const addPlace = (p,target,force=false) => {
      if (!p?.public_pick || !T.canPlaceOnDay(p,state.trip,target)) return;
      if (state.days[target].some(item=>item.id===p.id)) return toast(`這個地點已在第 ${target+1} 天。`);
      const flights=T.flightForDay(state.trip,target);
      if (!force && T.dayWarnings(flights,0).includes('early-departure')) {
        $('#addConflict').innerHTML=`<p><strong>回程航班衝突</strong>：第 ${target+1} 天有 12:00 前航班，${esc(p.name_zh_hant)}約需 ${p.stay_minutes} 分鐘。</p><div class="plan-actions"><button class="button quiet" data-conflict-save="${p.id}">先收藏</button><button class="button quiet" data-conflict-other="${p.id}">改排其他天</button><button class="button primary" data-conflict-add="${p.id}" data-conflict-day="${target}">仍加入這一天</button></div>`;
        showPrompt($('#addConflict')); return;
      }
      state.days[target].push({id:p.id,mins:p.stay_minutes});
      markTripEdited();
      if (!firstManualPickTracked) { trackEvent('trip_start_pick'); firstManualPickTracked = true; }
      commit(`已加入第 ${target+1} 天。`); renderPlan();
    };
    const showCityMismatch = p => {
      const target=state.day, targets=state.days.map((_,i)=>i).filter(i=>T.canPlaceOnDay(p,state.trip,i));
      const quickAdd = !targets.length && !hasDates() && wantDays() < T.MAX_DAYS
        ? `<button class="button primary" data-city-new-day="${p.id}">＋ 新增 1 天${esc(p.city)}並加入</button>` : '';
      $('#cityMismatch').innerHTML=`<p>${esc(p.name_zh_hant)}在${esc(p.city)}；目前排程目標是第 ${target+1} 天・${currentCity()}，不會誤加到錯誤城市。</p><div class="plan-actions">${targets.length ? targets.map(i=>`<button class="button primary" data-city-add="${p.id}" data-city-day="${i}">加入第 ${i+1} 天</button>`).join(' ') : `${quickAdd}<button class="button quiet" data-open-settings>去旅程設定調整天數</button>`}<button class="button quiet" data-city-save="${p.id}">先收藏</button></div>`;
      showPrompt($('#cityMismatch'));
    };
    const requestPlaceAdd = p => T.canPlaceOnDay(p,state.trip,state.day) ? addPlace(p,state.day) : showCityMismatch(p);
    const addRoute = (route,target,force=false) => {
      if (!route || route.city !== T.dayCity(state.trip,target)) return;
      const routeStops = route.stop_ids.map(id=>byId.get(id)).filter(p=>p?.public_pick).map(p=>({id:p.id,mins:p.stay_minutes,name:p.name_zh_hant}));
      const presentIds = new Set(state.days[target].map(item=>item.id));
      const matched = routeStops.filter(stop=>presentIds.has(stop.id));
      const pending = routeStops.filter(stop=>!presentIds.has(stop.id));
      if (!pending.length) return toast('這條路線的地點已都在這一天。');
      if (!force && matched.length) {
        const allNames = routeStops.map(stop=>stop.name).join(' → ');
        $('#addConflict').innerHTML=`<p>當天已有「${esc(matched.map(stop=>stop.name).join('、'))}」，要按精選路線順路重排（${esc(allNames)}），還是保留原本順序、只把剩餘地點加在後面？</p><div class="plan-actions"><button class="button primary" data-route-merge="reorder" data-route-id="${esc(route.id)}" data-route-day="${target}">✨ 按精選路線順路重排</button><button class="button quiet" data-route-merge="append" data-route-id="${esc(route.id)}" data-route-day="${target}">保留原順序，只補剩餘地點</button></div>`;
        showPrompt($('#addConflict')); return;
      }
      if (!force && T.dayWarnings(T.flightForDay(state.trip,target),0).includes('early-departure')) {
        $('#addConflict').innerHTML=`<p><strong>回程航班衝突</strong>：第 ${target+1} 天有 12:00 前航班；這條路線有 ${pending.length} 個待加入地點。</p><div class="plan-actions"><button class="button quiet" data-conflict-route-save="${esc(route.id)}">先收藏整條路線</button><button class="button quiet" data-conflict-route-other="${esc(route.id)}">改排其他天</button><button class="button primary" data-conflict-route-add="${esc(route.id)}" data-conflict-day="${target}">仍整條加入</button></div>`;
        showPrompt($('#addConflict')); return;
      }
      state.days[target].push(...pending.map(p=>({id:p.id,mins:p.mins})));
      markTripEdited(); trackEvent('trip_start_template');
      commit(`已將「${route.title}」的 ${pending.length} 個地點加入第 ${target+1} 天。`); renderPlan();
    };
    const showRouteMismatch = route => {
      const targets=state.days.map((_,i)=>i).filter(i=>T.dayCity(state.trip,i)===route.city);
      const quickAdd = !targets.length && !hasDates() && wantDays() < T.MAX_DAYS
        ? `<button class="button primary" data-city-route-new-day="${esc(route.id)}">＋ 新增 1 天${esc(route.city)}並加入整條路線</button>` : '';
      $('#cityMismatch').innerHTML=`<p>「${esc(route.title)}」在${esc(route.city)}；請選擇同城市的行程天數。</p><div class="plan-actions">${targets.map(i=>`<button class="button primary" data-city-route-add="${esc(route.id)}" data-city-day="${i}">加入第 ${i+1} 天</button>`).join(' ') || `${quickAdd}<button class="button quiet" data-open-settings>去旅程設定調整天數</button>`}<button class="button quiet" data-city-route-save="${esc(route.id)}">先收藏整條路線</button></div>`;
      showPrompt($('#cityMismatch'));
    };
    $('#cards').addEventListener('click', event => {
      const switchCity=event.target.closest('[data-switch-city]')?.dataset.switchCity;
      if(switchCity) return setBrowseCity(switchCity);
      const save=event.target.closest('[data-save]')?.dataset.save;
      if(save) { state.saved=state.saved.includes(save) ? state.saved.filter(id=>id!==save) : [...state.saved,save]; commit(state.saved.includes(save)?'已加入收藏。':'已移出收藏。'); renderPlan(); return; }
      const id=event.target.closest('[data-add]')?.dataset.add; if(!id) return;
      const p=byId.get(id);
      if (!p?.public_pick) return;
      requestPlaceAdd(p);
    });
    $('#stops').addEventListener('click', e => {
      const copyQ = e.target.closest('[data-copy-query]')?.dataset.copyQuery;
      if (copyQ) {
        copyText(copyQ, `已複製「${copyQ}」，可直接貼到 Naver Map！`);
      }
    });
    $('#seasonalTabs')?.addEventListener('click', e => {
      const id = e.target.closest('[data-seasonal-tab]')?.dataset.seasonalTab;
      if (!id) return;
      activeSeasonalTab = id;
      seasonalTabManual = true;
      renderSeasonalRadar();
    });
    $('#seasonalPanel')?.addEventListener('click', async e => {
      const saveId = e.target.closest('[data-save]')?.dataset.save;
      if (saveId) {
        state.saved = state.saved.includes(saveId) ? state.saved.filter(id => id !== saveId) : [...state.saved, saveId];
        commit(state.saved.includes(saveId) ? '已加入收藏。' : '已移出收藏。');
        renderPlan();
        return;
      }
      const addId = e.target.closest('[data-radar-add]')?.dataset.radarAdd;
      if (addId) {
        const p = byId.get(addId);
        if (p?.public_pick) requestPlaceAdd(p);
        return;
      }
      const cid = e.target.closest('[data-radar-city]')?.dataset.radarCity;
      if (!cid) return;
      const target = cityById.get(cid);
      if (!target) return;
      await setBrowseCity(target.name_zh_hant, {selectHero: true});
      $('#explore')?.scrollIntoView({behavior:'smooth', block:'start'});
    });
    $('#citySwitcher').addEventListener('click',e=>{
      const city = e.target.closest('[data-browse-city]')?.dataset.browseCity;
      if (city) setBrowseCity(city, {selectHero: true});
    });
    $('#heroStamps')?.addEventListener('click', async e => {
      const toggle = e.target.closest('#toggleMoreCities');
      if (toggle) {
        const box = $('#heroMoreCities');
        if (box) {
          const nextOpen = box.hidden;
          box.hidden = !nextOpen;
          toggle.setAttribute('aria-expanded', String(nextOpen));
          toggle.textContent = nextOpen ? '− 收起更多城市' : `＋ 更多城市（${toggle.dataset.count || 6}）`;
        }
        return;
      }
      const city = e.target.closest('[data-hero-city]')?.dataset.heroCity;
      if (!city) return;
      await setBrowseCity(city, {selectHero: true});
    });
    $('#heroPostcards')?.addEventListener('click', e => {
      const save = e.target.closest('[data-save]')?.dataset.save;
      if (save) {
        state.saved = state.saved.includes(save) ? state.saved.filter(id => id !== save) : [...state.saved, save];
        commit(state.saved.includes(save) ? '已加入收藏。' : '已移出收藏。');
        renderPlan();
        return;
      }
      if (e.target.closest('[data-more-city]')) {
        $('#explore')?.scrollIntoView({behavior:'smooth', block:'start'});
      }
    });
    $('#starterTemplates')?.addEventListener('click', e => {
      const aiCity = e.target.closest('[data-open-ai-card]')?.dataset.openAiCard;
      if (aiCity) return openAiAssistModal(aiCity);
      const id = e.target.closest('[data-starter-template]')?.dataset.starterTemplate;
      if (id) return applyStarterTemplate(id);
      const city = e.target.closest('[data-starter-city]')?.dataset.starterCity;
      if (city) applyCityStarterTemplate(city);
    });
    $('#browseCityNote')?.addEventListener('click', e => {
      const dayIdx = Number(e.target.closest('[data-jump-day]')?.dataset.jumpDay);
      if (Number.isInteger(dayIdx)) selectDay(dayIdx);
    });
    const deleteDayAt = dayIndex => {
      if (state.days.length <= 1) return toast('至少需保留 1 天行程。');
      const items = state.days[dayIndex] || [];
      const stopCount = items.filter(item => !T.isMeal(item)).length;
      const cityLabel = T.dayCity(state.trip, dayIndex);
      if (stopCount > 0 && !confirm(`確定刪除第 ${dayIndex + 1} 天・${cityLabel}（內含 ${stopCount} 個地點）？刪除後景點會保留在「我的收藏」中。`)) return;
      const prev = snapshotState();
      const res = T.removeDay(state, dayIndex);
      if (!res) return;
      state = res.state;
      if (res.displacedIds.length) state.saved = [...new Set([...state.saved, ...res.displacedIds])];
      syncFormFromState();
      markTripEdited();
      commit();
      toast(res.displacedIds.length ? `已刪除第 ${dayIndex + 1} 天（原景點已進收藏）。` : `已刪除第 ${dayIndex + 1} 天。`, () => restoreUndoSnapshot(prev, '已復原刪除的天數。'));
      renderPlan();
      updateTripPreview();
    };
    $('#savedList').addEventListener('click',e=>{ const id=e.target.closest('[data-unsave]')?.dataset.unsave || e.target.closest('[data-saved-add]')?.dataset.savedAdd; if(!id)return; if(e.target.closest('[data-unsave]')){state.saved=state.saved.filter(x=>x!==id);commit('已移出收藏。');renderPlan();} else requestPlaceAdd(byId.get(id)); });
    $('#routeCards').addEventListener('click', e => { const id=e.target.closest('[data-route-save]')?.dataset.routeSave || e.target.closest('[data-route-add]')?.dataset.routeAdd; const route=routes.find(item=>item.id===id); if(!route)return; if(e.target.closest('[data-route-save]')) savePlaces(route.stop_ids); else if(route.city===currentCity()) addRoute(route,state.day); else showRouteMismatch(route); });
    $('#cityMismatch').addEventListener('click',e=>{ const routeId=e.target.closest('[data-city-route-add]')?.dataset.cityRouteAdd || e.target.closest('[data-city-route-new-day]')?.dataset.cityRouteNewDay || e.target.closest('[data-city-route-save]')?.dataset.cityRouteSave; if(routeId){const route=routes.find(item=>item.id===routeId); if(!route)return; if(e.target.closest('[data-city-route-save]')) {$('#cityMismatch').hidden=true; return savePlaces(route.stop_ids);} let day=Number(e.target.closest('[data-city-route-add]')?.dataset.cityDay); if(e.target.closest('[data-city-route-new-day]')) day=addCityDay(route.city); if(day>=0){$('#cityMismatch').hidden=true; state.day=day; browseCity=currentCity(); addRoute(route,day);} return;} const newDayId=e.target.closest('[data-city-new-day]')?.dataset.cityNewDay; if(newDayId){const p=byId.get(newDayId); const idx=addCityDay(p?.city || browseCity); if(idx>=0){$('#cityMismatch').hidden=true; state.day=idx; browseCity=currentCity(); addPlace(p,idx,true);} return;} const id=e.target.closest('[data-city-add]')?.dataset.cityAdd, day=Number(e.target.closest('[data-city-add]')?.dataset.cityDay); if(id) {$('#cityMismatch').hidden=true;addPlace(byId.get(id),day,true);} if(e.target.closest('[data-city-save]')) {const saved=e.target.closest('[data-city-save]').dataset.citySave; $('#cityMismatch').hidden=true; savePlaces([saved],'已加入收藏。');} if(e.target.closest('[data-open-settings]')) { $('#cityMismatch').hidden=true; $('#tripSettings').open=true; $('#tripSettings').scrollIntoView({behavior:'smooth',block:'start'}); }});
    $('#addConflict').addEventListener('click', e => {
      const merge = e.target.closest('[data-route-merge]');
      if (!merge) return;
      const route = routes.find(item => item.id === merge.dataset.routeId);
      const day = Number(merge.dataset.routeDay);
      if (route && Number.isInteger(day)) {
        const stops = route.stop_ids.map(id => byId.get(id)).filter(p => p?.public_pick).map(p => ({id:p.id, mins:p.stay_minutes}));
        state.days[day] = T.mergeRouteStops(state.days[day], stops, merge.dataset.routeMerge);
        markTripEdited(); trackEvent('trip_start_template');
        commit(`已依「${route.title}」${merge.dataset.routeMerge === 'reorder' ? '順路重排' : '補上剩餘地點'}。`);
        renderPlan();
      }
      $('#addConflict').hidden = true;
    });
    $('#addConflict').addEventListener('click',e=>{const routeId=e.target.closest('[data-conflict-route-save]')?.dataset.conflictRouteSave || e.target.closest('[data-conflict-route-other]')?.dataset.conflictRouteOther || e.target.closest('[data-conflict-route-add]')?.dataset.conflictRouteAdd; if(routeId){const route=routes.find(item=>item.id===routeId); if(!route)return; if(e.target.closest('[data-conflict-route-save]')) savePlaces(route.stop_ids); else if(e.target.closest('[data-conflict-route-other]')) {const day=state.days.findIndex((_,i)=>i!==state.day&&T.dayCity(state.trip,i)===route.city); if(day>=0)addRoute(route,day,true); else savePlaces(route.stop_ids,'尚未有其他同城市天數，已收藏整條路線。');} else addRoute(route,Number(e.target.closest('[data-conflict-route-add]').dataset.conflictDay),true); $('#addConflict').hidden=true; return;} const id=e.target.closest('[data-conflict-save]')?.dataset.conflictSave || e.target.closest('[data-conflict-other]')?.dataset.conflictOther || e.target.closest('[data-conflict-add]')?.dataset.conflictAdd; if(!id)return; if(e.target.closest('[data-conflict-save]')){savePlaces([id],'已加入收藏。');} else if(e.target.closest('[data-conflict-other]')) {const day=state.days.findIndex((_,i)=>i!==state.day&&T.canPlaceOnDay(byId.get(id),state.trip,i)); if(day>=0)addPlace(byId.get(id),day,true); else savePlaces([id],'尚未有其他同城市天數，已保留在收藏。');} else addPlace(byId.get(id),Number(e.target.closest('[data-conflict-add]').dataset.conflictDay),true); $('#addConflict').hidden=true; return;});
    $('#days').addEventListener('click', event => {
      const del = event.target.closest('[data-delete-day]');
      if (del) return deleteDayAt(Number(del.dataset.deleteDay));
      const button = event.target.closest('[data-day]');
      if (!button) return;
      selectDay(Number(button.dataset.day));
    });
    $('#deleteCurrentDay')?.addEventListener('click', () => deleteDayAt(state.day));
    const dockLinks = [...document.querySelectorAll('.plan-dock [data-dock-tab]')];
    const setDockActive = tab => dockLinks.forEach(a => a.classList.toggle('is-active', a.dataset.dockTab === tab));
    setDockActive('explore');
    dockLinks.forEach(link => link.addEventListener('click', () => {
      const tab = link.dataset.dockTab;
      setDockActive(tab);
      if (tab === 'seasonal' && $('#seasonalFold')) $('#seasonalFold').open = true;
      if (tab === 'toolbox' && $('#toolboxFold')) $('#toolboxFold').open = true;
    }));
    $('#planningDay').addEventListener('change', e => selectDay(Number(e.target.value)));
    $('#addPlanningDay').addEventListener('click', () => addPlanningDay(browseCity));
    $('#addDay').addEventListener('click', () => addPlanningDay(currentCity()));
    for (const button of document.querySelectorAll('[data-add-meal]')) button.addEventListener('click', () => addMeal(button.dataset.addMeal));
    $('#toast')?.addEventListener('click', event => {
      if (event.target.closest('#toastUndoBtn') && undoAction) {
        const fn = undoAction;
        undoAction = null;
        fn();
      }
    });
    $('#clearPlan').addEventListener('click', () => {
      if (!confirm('確定清空所有天數的地點與用餐？旅程日期、航班與住宿資料會保留。')) return;
      const prev = snapshotState();
      state.days = state.days.map(() => []);
      commit();
      toast('已清空地點與用餐，保留旅程日期。', () => restoreUndoSnapshot(prev, '已復原清空前的行程。'));
      renderPlan();
    });
    $('#customStopForm').addEventListener('submit', event => {
      event.preventDefault();
      const data = Object.fromEntries([...new FormData(event.target)].map(([k,v]) => [k, v.trim()]));
      if (!data.name) return toast('請填寫自訂地點名稱。');
      const mins = Math.max(5, Math.min(1440, Math.round(Number(data.mins) || 60)));
      const stop = {
        custom: true,
        id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`,
        name: data.name.slice(0, 80),
        area: (data.area || '').slice(0, 60),
        note: (data.note || '').slice(0, 200),
        map_query: (data.map_query || '').slice(0, 240),
        ...( /^([01]\d|2[0-3]):[0-5]\d$/.test(data.fixedTime || '') ? {fixedTime:data.fixedTime} : {}),
        mins
      };
      state.days[state.day].push(stop);
      markTripEdited();
      event.target.reset();
      $('#customMins').value = '60';
      commit(`已將「${stop.name}」加入第 ${state.day+1} 天。`);
      renderPlan();
    });
    $('#shareLink').addEventListener('click', () => {
      if (!T.hasUserData(state)) return toast('目前還沒有行程內容，先加入地點或設定日期再分享。');
      const baseUrl = location.href.split('#')[0].split('?')[0];
      const token = T.encodeShare(state,{includeFlights:$('#shareFlights').checked,includeHotels:$('#shareHotels').checked,includeNotes:$('#shareNotes').checked});
      if (token.length > T.MAX_SHARE_LEN) return toast('這份行程內容太長，超過分享連結上限，請改用「匯出 JSON 備份」傳給旅伴。');
      const shareUrl = `${baseUrl}#share=${token}`;
      trackEvent('share_link');
      copyText(shareUrl, '已複製分享連結！傳給手機或旅伴即可開啟。');
      showTipAfterShare();
    });
    $('#copyText').addEventListener('click', () => {
      if (!T.hasUserData(state)) return toast('目前還沒有行程內容可複製。');
      trackEvent('share_line');
      copyText(T.formatItineraryText(state, byId,{includeFlights:$('#shareFlights').checked,includeHotels:$('#shareHotels').checked,includeNotes:$('#shareNotes').checked}), '已複製文字行程，可以直接貼到 LINE！');
      showTipAfterShare();
    });
    $('#downloadCardPng')?.addEventListener('click', () => {
      if (!T.hasUserData(state)) return toast('目前還沒有行程內容可輸出圖片。');
      if (!window.ItineraryCard?.renderItineraryCanvas) return toast('行程圖卡模組尚未載入，請重新整理再試。');
      const { canvas, model } = window.ItineraryCard.renderItineraryCanvas(state, byId, {
        includeFlights: $('#shareFlights').checked,
        includeHotels: $('#shareHotels').checked,
        includeNotes: $('#shareNotes').checked
      });
      const filename = `easy-to-go-${model.region}-${state.trip.start || 'itinerary'}.png`;
      const triggerDownload = blob => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        toast('已存成行程圖卡 PNG，可直接傳進 LINE 群組或 IG 限動！');
        showTipAfterShare();
      };
      if (canvas.toBlob) {
        canvas.toBlob(blob => { if (blob) triggerDownload(blob); }, 'image/png');
      } else {
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = filename;
        link.click();
        toast('已存成行程圖卡 PNG！');
        showTipAfterShare();
      }
    });
    $('#exportJson').addEventListener('click', () => {
      const payload = JSON.stringify({v:1, exportedAt:new Date().toISOString(), ...state}, null, 2);
      const blob = new Blob([payload], {type:'application/json'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const region = T.tripRegionCode(state, byId);
      link.download = `easy-to-go-${region}-${state.trip.start || 'backup'}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('已下載完整 JSON 備份（內含航班、住宿與備註，請妥善保管）。');
    });
    $('#importJsonBtn').addEventListener('click', () => $('#importJsonFile').click());
    $('#importJsonFile').addEventListener('change', async event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) return toast('備份檔超過 1 MB 上限，已取消匯入。');
      try {
        const parsed = JSON.parse(await file.text());
        const refIds = [
          ...(Array.isArray(parsed?.saved) ? parsed.saved : []),
          ...(Array.isArray(parsed?.days) ? parsed.days.flat().map(item => item?.id).filter(Boolean) : [])
        ];
        const planCityIds = Array.isArray(parsed?.trip?.cityPlan)
          ? parsed.trip.cityPlan.map(row => cityByName.get(row?.city)?.id).filter(Boolean)
          : [];
        const refCityIds = new Set([
          ...planCityIds,
          ...refIds.map(id => cities.find(city => typeof id === 'string' && id.startsWith(`${city.id}-`))?.id).filter(Boolean)
        ]);
        if (refCityIds.size) await Promise.all([...refCityIds].map(loadCity));
        const result = T.validateBackupPayload(parsed, catalog);
        if (!result.ok) {
          return toast(result.error);
        }
        const candidate = result.state;
        const warnText = result.warnings.length ? `\n\n注意（部分內容已調整）：\n- ${result.warnings.join('\n- ')}` : '';
        if (T.hasUserData(state) || result.warnings.length) {
          const summary = T.summarizeState(candidate);
          const actionText = T.hasUserData(state) ? '將取代目前行程，並保留 1 步備份。' : '確定匯入這份備份嗎？';
          if (!confirm(`匯入行程共有 ${summary.dayCount} 天、${summary.stops} 個地點、收藏 ${candidate.saved.length} 個；${actionText}${warnText}`)) return;
        }
        if (!savePreviousState()) return;
        state = candidate;
        const firstCity = T.cityPlan(state.trip)[0]?.city;
        if (firstCity && cityByName.has(firstCity)) {
          heroChosenCity = firstCity;
          browseCity = firstCity;
          shownCity = firstCity;
          renderBoardingPass(firstCity, false);
          renderHeroPostcards(firstCity);
        }
        syncFormFromState();
        commit(result.warnings.length ? `已匯入備份（${result.warnings.join('；')}）` : '已成功匯入備份行程！');
        renderPlan();
        updateTripPreview();
      } catch {
        toast('無法讀取備份檔，請確認檔案格式為 JSON。');
      }
    });
    $('#printPlan').addEventListener('click', () => window.print());
    $('#acceptShare').addEventListener('click', () => {
      if (!pendingShare) return;
      if (!savePreviousState()) return;
      const source = pendingShareSource;
      state = pendingShare;
      pendingShare = null;
      pendingShareSource = 'share';
      $('#shareBanner').hidden = true;
      const firstCity = T.cityPlan(state.trip)[0]?.city;
      if (firstCity && cityByName.has(firstCity)) { browseCity = firstCity; heroChosenCity = firstCity; }
      syncFormFromState();
      if (source === 'ai') trackEvent('ai_plan_import');
      commit(source === 'ai' ? '已匯入 AI 規劃行程！' : '已匯入分享的行程！');
      renderBoardingPass(browseCity, false);
      renderHeroPostcards(browseCity);
      renderStarterTemplates();
      renderPlan();
      updateTripPreview();
      filterChanged();
    });
    for (const id of ['shareFlights','shareHotels','shareNotes']) $('#'+id).addEventListener('change', updateSharePreview);
    $('#openFlightHotelBtn')?.addEventListener('click', () => {
      const settings = $('#tripSettings');
      const flight = $('#flightFields');
      if (settings) settings.open = true;
      if (flight) flight.open = true;
      (flight || settings)?.scrollIntoView({behavior:'smooth', block:'start'});
      $('#arrivalAirport')?.focus({preventScroll:true});
    });
    $('#restorePrevPlan').addEventListener('click', () => {
      const previous = readPreviousState();
      if (!previous) return toast('沒有可還原的上一次行程。');
      if (T.hasUserData(state) && !confirm('還原上一次行程會取代目前行程；目前行程會成為可再還原的備份。是否繼續？')) return;
      if (!savePreviousState()) return;
      state = previous;
      syncFormFromState();
      commit('已還原上一次行程。');
      renderPlan();
      updateTripPreview();
    });
    $('#clearAllSiteData').addEventListener('click', () => {
      if (!confirm('確定要清除本站在這台瀏覽器的所有行程、收藏與備份嗎？此動作無法復原。')) return;
      try { localStorage.removeItem(KEY); localStorage.removeItem(`${KEY}-prev`); localStorage.removeItem('tabibiyori-v1'); localStorage.removeItem(TOOLBOX_KEY); localStorage.removeItem(PRETRIP_KEY); }
      catch { return toast('無法清除瀏覽器資料。'); }
      toolboxState = defaultToolboxState();
      pretripChecked = new Set();
      renderToolbox();
      updatePretripBadge();
      state = T.restoreState(null, catalog);
      syncFormFromState();
      renderPlan();
      updateTripPreview();
      toast('已清除本站全部資料。');
    });
    $('#dismissShare').addEventListener('click', () => {
      pendingShare = null;
      $('#shareBanner').hidden = true;
      toast('已保留你原本的行程。');
    });
    $('#stops').addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const items = state.days[state.day];
      const {up,down,remove,suggestMeal} = button.dataset;
      if (suggestMeal) return addMeal(suggestMeal,Number(button.closest('[data-schedule-slot]').dataset.scheduleSlot));
      if (remove !== undefined) {
        const prev = snapshotState();
        const [item] = items.splice(+remove,1);
        markTripEdited();
        commit();
        toast(T.isMeal(item) ? '已移除用餐時段。' : '已移除地點。', () => restoreUndoSnapshot(prev, '已復原剛移除的項目。'));
        renderPlan();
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
    $('#stops').addEventListener('pointerdown', event => {
      const handle = event.target.closest('[data-drag-handle]');
      if (!handle) return;
      const fromIdx = Number(handle.dataset.dragHandle);
      const items = state.days[state.day];
      if (!Number.isInteger(fromIdx) || items.length < 2) return;
      event.preventDefault();
      const sourceEl = handle.closest('.stop');
      sourceEl?.classList.add('is-dragging');
      let targetIdx = fromIdx;
      const stopEls = () => [...document.querySelectorAll('#stops .stop[data-stop-index]')];
      const clearTargets = () => stopEls().forEach(el => el.classList.remove('is-drop-target'));
      const onMove = moveEv => {
        const els = stopEls();
        let nextTarget = fromIdx;
        for (const el of els) {
          const rect = el.getBoundingClientRect();
          if (moveEv.clientY >= rect.top && moveEv.clientY <= rect.bottom) {
            nextTarget = Number(el.dataset.stopIndex);
            break;
          }
        }
        if (nextTarget !== targetIdx) {
          targetIdx = nextTarget;
          clearTargets();
          if (targetIdx !== fromIdx) {
            document.querySelector(`#stops .stop[data-stop-index="${targetIdx}"]`)?.classList.add('is-drop-target');
          }
        }
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        sourceEl?.classList.remove('is-dragging');
        clearTargets();
        if (targetIdx !== fromIdx && items[fromIdx] && items[targetIdx]) {
          const [moved] = items.splice(fromIdx, 1);
          items.splice(targetIdx, 0, moved);
          markTripEdited();
          commit('已更新當日景點順序。');
          renderPlan();
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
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
      } else if (field.dataset.dayStartTime !== undefined) {
        const item = items[+field.dataset.dayStartTime]; if (!item) return;
        const val = /^([01]\d|2[0-3]):[0-5]\d$/.test(field.value) ? field.value : '';
        item.fixedTime = val === '09:00' ? '' : val;
        commit(); renderPlan();
      } else if (field.dataset.fixedTime !== undefined) {
        const item=items[+field.dataset.fixedTime]; if(!item) return;
        item.fixedTime=/^([01]\d|2[0-3]):[0-5]\d$/.test(field.value) ? field.value : '';
        commit(); renderPlan();
      } else if (field.dataset.moveDay !== undefined) {
        const from = state.day, target = Number(field.value), index = Number(field.dataset.moveDay);
        if (target === from || !validTarget(target) || !items[index]) return;
        const moving = items[index];
        if (!T.isCustom(moving) && !T.isMeal(moving) && !T.canPlaceOnDay(byId.get(moving.id),state.trip,target)) { field.value=from; return; }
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
  function renderFooterLinks() {
    const box = $('#footerLinks');
    if (!box) return;
    const cfg = globalThis.SiteConfig || {};
    const repo = T.isHttpUrl(cfg.repoUrl) ? cfg.repoUrl.trim().replace(/\/+$/, '') : '';
    const tip = T.isHttpUrl(cfg.tipUrl) ? cfg.tipUrl.trim() : '';
    const items = [];
    if (repo) {
      items.push(external(repo, 'GitHub 專案', 'text-link'));
      items.push(external(`${repo}/issues/new/choose`, '合作聯絡・回報更新', 'text-link'));
      for (const slot of document.querySelectorAll('[data-submit-place]')) {
        slot.innerHTML = external(`${repo}/issues/new?template=suggest-place.yml`, '投稿你喜歡的目的地', 'text-link');
      }
      for (const slot of document.querySelectorAll('[data-submit-photo]')) {
        const label = homepageP0?.copy_updates?.photo_contribute_cta || '📸 投稿日韓美照';
        slot.innerHTML = ' · ' + external(`${repo}/issues/new?template=submit-photo.yml`, label, 'text-link');
      }
    } else {
      items.push('<span class="footer-pill">GitHub 專案・合作聯絡（上線後開啟）</span>');
    }
    const report = feedbackUrl();
    if (report) items.push(external(report, '💬 資料有誤／哪裡不好用？', 'text-link'));
    if (tip) {
      items.push(`<a class="text-link footer-tip" href="${esc(tip)}" target="_blank" rel="noopener">☕ 請我們喝杯咖啡</a>`);
    }
    box.innerHTML = items.join('');
  }
  function showTipAfterShare() {
    const el = $('#tipAfterShare');
    if (!el) return;
    const cfg = globalThis.SiteConfig || {};
    const tip = T.isHttpUrl(cfg.tipUrl) ? cfg.tipUrl.trim() : '';
    el.innerHTML = tip
      ? `排完這趟省了幾小時嗎？本站零廣告、零業配，歡迎 <a class="text-link" href="${esc(tip)}" target="_blank" rel="noopener">請我們喝杯咖啡維持運作 ☕</a>`
      : '排完這趟省了幾小時嗎？本站零廣告、零業配、免費開源；打賞入口即將開放，也歡迎直接分享給同行的旅伴。';
    el.hidden = false;
  }
  async function loadCity(cityId) {
    if (loadedCities.has(cityId)) return;
    const city = cityById.get(cityId);
    if (!city) return;
    const read = async file => { const response = await fetch(file); if (!response.ok) throw new Error(`Catalog ${file} HTTP ${response.status}`); return response.json(); };
    const rows = await read(city.places_file);
    places.push(...rows.filter(p=>!byId.has(p.id)));
    catalog.push(...rows.filter(p=>!byId.has(p.id)));
    if (city.archived_file) {
      try { const archived = await read(city.archived_file); catalog.push(...archived.filter(p=>!byId.has(p.id))); } catch { /* archives are optional */ }
    }
    byId = new Map(catalog.map(p=>[p.id,p]));
    loadedCities.add(cityId);
  }
  function defaultSeasonalTabForMonth(month) {
    if (month >= 1 && month <= 4) return 'sakura';
    if (month >= 5 && month <= 8) return 'fireworks';
    if (month >= 9 && month <= 11) return 'autumn';
    return 'concerts';
  }
  function isWindowActiveNow(text, month) {
    const nums = [...String(text || '').matchAll(/(\d{1,2})\s*月/g)].map(m => Number(m[1]));
    if (!nums.length) return false;
    const minM = Math.min(...nums), maxM = Math.max(...nums);
    if (maxM - minM > 6) return month >= maxM || month <= minM;
    return month >= Math.max(1, minM - 1) && month <= maxM;
  }
  function isMonthsActiveNow(months, month) {
    if (!Array.isArray(months) || !months.length) return false;
    const nextM = month === 12 ? 1 : month + 1;
    return months.includes(month) || months.includes(nextM);
  }
  function renderSeasonalRadar() {
    const tabsEl = $('#seasonalTabs'), panelEl = $('#seasonalPanel');
    if (!tabsEl || !panelEl || !seasonalData?.categories?.length) return;
    const cats = seasonalData.categories;
    const current = cats.find(c => c.id === activeSeasonalTab) || cats[0];
    const tripStart = state?.trip?.start || '';
    const hasTripMonth = /^\d{4}-\d{2}-\d{2}$/.test(tripStart);
    const nowMonth = hasTripMonth ? Number(tripStart.slice(5, 7)) : (new Date().getMonth() + 1);
    const selectedCityObj = browseCity ? cityByName.get(browseCity) : null;
    const selectedCid = selectedCityObj?.id || '';
    const catInSeason = cat => cat.id === 'concerts' || isMonthsActiveNow(cat.active_months || [], nowMonth);

    tabsEl.innerHTML = cats.map(cat => {
      const activeSeason = catInSeason(cat);
      const tabStatus = cat.id === 'concerts' ? '' : (activeSeason ? '' : ' <span class="tab-off-badge">非本季</span>');
      return `<button type="button" class="button quiet seasonal-tab${activeSeason ? '' : ' is-off-season'}" data-seasonal-tab="${esc(cat.id)}" aria-pressed="${cat.id === current.id}">${esc(cat.icon)} ${esc(cat.title.replace(/（.*?）/g,''))}${tabStatus}</button>`;
    }).join('');

    const monthBanner = hasTripMonth
      ? `<p class="seasonal-month-note">📅 已依你設定的出發月份（${nowMonth} 月）自動判斷當季與非本季</p>`
      : '';
    const currentInSeason = catInSeason(current);
    const offSeasonBanner = !currentInSeason
      ? `<p class="seasonal-off-banner">⏸️ <strong>非本季 · 提前規劃參考</strong>（${esc(current.off_season_note || '目前非主要季節，資料保留供提前訂機票規劃參考')}）</p>`
      : '';

    const liveCat = seasonalLive?.categories?.[current.id];
    const allLiveConcerts = Array.isArray(seasonalLive?.categories?.concerts?.items) ? seasonalLive.categories.concerts.items : [];
    const today = new Date().toISOString().slice(0, 10);
    const isUpcomingConcert = item => String(item.end_date || item.start_date || '') >= today;
    const upcomingConcerts = allLiveConcerts.filter(isUpcomingConcert);
    const endedConcerts = allLiveConcerts.filter(item => !isUpcomingConcert(item));
    const renderConcertRows = list => `<ul class="concert-live-list">${list.map(item => {
      const cName = cityById.get(item.city_id)?.name_zh_hant || '';
      const label = isUpcomingConcert(item) ? '即將舉辦' : '已結束';
      return `<li class="concert-live-item"><span class="concert-date">${esc(item.date_display || item.start_date || '')}</span><div class="concert-main"><strong>${esc(item.title)}</strong><span class="fine">${cName ? `${esc(cName)} · ` : ''}${esc(item.venue || '')}（${esc(item.source || '')}）· ${label}</span></div>${item.url ? external(item.url, '官網／售票 ↗', 'button quiet seasonal-btn') : ''}</li>`;
    }).join('')}</ul>`;

    const renderWindowCards = list => `<div class="seasonal-grid">${list.map(w => {
      const hasCity = cityById.has(w.city_id);
      const winActive = isWindowActiveNow(w.peak_window, nowMonth);
      const activeBadge = winActive ? '<span class="seasonal-now-pill">本季／即將登場</span>' : '<span class="seasonal-off-pill">非本季 · 提前規劃參考</span>';
      return `<article class="panel seasonal-card${winActive ? '' : ' is-off-card'}"><div class="seasonal-card-head"><h4>${esc(w.city)}</h4><span class="seasonal-window">${esc(w.peak_window)}</span>${activeBadge}</div><p>${esc(w.highlights)}</p><div class="seasonal-card-actions">${w.official_region_url ? external(w.official_region_url, '查官方實況 ↗', 'button quiet seasonal-btn') : ''}${hasCity ? `<button type="button" class="button primary seasonal-btn" data-radar-city="${esc(w.city_id)}">去排${esc(cityById.get(w.city_id).name_zh_hant)}行程 →</button>` : ''}</div></article>`;
    }).join('')}</div>`;

    const renderFireworksCards = list => `<div class="seasonal-grid">${list.map(ev => {
      const hasCity = cityById.has(ev.city_id);
      const evActive = isMonthsActiveNow(ev.months || [], nowMonth);
      const activeBadge = evActive ? '<span class="seasonal-now-pill">本季／即將登場</span>' : '<span class="seasonal-off-pill">非本季 · 提前規劃參考</span>';
      const mapUrl = ev.map_query ? T.search(ev.map_query, cityById.get(ev.city_id)?.map_provider || 'google') : '';
      return `<article class="panel seasonal-card${evActive ? '' : ' is-off-card'}"><div class="seasonal-card-head"><h4>${esc(ev.name)}</h4><span class="seasonal-window">${esc(ev.typical_month)}</span>${activeBadge}</div><p class="fine">${esc(ev.region)} · ${esc(ev.scale)}</p><p><strong>搶席／卡位：</strong>${esc(ev.booking_tip)}</p><p><strong>散場避塞：</strong>${esc(ev.transit_tip)}</p><div class="seasonal-card-actions">${mapUrl ? external(mapUrl, '看會場地圖 ↗', 'button quiet seasonal-btn') : ''}${hasCity ? `<button type="button" class="button primary seasonal-btn" data-radar-city="${esc(ev.city_id)}">去排${esc(cityById.get(ev.city_id).name_zh_hant)}行程 →</button>` : ''}</div></article>`;
    }).join('')}</div>`;

    const renderVenueCards = list => `<div class="seasonal-grid">${list.map(v => {
      const hasCity = cityById.has(v.city_id);
      const vProvider = cityById.get(v.city_id)?.map_provider || 'google';
      const mapUrl = v.map_query ? T.search(v.map_query, vProvider) : '';
      const hasExtra = (v.retreat_routes && v.retreat_routes.length) || v.late_night_food || v.locker_tip;
      const extraHtml = hasExtra ? `<div class="venue-retreat-box">
        ${(v.retreat_routes && v.retreat_routes.length) ? `<div><strong>🏃 追星散場撤退路線：</strong><ul>${v.retreat_routes.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
        ${v.late_night_food ? `<div><strong>🍜 深夜宵夜（22:30 後）：</strong>${esc(v.late_night_food)}</div>` : ''}
        ${v.locker_tip ? `<div><strong>🧳 大型寄物櫃攻略：</strong>${esc(v.locker_tip)}</div>` : ''}
      </div>` : '';
      return `<article class="panel seasonal-card"><div class="seasonal-card-head"><h4>${esc(v.name)}</h4><span class="seasonal-window">${esc(v.capacity)}</span></div><p class="fine"><strong>最近車站：</strong>${esc(v.nearest_station)}</p><p><strong>散場避塞：</strong>${esc(v.exit_tip)}</p><p class="fine"><strong>推薦住宿：</strong>${esc(v.stay_area)}</p>${extraHtml}<div class="seasonal-card-actions">${mapUrl ? external(mapUrl, vProvider==='naver'?'在 Naver Map 看場館 ↗':'看場館地圖 ↗', 'button quiet seasonal-btn') : ''}${hasCity ? `<button type="button" class="button primary seasonal-btn" data-radar-city="${esc(v.city_id)}">去排${esc(cityById.get(v.city_id).name_zh_hant)}行程 →</button>` : ''}</div></article>`;
    }).join('')}</div>`;

    const officialLinksHtml = (current.official_links || []).length
      ? `<div class="seasonal-link-row">${current.official_links.map(l => `<a class="seasonal-official-card" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(l.name)} ↗</strong><span>${esc(l.note || '')}</span></a>`).join('')}</div>`
      : '';
    const tipsListHtml = (current.tips || []).length
      ? `<ul class="seasonal-live-list" style="margin-top:.65rem">${current.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`
      : '';

    // Case A: No city selected yet -> super compact collapsed view
    if (!selectedCityObj) {
      let allDrawerBody = '';
      if (current.id === 'concerts') {
        allDrawerBody = `${upcomingConcerts.length ? renderConcertRows(upcomingConcerts.slice(0, 12)) : '<p class="fine">近期尚無已確認場次。</p>'}${endedConcerts.length ? `<details class="seasonal-sub-drawer"><summary>▸ 查看已結束場次（${endedConcerts.length} 檔）</summary>${renderConcertRows(endedConcerts)}</details>` : ''}<div style="margin-top:.75rem">${renderVenueCards(current.venues || [])}</div>`;
      } else if (Array.isArray(current.city_windows)) {
        allDrawerBody = renderWindowCards(current.city_windows);
      } else if (Array.isArray(current.events)) {
        allDrawerBody = renderFireworksCards(current.events);
      }
      panelEl.innerHTML = `${monthBanner}${offSeasonBanner}
        <p class="fine seasonal-link-hint">💡 在上方先選目的地，這裡只會展開<strong>該城具體去哪看紅葉／櫻花／煙火與誰開演唱會</strong>，其他城市自動折疊起來。</p>
        <details class="seasonal-drawer"><summary><span>▸ 展開瀏覽全部日韓城市情報與官方入口</span><span class="fine">全部 ${cities.length} 城</span></summary>${officialLinksHtml}<div style="margin-top:.7rem">${allDrawerBody}</div>${tipsListHtml}</details>`;
      return;
    }

    // Case B: Destination selected -> ONLY expand selected city, fold everything else!
    const cname = selectedCityObj.name_zh_hant;
    const cProvider = selectedCityObj.map_provider || 'google';
    const cMapLabel = selectedCityObj.map_provider_label || 'Google Maps';
    let spotlightHtml = '';
    let venueDrawerHtml = '';
    let otherCitiesDrawerHtml = '';

    if (current.id === 'autumn' || current.id === 'sakura') {
      const matchedWin = (current.city_windows || []).find(w => w.city_id === selectedCid);
      const otherWins = (current.city_windows || []).filter(w => w.city_id !== selectedCid);
      if (!matchedWin) {
        spotlightHtml = `<div class="panel seasonal-for-city is-off-card"><div class="seasonal-card-head"><span class="seasonal-selected-pill">🎯 ${esc(cname)}</span><span class="seasonal-off-pill">無此季節活動</span></div><p class="fine" style="margin:.4rem 0 0">${cname === '沖繩' && current.id === 'autumn' ? '沖繩屬亞熱帶氣候，沒有日本本島紅葉季；想賞楓可點下方展開其他城市。' : `目前未收錄${esc(cname)}此項季節情報，可點下方展開其他城市。`}</p></div>`;
      } else {
        const winActive = isWindowActiveNow(matchedWin.peak_window, nowMonth);
        const statusPill = winActive
          ? '<span class="seasonal-now-pill">本季／即將登場</span>'
          : `<span class="seasonal-off-pill">非本季 · 提前規劃參考（例年 ${esc(matchedWin.peak_window)}）</span>`;
        const spots = matchedWin.spots || [];
        const spotCards = spots.map(sp => {
          const p = sp.place_id ? byId.get(sp.place_id) : null;
          const saved = p && state?.saved?.includes(p.id);
          const mapHref = T.search(p ? p.map_query : `${sp.name} ${cname}`, cProvider);
          return `<article class="radar-spot${winActive ? '' : ' is-muted'}">
            ${p?.image?.url ? `<img src="${esc(p.image.url)}" width="640" height="360" loading="lazy" decoding="async" alt="">` : ''}
            <div class="radar-spot-body">
              <strong>${esc(sp.name)}</strong>
              <span class="fine">${esc(sp.area || cname)}</span>
              ${sp.window ? `<span class="radar-spot-note">${esc(sp.window)}</span>` : ''}
              <div class="radar-spot-actions">
                ${p ? `<button type="button" class="button quiet radar-save${saved ? ' is-saved' : ''}" data-save="${esc(p.id)}" aria-pressed="${Boolean(saved)}">${saved ? '♥' : '♡'}</button><button type="button" class="button primary seasonal-btn" data-radar-add="${esc(p.id)}">＋ 加入行程</button>` : external(mapHref, `在 ${cMapLabel} 查看 ↗`, 'button quiet seasonal-btn')}
              </div>
            </div>
          </article>`;
        }).join('');
        spotlightHtml = `<div class="panel seasonal-for-city${winActive ? '' : ' is-off-card'}"><div class="seasonal-card-head"><span class="seasonal-selected-pill">🎯 ${esc(cname)}去哪看${current.id === 'autumn' ? '紅葉' : '櫻花'}</span>${statusPill}</div><p class="fine"><strong>例年最佳期：${esc(matchedWin.peak_window)}</strong> — ${esc(matchedWin.highlights)}</p>${spotCards ? `<div class="radar-spot-grid">${spotCards}</div>` : ''}${matchedWin.official_region_url ? `<div class="seasonal-card-actions" style="margin-top:.65rem">${external(matchedWin.official_region_url, `查${cname}官方即時花況／轉色進度 ↗`, 'button quiet seasonal-btn')}</div>` : ''}</div>`;
      }
      if (otherWins.length) {
        otherCitiesDrawerHtml = `<details class="seasonal-drawer"><summary><span>▸ 查看其他日韓城市（${otherWins.slice(0, 4).map(w => esc(w.city)).join('・')}等 ${otherWins.length} 城）</span><span class="fine">預設折疊</span></summary>${renderWindowCards(otherWins)}</details>`;
      }
    } else if (current.id === 'fireworks') {
      const matchedEvs = (current.events || []).filter(ev => ev.city_id === selectedCid || (ev.linked_cities || []).includes(selectedCid));
      const otherEvs = (current.events || []).filter(ev => !(ev.city_id === selectedCid || (ev.linked_cities || []).includes(selectedCid)));
      if (!matchedEvs.length) {
        spotlightHtml = `<div class="panel seasonal-for-city is-off-card"><div class="seasonal-card-head"><span class="seasonal-selected-pill">🎯 ${esc(cname)}</span><span class="seasonal-off-pill">暫無固定大型花火</span></div><p class="fine" style="margin:.4rem 0 0">目前未收錄${esc(cname)}固定大型煙火大會；可點下方展開其他城市場次或查 Walkerplus 官方行事曆。</p></div>`;
      } else {
        const sortedEvs = [...matchedEvs].sort((a, b) => Number(isMonthsActiveNow(b.months || [], nowMonth)) - Number(isMonthsActiveNow(a.months || [], nowMonth)));
        spotlightHtml = `<div class="panel seasonal-for-city"><div class="seasonal-card-head"><span class="seasonal-selected-pill">🎯 ${esc(cname)}與近郊煙火大會（${sortedEvs.length} 場）</span></div><div style="margin-top:.6rem">${renderFireworksCards(sortedEvs)}</div></div>`;
      }
      if (otherEvs.length) {
        otherCitiesDrawerHtml = `<details class="seasonal-drawer"><summary><span>▸ 查看其他城市煙火大會（共 ${otherEvs.length} 場）</span><span class="fine">預設折疊</span></summary>${renderFireworksCards(otherEvs)}</details>`;
      }
    } else if (current.id === 'concerts') {
      const cityConcerts = upcomingConcerts.filter(item => item.city_id === selectedCid);
      const cityEnded = endedConcerts.filter(item => item.city_id === selectedCid);
      const otherConcerts = upcomingConcerts.filter(item => item.city_id !== selectedCid);
      const otherEnded = endedConcerts.filter(item => item.city_id !== selectedCid);
      const cityVenues = (current.venues || []).filter(v => v.city_id === selectedCid);
      const otherVenues = (current.venues || []).filter(v => v.city_id !== selectedCid);
      if (cityConcerts.length) {
        const firstFive = cityConcerts.slice(0, 5);
        const rest = cityConcerts.slice(5);
        const moreDrawer = rest.length
          ? `<details class="seasonal-sub-drawer"><summary>▸ 展開其餘 ${rest.length} 檔${esc(cname)}演唱會</summary>${renderConcertRows(rest)}</details>`
          : '';
        spotlightHtml = `<div class="panel seasonal-for-city"><div class="seasonal-card-head"><span class="seasonal-selected-pill">🎤 ${esc(cname)}即將舉辦演唱會（${cityConcerts.length} 檔）</span>${liveCat?.synced_at ? `<span class="fine">場館日曆同步：${esc(liveCat.synced_at)}</span>` : ''}</div>${renderConcertRows(firstFive)}${moreDrawer}${cityEnded.length ? `<details class="seasonal-sub-drawer"><summary>▸ 查看已結束場次（${cityEnded.length} 檔）</summary>${renderConcertRows(cityEnded)}</details>` : ''}</div>`;
      } else {
        spotlightHtml = `<div class="panel seasonal-for-city is-off-card"><div class="seasonal-card-head"><span class="seasonal-selected-pill">🎤 ${esc(cname)}</span><span class="seasonal-off-pill">${cityVenues.length ? '近期日曆未列新檔期' : '無巨蛋級主力巡演場館'}</span></div><p class="fine" style="margin:.4rem 0 0">${cityVenues.length ? `${esc(cname)}（${cityVenues.map(v => esc(v.name)).join('、')}）本月暫無新增公開檔期，可展開下方看其他城市或直接查官方票務。` : `${esc(cname)}非日韓巨蛋巡演主力站（通常集中於東京、大阪、名古屋、福岡、北海道、首爾），可點下方展開其他城市演出。`}</p></div>`;
      }
      if (cityVenues.length) {
        venueDrawerHtml = `<details class="seasonal-drawer"><summary><span>▸ 查看${esc(cname)}場館散場避塞攻略（${cityVenues.length} 座巨蛋／Arena）</span><span class="fine">交通＆住宿</span></summary>${renderVenueCards(cityVenues)}</details>`;
      }
      if (otherConcerts.length || otherEnded.length || otherVenues.length) {
        otherCitiesDrawerHtml = `<details class="seasonal-drawer"><summary><span>▸ 查看其他日韓城市演唱會與場館（${otherConcerts.length} 檔即將舉辦・${otherVenues.length} 座場館）</span><span class="fine">預設折疊</span></summary>${otherConcerts.length ? renderConcertRows(otherConcerts.slice(0, 15)) : ''}${otherEnded.length ? `<details class="seasonal-sub-drawer"><summary>▸ 查看已結束場次（${otherEnded.length} 檔）</summary>${renderConcertRows(otherEnded)}</details>` : ''}<div style="margin-top:.75rem">${renderVenueCards(otherVenues)}</div></details>`;
      }
    }

    const resourcesDrawerHtml = (officialLinksHtml || tipsListHtml)
      ? `<details class="seasonal-drawer"><summary><span>▸ 官方即時預報／售票入口與行前實戰提醒</span><span class="fine">官網直連</span></summary>${officialLinksHtml}${tipsListHtml}</details>`
      : '';

    panelEl.innerHTML = `${monthBanner}${offSeasonBanner}${spotlightHtml}${venueDrawerHtml}${otherCitiesDrawerHtml}${resourcesDrawerHtml}`;
  }
  function defaultToolboxState() {
    return {
      taxCountry: 'JP',
      taxAmount: 11000,
      taxCategory: 'general',
      taxFeePct: 0,
      rates: { JPY: Number(exchangeRates.JPY_TWD || 0.212), KRW: Number(exchangeRates.KRW_TWD || 0.0232) },
      members: ['我', '旅伴 A'],
      expenses: [],
      busanPlan: '24h',
      busanSelected: ['busan-21', 'busan-20', 'busan-02', 'busan-12'],
      mustBuyChecked: [],
    };
  }
  function loadToolboxState() {
    const base = defaultToolboxState();
    try {
      const raw = JSON.parse(localStorage.getItem(TOOLBOX_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        return {
          ...base,
          ...raw,
          rates: { ...base.rates, ...(raw.rates || {}) },
          members: Array.isArray(raw.members) && raw.members.length ? raw.members.slice(0, 12) : base.members,
          expenses: Array.isArray(raw.expenses) ? raw.expenses.slice(0, 200) : [],
          busanSelected: Array.isArray(raw.busanSelected) ? raw.busanSelected : base.busanSelected,
          mustBuyChecked: Array.isArray(raw.mustBuyChecked) ? raw.mustBuyChecked : [],
        };
      }
    } catch {}
    return base;
  }
  function saveToolboxState() {
    try { localStorage.setItem(TOOLBOX_KEY, JSON.stringify(toolboxState)); } catch {}
  }
  async function renderToolbox() {
    const panel = $('#toolboxPanel'), tabs = $('#toolboxTabs');
    const TT = window.TravelTools;
    if (!panel || !tabs || !TT) return;
    if (!toolboxState) toolboxState = loadToolboxState();
    for (const btn of tabs.querySelectorAll('[data-tool-tab]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.toolTab === activeToolTab));
    }

    if (activeToolTab === 'tax') {
      const isKr = toolboxState.taxCountry === 'KR';
      const res = TT.calculateTaxFree({
        country: toolboxState.taxCountry,
        amount: toolboxState.taxAmount,
        category: toolboxState.taxCategory,
        feePct: toolboxState.taxFeePct,
      });
      const rate = isKr ? toolboxState.rates.KRW : toolboxState.rates.JPY;
      const refundTwd = Math.round(res.netRefund * rate);
      const finalTwd = Math.round(res.finalCost * rate);
      const sym = isKr ? '₩' : '¥';
      panel.innerHTML = `
        <div class="filters" role="group" aria-label="退稅國家">
          <button type="button" class="button quiet" data-tax-country="JP" aria-pressed="${!isKr}">🇯🇵 日本（2026/11 機場新制）</button>
          <button type="button" class="button quiet" data-tax-country="KR" aria-pressed="${isKr}">🇰🇷 韓國（現場即退／機場）</button>
        </div>
        <div class="tool-grid" style="margin-top:.75rem">
          <label>單店含稅消費金額（${isKr ? '韓元 KRW' : '日圓 JPY'}）
            <input type="number" id="taxAmountInput" min="0" step="${isKr ? '1000' : '500'}" value="${esc(toolboxState.taxAmount)}">
          </label>
          ${!isKr ? `<label>商品稅率類別
            <select id="taxCatSelect">
              <option value="general"${toolboxState.taxCategory === 'general' ? ' selected' : ''}>一般商品／藥妝／服飾（10%）</option>
              <option value="food"${toolboxState.taxCategory === 'food' ? ' selected' : ''}>外帶食品・伴手禮（8%）</option>
            </select>
          </label>
          <label>百貨退稅手續費率（%，多數藥妝為 0%）
            <input type="number" id="taxFeeInput" min="0" max="5" step="0.1" value="${esc(toolboxState.taxFeePct)}">
          </label>` : ''}
        </div>
        <div class="tool-card-result ${res.eligible ? 'is-worth' : 'is-warn'}">
          <div class="seasonal-card-head">
            <strong>${esc(res.ruleBadge)}</strong>
            <span class="fine">門檻：${esc(res.minThresholdLabel)}</span>
          </div>
          <div class="tool-kpi-row">
            <div class="tool-kpi"><span>預估退稅金額</span><strong>${sym}${res.netRefund.toLocaleString('en-US')}（約 NT$${refundTwd.toLocaleString('en-US')}）</strong></div>
            <div class="tool-kpi"><span>退稅後實付</span><strong>${sym}${res.finalCost.toLocaleString('en-US')}（約 NT$${finalTwd.toLocaleString('en-US')}）</strong></div>
          </div>
          <ul class="tool-notices">${res.notices.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
          <p class="fine">參考匯率更新：${esc(exchangeRates.updated_at)}（1 JPY ≈ NT$${esc(toolboxState.rates.JPY)} · 1 KRW ≈ NT$${esc(toolboxState.rates.KRW)}）｜核驗日期：2026-12 · <a class="text-link" href="${isKr ? 'https://www.customs.go.kr/english/cm/cntnts/cntntsView.do?mi=8034&cntntsId=2725' : 'https://www.mlit.go.jp/kankocho/tax-free/' }" target="_blank" rel="noopener noreferrer">官方規則 ↗</a></p>
        </div>`;
      return;
    }

    if (activeToolTab === 'split') {
      const settled = TT.settleExpenses({
        members: toolboxState.members,
        expenses: toolboxState.expenses,
        rates: toolboxState.rates,
      });
      const defaultCur = cityInfo(browseCity).country_code === 'KR' ? 'KRW' : 'JPY';
      panel.innerHTML = `
        <p class="fine" style="margin-top:0">取代付費分帳 App：免登入就能混記日幣／韓元／台幣公費，自動算出最少轉帳次數，一鍵貼進 LINE 群組結清。</p>
        <div class="split-members-row">
          <span class="fine">同行旅伴：</span>
          ${toolboxState.members.map(m => `<span class="member-pill">${esc(m)}${toolboxState.members.length > 2 ? `<button type="button" data-del-member="${esc(m)}" aria-label="移除 ${esc(m)}">×</button>` : ''}</span>`).join('')}
          <input type="text" id="newMemberInput" placeholder="新增旅伴暱稱" maxlength="16" style="max-width:140px">
          <button type="button" class="button quiet" id="addMemberBtn">＋ 加人</button>
        </div>
        <div class="tool-grid">
          <label>參考匯率：1 日圓 = 台幣<input type="number" id="rateJpyInput" step="0.001" min="0.01" value="${esc(toolboxState.rates.JPY)}"></label>
          <label>參考匯率：1 韓元 = 台幣<input type="number" id="rateKrwInput" step="0.0005" min="0.001" value="${esc(toolboxState.rates.KRW)}"></label>
        </div>
        <p class="fine" style="margin:.35rem 0 0">預設參考匯率更新：${esc(exchangeRates.updated_at)}（可依實際刷卡匯率手動修改）。</p>
        <form id="splitExpenseForm" class="tool-grid" style="margin-top:.8rem">
          <label>消費項目（例：一蘭拉麵、包車）<input type="text" id="expTitle" maxlength="40" placeholder="例如：炭火烤肉" required></label>
          <label>先墊錢的人<select id="expPayer">${toolboxState.members.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}</select></label>
          <label>幣別<select id="expCurrency"><option value="JPY"${defaultCur === 'JPY' ? ' selected' : ''}>日圓 JPY (¥)</option><option value="KRW"${defaultCur === 'KRW' ? ' selected' : ''}>韓元 KRW (₩)</option><option value="TWD">台幣 TWD (NT$)</option></select></label>
          <label>金額<input type="number" id="expAmount" min="1" step="any" placeholder="例如 6000" required></label>
          <button type="submit" class="button primary">＋ 記一筆公費</button>
        </form>
        ${toolboxState.expenses.length ? `<ul class="split-expense-list">${toolboxState.expenses.map((e, idx) => `
          <li class="split-expense-item">
            <span><strong>${esc(e.title)}</strong> · ${esc(e.payer)} 先付 ${e.currency === 'JPY' ? '¥' : e.currency === 'KRW' ? '₩' : 'NT$'}${Number(e.amount).toLocaleString('en-US')}</span>
            <button type="button" class="button quiet" data-del-expense="${idx}" style="min-height:32px;padding:.2rem .55rem">刪除</button>
          </li>`).join('')}</ul>` : '<p class="fine" style="margin:.75rem 0 0">尚未記帳；新增第一筆公費後，這裡會即時顯示最少轉帳結算方式。</p>'}
        <div class="tool-card-result ${settled.transfers.length ? 'is-worth' : ''}">
          <div class="tool-kpi-row">
            <div class="tool-kpi"><span>公費總計</span><strong>約 NT$${settled.totalTwd.toLocaleString('en-US')}</strong></div>
            <div class="tool-kpi"><span>每人平均</span><strong>約 NT$${toolboxState.members.length ? Math.round(settled.totalTwd / toolboxState.members.length).toLocaleString('en-US') : 0}</strong></div>
          </div>
          ${settled.transfers.length
            ? `<ul class="tool-notices">${settled.transfers.map(t => `<li><strong>${esc(t.from)}</strong> 轉給 <strong>${esc(t.to)}</strong>：<strong>NT$${t.amountTwd.toLocaleString('en-US')}</strong></li>`).join('')}</ul>`
            : '<p class="fine" style="margin:0">目前帳目已平，無須轉帳。</p>'}
          <div class="plan-actions" style="margin-top:.55rem">
            <button type="button" class="button primary" id="copySplitLine"${toolboxState.expenses.length ? '' : ' disabled'}>📋 複製 LINE 結帳明細</button>
            <button type="button" class="button quiet" id="clearSplitBtn"${toolboxState.expenses.length ? '' : ' disabled'}>清空記帳</button>
          </div>
        </div>`;
      return;
    }

    if (activeToolTab === 'busanpass') {
      if (!loadedCities.has('busan') && cityById.has('busan')) {
        panel.innerHTML = '<p class="fine">正在載入釜山免費入場景點清單…</p>';
        await loadCity('busan');
      }
      const busanFree = places.filter(p => p.city_id === 'busan' && p.practical?.busan_pass === 'free' && (p.practical?.busan_pass_value_krw || 0) > 0);
      const selectedSet = new Set(toolboxState.busanSelected || []);
      const chosenSpots = busanFree.filter(p => selectedSet.has(p.id)).map(p => ({ id: p.id, name_zh_hant: p.name_zh_hant, valueKrw: p.practical.busan_pass_value_krw }));
      const evalRes = TT.evaluateBusanPass(chosenSpots, toolboxState.busanPlan);
      panel.innerHTML = `
        <p class="fine" style="margin-top:0">勾選你想去的 Visit Busan Pass 免費入場景點，立即試算 24H／48H／BIG 3／BIG 5 買哪張最划算！</p>
        <div class="filters" role="group" aria-label="釜山 Pass 方案">
          ${TT.BUSAN_PASS_PLANS.map(pl => `<button type="button" class="button quiet" data-busan-plan="${esc(pl.id)}" aria-pressed="${pl.id === toolboxState.busanPlan}">${esc(pl.label)}（₩${pl.priceKrw.toLocaleString('en-US')}）</button>`).join('')}
        </div>
        <div class="pass-spot-grid">
          ${busanFree.map(p => `<label class="pass-spot-item"><input type="checkbox" data-busan-spot="${esc(p.id)}"${selectedSet.has(p.id) ? ' checked' : ''}><div><strong>${esc(p.name_zh_hant)}</strong><span>單買原價 ₩${Number(p.practical.busan_pass_value_krw).toLocaleString('en-US')} · ${esc(p.area)}</span></div></label>`).join('')}
        </div>
        <div class="tool-card-result ${evalRes.worthIt ? 'is-worth' : 'is-warn'}">
          <div class="seasonal-card-head">
            <strong>${evalRes.worthIt ? '✅ 已達回本門檻，適合購入此方案' : '⚠️ 尚未回本，可多排 1–2 個免費地標或改單買'}</strong>
            <span class="fine">已採計 ${evalRes.countedSpots.length} 處</span>
          </div>
          <div class="tool-kpi-row">
            <div class="tool-kpi"><span>景點單買總原價</span><strong>₩${evalRes.totalValueKrw.toLocaleString('en-US')}</strong></div>
            <div class="tool-kpi"><span>${esc(evalRes.plan.label)}卡費</span><strong>₩${evalRes.plan.priceKrw.toLocaleString('en-US')}</strong></div>
            <div class="tool-kpi"><span>${evalRes.worthIt ? '現省金額' : '距離回本差額'}</span><strong>${evalRes.worthIt ? '+' : ''}₩${Math.abs(evalRes.savingsKrw).toLocaleString('en-US')}（約 NT$${Math.abs(evalRes.savingsTwd).toLocaleString('en-US')}）</strong></div>
          </div>
        </div>`;
      return;
    }

    if (activeToolTab === 'mustbuy') {
      const allItems = Array.isArray(mustBuyData?.items) ? mustBuyData.items : [];
      if (!allItems.length) {
        panel.innerHTML = '<p class="fine">正在載入日韓必買 60 樣清單…</p>';
        return;
      }
      const countryItems = allItems.filter(it => it.country === mustBuyCountry);
      const cats = [...new Set(countryItems.map(it => it.category))];
      if (mustBuyCat && !cats.includes(mustBuyCat)) mustBuyCat = '';
      const q = mustBuyQuery.trim().toLowerCase();
      const filtered = countryItems.filter(it => {
        if (mustBuyCat && it.category !== mustBuyCat) return false;
        if (q && !`${it.name_zh} ${it.local_name} ${it.where_to_buy} ${it.tip} ${it.category}`.toLowerCase().includes(q)) return false;
        return true;
      });
      const checkedSet = new Set(toolboxState.mustBuyChecked || []);
      const checkedItems = countryItems.filter(it => checkedSet.has(it.id));
      const checkedSum = checkedItems.reduce((sum, it) => sum + Number(it.ref_price || 0), 0);
      const isKr = mustBuyCountry === 'KR';
      const sym = isKr ? '₩' : '¥';
      const rate = isKr ? toolboxState.rates.KRW : toolboxState.rates.JPY;
      const taxRes = TT.calculateTaxFree({ country: mustBuyCountry, amount: checkedSum, category: 'general' });
      const askPhrase = mustBuyData?.ask_templates?.[mustBuyCountry] || (isKr ? '저기요, 이 상품 어디에 있어요?' : 'すみません、この商品はどこにありますか？');
      const jpCount = allItems.filter(it => it.country === 'JP').length;
      const krCount = allItems.filter(it => it.country === 'KR').length;
      const activeSearch = document.activeElement?.id === 'mustBuySearchInput';
      const selPos = activeSearch ? document.activeElement.selectionStart : null;
      panel.innerHTML = `
        <p class="fine" style="margin-top:0">逛藥妝、Olive Young 或韓國藥局瞬間失憶？先勾選想買的清單自動算退稅進度，找不到直接按「🗣️ 給店員看大字卡」！</p>
        <div class="filters" role="group" aria-label="必買清單國家">
          <button type="button" class="button quiet" data-mustbuy-country="JP" aria-pressed="${!isKr}">🇯🇵 日本必買（${jpCount}）</button>
          <button type="button" class="button quiet" data-mustbuy-country="KR" aria-pressed="${isKr}">🇰🇷 韓國必買（${krCount}）</button>
          ${checkedItems.length ? `<button type="button" class="button quiet" id="clearMustBuyBtn" style="margin-left:auto">清空${isKr ? '韓國' : '日本'}已勾（${checkedItems.length}）</button>` : ''}
        </div>
        <div class="filters" role="group" aria-label="商品分類" style="margin-top:.5rem">
          <button type="button" class="button quiet" data-mustbuy-cat="" aria-pressed="${!mustBuyCat}">全部分類（${countryItems.length}）</button>
          ${cats.map(cat => `<button type="button" class="button quiet" data-mustbuy-cat="${esc(cat)}" aria-pressed="${mustBuyCat === cat}">${esc(cat)}</button>`).join('')}
        </div>
        <div class="tool-grid" style="margin-top:.65rem">
          <label>搜尋商品關鍵字（例：合利他命、棉片、痘痘貼、伴手禮）
            <input type="search" id="mustBuySearchInput" placeholder="輸入中文、日文或韓文…" value="${esc(mustBuyQuery)}">
          </label>
        </div>
        <div class="tool-card-result ${checkedSum === 0 ? '' : (taxRes.eligible ? 'is-worth' : 'is-warn')}">
          <div class="seasonal-card-head">
            <strong>${checkedSum === 0 ? '🛍️ 勾選想買的商品，即時計算免稅湊單進度' : (taxRes.eligible ? `🎉 已達${isKr ? '韓國' : '日本'}退稅門檻！` : `🛒 距離${isKr ? '韓國 ₩15,000' : '日本未稅 ¥5,000'} 門檻還差約 ${sym}${taxRes.shortfall.toLocaleString('en-US')}`)}</strong>
            <span class="fine">已勾選 ${checkedItems.length} 樣</span>
          </div>
          <div class="tool-kpi-row">
            <div class="tool-kpi"><span>已勾預估總額</span><strong>${sym}${checkedSum.toLocaleString('en-US')}（約 NT$${Math.round(checkedSum * rate).toLocaleString('en-US')}）</strong></div>
            <div class="tool-kpi"><span>預估可退稅</span><strong>${sym}${taxRes.netRefund.toLocaleString('en-US')}（約 NT$${Math.round(taxRes.netRefund * rate).toLocaleString('en-US')}）</strong></div>
          </div>
          ${checkedSum > 0 ? `<p class="fine" style="margin:0">${esc(taxRes.notices[0])}</p>` : ''}
        </div>
        <div class="mustbuy-grid">
          ${filtered.length ? filtered.map(it => {
            const picked = checkedSet.has(it.id);
            return `<article class="mustbuy-card${picked ? ' is-picked' : ''}">
              <label class="mustbuy-top">
                <input type="checkbox" data-mustbuy-id="${esc(it.id)}"${picked ? ' checked' : ''}>
                <div>
                  <strong>${esc(it.name_zh)}</strong>
                  <div class="mustbuy-local">${esc(it.local_name)}</div>
                </div>
              </label>
              <p class="fine" style="margin:0">參考價 ${sym}${Number(it.ref_price || 0).toLocaleString('en-US')} · ${esc(it.where_to_buy)}</p>
              <p class="fine" style="margin:0">${esc(it.tip)}</p>
              <div class="mustbuy-foot">
                <span class="check-tag${isKr ? ' is-kr' : ' is-jp'}">${esc(it.category)}</span>
                <button type="button" class="button primary" style="min-height:34px;padding:.28rem .65rem;font-size:.82rem"
                  data-bigcard-eyebrow="SHOW TO STORE STAFF"
                  data-bigcard-title="給店員看大字卡"
                  data-bigcard-phrase="${esc(askPhrase)}"
                  data-bigcard-main="${esc(it.local_name)}"
                  data-bigcard-sub="${esc(it.name_zh)} · ${esc(it.where_to_buy)}">🗣️ 給店員看大字卡</button>
              </div>
            </article>`;
          }).join('') : '<p class="fine" style="grid-column:1 / -1">找不到符合關鍵字的商品，請換個詞或點「全部分類」。</p>'}
        </div>`;
      if (activeSearch) {
        const inp = $('#mustBuySearchInput');
        if (inp) { inp.focus({ preventScroll: true }); if (selPos !== null) inp.setSelectionRange(selPos, selPos); }
      }
    }
  }
  function bindToolbox() {
    const tabs = $('#toolboxTabs'), panel = $('#toolboxPanel');
    if (!tabs || !panel) return;
    tabs.addEventListener('click', event => {
      const t = event.target.closest('[data-tool-tab]')?.dataset.toolTab;
      if (!t) return;
      activeToolTab = t;
      renderToolbox();
    });
    panel.addEventListener('click', async event => {
      if (!toolboxState) toolboxState = loadToolboxState();
      const tc = event.target.closest('[data-tax-country]')?.dataset.taxCountry;
      if (tc) {
        toolboxState.taxCountry = tc;
        toolboxState.taxAmount = tc === 'KR' ? 50000 : 11000;
        saveToolboxState(); renderToolbox(); return;
      }
      const bp = event.target.closest('[data-busan-plan]')?.dataset.busanPlan;
      if (bp) { toolboxState.busanPlan = bp; saveToolboxState(); renderToolbox(); return; }
      const mbc = event.target.closest('[data-mustbuy-country]')?.dataset.mustbuyCountry;
      if (mbc) { mustBuyCountry = mbc; mustBuyCat = ''; mustBuyQuery = ''; renderToolbox(); return; }
      const mbCatEl = event.target.closest('[data-mustbuy-cat]');
      if (mbCatEl) { mustBuyCat = mbCatEl.dataset.mustbuyCat || ''; renderToolbox(); return; }
      if (event.target.closest('#clearMustBuyBtn')) {
        const dropIds = new Set((mustBuyData?.items || []).filter(it => it.country === mustBuyCountry).map(it => it.id));
        toolboxState.mustBuyChecked = (toolboxState.mustBuyChecked || []).filter(id => !dropIds.has(id));
        saveToolboxState(); renderToolbox(); toast('已清空該國必買勾選。'); return;
      }
      if (event.target.closest('#addMemberBtn')) {
        const inp = $('#newMemberInput');
        const name = (inp?.value || '').trim();
        if (name && !toolboxState.members.includes(name) && toolboxState.members.length < 12) {
          toolboxState.members.push(name);
          saveToolboxState(); renderToolbox();
        }
        return;
      }
      const delM = event.target.closest('[data-del-member]')?.dataset.delMember;
      if (delM && toolboxState.members.length > 2) {
        toolboxState.members = toolboxState.members.filter(m => m !== delM);
        saveToolboxState(); renderToolbox(); return;
      }
      const delE = event.target.closest('[data-del-expense]')?.dataset.delExpense;
      if (delE !== undefined) {
        toolboxState.expenses.splice(Number(delE), 1);
        saveToolboxState(); renderToolbox(); return;
      }
      if (event.target.closest('#clearSplitBtn')) {
        toolboxState.expenses = [];
        saveToolboxState(); renderToolbox(); toast('已清空公費記帳。'); return;
      }
      if (event.target.closest('#copySplitLine')) {
        const settled = window.TravelTools.settleExpenses({ members: toolboxState.members, expenses: toolboxState.expenses, rates: toolboxState.rates });
        const txt = window.TravelTools.formatSplitForLine(settled, browseCity ? `${browseCity}行程` : '日韓自由行');
        try { await navigator.clipboard.writeText(txt); toast('已複製 LINE 結帳明細！'); }
        catch { toast('請手動複製結帳明細。'); }
      }
    });
    panel.addEventListener('change', event => {
      if (!toolboxState) toolboxState = loadToolboxState();
      const t = event.target;
      if (t.id === 'taxAmountInput') { toolboxState.taxAmount = Math.max(0, Number(t.value) || 0); saveToolboxState(); renderToolbox(); }
      else if (t.id === 'taxCatSelect') { toolboxState.taxCategory = t.value; saveToolboxState(); renderToolbox(); }
      else if (t.id === 'taxFeeInput') { toolboxState.taxFeePct = Math.max(0, Math.min(5, Number(t.value) || 0)); saveToolboxState(); renderToolbox(); }
      else if (t.id === 'rateJpyInput') { const v = Number(t.value); if (v > 0) { toolboxState.rates.JPY = v; saveToolboxState(); renderToolbox(); } }
      else if (t.id === 'rateKrwInput') { const v = Number(t.value); if (v > 0) { toolboxState.rates.KRW = v; saveToolboxState(); renderToolbox(); } }
      else if (t.dataset.busanSpot) {
        const s = new Set(toolboxState.busanSelected || []);
        if (t.checked) s.add(t.dataset.busanSpot); else s.delete(t.dataset.busanSpot);
        toolboxState.busanSelected = [...s];
        saveToolboxState(); renderToolbox();
      }
      else if (t.dataset.mustbuyId) {
        const s = new Set(toolboxState.mustBuyChecked || []);
        if (t.checked) s.add(t.dataset.mustbuyId); else s.delete(t.dataset.mustbuyId);
        toolboxState.mustBuyChecked = [...s];
        saveToolboxState(); renderToolbox();
      }
    });
    panel.addEventListener('input', event => {
      if (event.target.id === 'mustBuySearchInput') {
        mustBuyQuery = event.target.value;
        renderToolbox();
      }
    });
    panel.addEventListener('submit', event => {
      if (event.target.id !== 'splitExpenseForm') return;
      event.preventDefault();
      if (!toolboxState) toolboxState = loadToolboxState();
      const title = ($('#expTitle')?.value || '').trim();
      const payer = $('#expPayer')?.value || toolboxState.members[0];
      const currency = $('#expCurrency')?.value || 'JPY';
      const amount = Number($('#expAmount')?.value || 0);
      if (!title || !(amount > 0)) return;
      toolboxState.expenses.unshift({ title, payer, currency, amount });
      saveToolboxState();
      renderToolbox();
      toast(`已記帳：${title}`);
    });
  }
  function loadPretripChecked() {
    try {
      const arr = JSON.parse(localStorage.getItem(PRETRIP_KEY) || '[]');
      if (Array.isArray(arr)) return new Set(arr.filter(x => typeof x === 'string'));
    } catch {}
    return new Set();
  }
  function savePretripChecked() {
    try { localStorage.setItem(PRETRIP_KEY, JSON.stringify([...pretripChecked])); } catch {}
    updatePretripBadge();
  }
  function seasonForMonth(month) {
    if ([3, 4, 5].includes(month)) return 'spring';
    if ([6, 7, 8].includes(month)) return 'summer';
    if ([9, 10, 11].includes(month)) return 'autumn';
    return 'winter';
  }
  function updatePretripBadge() {
    const badge = $('#pretripBadge');
    if (!badge || !pretripData) return;
    const total = (pretripData.checklist_groups || []).reduce((n, g) => n + (g.items || []).length, 0);
    const done = pretripChecked.size;
    badge.hidden = done === 0;
    badge.textContent = `${done}/${total}`;
  }
  function renderPretripModal() {
    const body = $('#pretripBody'), tabs = $('#pretripTabs');
    if (!body || !tabs || !pretripData) return;
    for (const b of tabs.querySelectorAll('[data-pretrip-tab]')) {
      b.setAttribute('aria-pressed', String(b.dataset.pretripTab === pretripTab));
    }
    if (pretripTab === 'checklist') {
      const pb = pretripData.powerbank_rules || {};
      const wh = Math.round((pbMah * pbVolt) / 100) / 10;
      const maxWh = pb.max_wh_strict || 100;
      const pbOk = wh > 0 && wh <= maxWh;
      const groupsHtml = (pretripData.checklist_groups || []).map(g => {
        const items = (g.items || []).filter(it => pretripCountry === 'ALL' || it.country === 'ALL' || it.country === pretripCountry);
        if (!items.length) return '';
        return `<section class="check-group"><h3>${esc(g.title)}</h3>${items.map(it => {
          const checked = pretripChecked.has(it.id);
          const banCls = /禁|地雷|嚴格/.test(it.tag || '') ? ' is-ban' : '';
          const cBadge = it.country === 'KR' ? '<span class="check-tag is-kr">🇰🇷 韓國必看</span>' : it.country === 'JP' ? '<span class="check-tag is-jp">🇯🇵 日本必看</span>' : '';
          return `<label class="check-item${checked ? ' is-done' : ''}">
            <input type="checkbox" data-check-id="${esc(it.id)}"${checked ? ' checked' : ''}>
            <div class="check-item-main">
              <div class="check-item-top"><strong>${esc(it.label)}</strong>${it.tag ? `<span class="check-tag${banCls}">${esc(it.tag)}</span>` : ''}${cBadge}</div>
              <span class="fine">${esc(it.tip || '')}</span>
            </div>
          </label>`;
        }).join('')}</section>`;
      }).join('');
      const allCount = (pretripData.checklist_groups || []).reduce((n, g) => n + (g.items || []).length, 0);
      body.innerHTML = `
        <div class="filters" role="group" aria-label="篩選國家提醒">
          <button type="button" class="button quiet" data-pt-country="ALL" aria-pressed="${pretripCountry === 'ALL'}">全部（日韓通用）</button>
          <button type="button" class="button quiet" data-pt-country="JP" aria-pressed="${pretripCountry === 'JP'}">🇯🇵 只看日本＋通用</button>
          <button type="button" class="button quiet" data-pt-country="KR" aria-pressed="${pretripCountry === 'KR'}">🇰🇷 只看韓國＋通用</button>
          <button type="button" class="button quiet" id="resetPretripCheck" style="margin-left:auto">重置勾選（${pretripChecked.size}/${allCount}）</button>
        </div>
        <div class="pb-calc-box">
          <strong>⚡ ${esc(pb.rule_title || '2026–2027 行動電源 Wh 秒查機')}</strong>
          <p class="fine" style="margin:0">${esc(pb.summary || '')}</p>
          <p class="fine" style="margin:0">核驗日期：2026-12 · <a class="text-link" href="https://www.iata.org/en/programs/cargo/dgr/lithium-batteries/" target="_blank" rel="noopener noreferrer">IATA 鋰電池規則 ↗</a></p>
          <div class="pb-calc-row">
            <label>電量（mAh）<input type="number" id="pbMahInput" min="1000" max="60000" step="1000" value="${esc(pbMah)}"></label>
            <label>額定電壓（V，常見 3.7V）<input type="number" id="pbVoltInput" min="3" max="12" step="0.1" value="${esc(pbVolt)}"></label>
          </div>
          <div class="pb-result ${pbOk ? 'ok' : 'bad'}">
            ${pbOk ? `✅ 約 ${wh} Wh（≤ ${maxWh} Wh）可手提隨身帶上機！${esc(pb.max_count_tip || '')}` : `🚫 約 ${wh} Wh（超過 ${maxWh} Wh 上限）2027 新規多數日韓航線禁止攜帶，請換小顆！`}
          </div>
        </div>
        ${groupsHtml}`;
      return;
    }

    const guides = pretripData.outfit_guides || [];
    const active = guides.find(g => g.season === pretripSeason) || guides[0];
    if (!active) return;
    const tips = active.city_tips || {};
    body.innerHTML = `
      <div class="filters" role="group" aria-label="選擇旅遊季節">
        ${guides.map(g => `<button type="button" class="button quiet" data-pt-season="${esc(g.season)}" aria-pressed="${g.season === active.season}">${esc(g.label)}</button>`).join('')}
      </div>
      <article class="outfit-card">
        <div class="seasonal-card-head">
          <h3 style="margin:0">${esc(active.label)} · ${esc(active.formula_title)}</h3>
        </div>
        <div class="outfit-warn">⚠️ <strong>室內外溫差提醒：</strong>${esc(active.indoor_warning)}</div>
        <ul class="outfit-layers">${(active.layers || []).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
        <div class="outfit-city-grid">
          ${tips.city_walk ? `<div class="outfit-city-tile"><strong>🏙️ 都會暴走區</strong><span>${esc(tips.city_walk)}</span></div>` : ''}
          ${tips.windy_sea ? `<div class="outfit-city-tile"><strong>🌊 海風強勁區</strong><span>${esc(tips.windy_sea)}</span></div>` : ''}
          ${tips.cold_snow ? `<div class="outfit-city-tile"><strong>❄️ 低溫／降雪區</strong><span>${esc(tips.cold_snow)}</span></div>` : ''}
        </div>
      </article>`;
  }
  function openPretripModal() {
    const modal = $('#pretripModal');
    if (!modal || !pretripData) return;
    const cc = cityInfo(browseCity).country_code;
    if (cc === 'JP' || cc === 'KR') pretripCountry = cc;
    const tripStart = state?.trip?.start || '';
    const m = /^\d{4}-\d{2}-\d{2}$/.test(tripStart) ? Number(tripStart.slice(5, 7)) : (new Date().getMonth() + 1);
    pretripSeason = seasonForMonth(m);
    renderPretripModal();
    if (!modal.open) modal.showModal();
  }
  function bindBigCard() {
    const modal = $('#bigCardModal'), closeBtn = $('#closeBigCard');
    if (!modal) return;
    closeBtn?.addEventListener('click', () => modal.close());
    modal.addEventListener('click', event => { if (event.target === modal) modal.close(); });
    document.addEventListener('click', event => {
      const btn = event.target.closest('[data-bigcard-main]');
      if (!btn) return;
      const main = btn.dataset.bigcardMain || '';
      if (!main) return;
      const eyebrow = btn.dataset.bigcardEyebrow || 'SHOW TO STAFF';
      const title = btn.dataset.bigcardTitle || '給店員／司機看大字卡';
      const phrase = btn.dataset.bigcardPhrase || '';
      const sub = btn.dataset.bigcardSub || '';
      if ($('#bigCardEyebrow')) $('#bigCardEyebrow').textContent = eyebrow;
      if ($('#bigCardTitle')) $('#bigCardTitle').textContent = title;
      const body = $('#bigCardBody');
      if (body) {
        body.innerHTML = `
          ${phrase ? `<div class="bigcard-phrase">${esc(phrase)}</div>` : ''}
          <div class="bigcard-main">${esc(main)}</div>
          ${sub ? `<div class="bigcard-sub">${esc(sub)}</div>` : ''}
          <div style="display:flex;justify-content:center;gap:.55rem;flex-wrap:wrap;margin-top:.35rem">
            <button type="button" class="button quiet" data-copy-text="${esc(main)}" data-copy-label="已複製：${esc(main)}">📋 複製外文名稱</button>
          </div>`;
      }
      if (!modal.open) modal.showModal();
    });
  }
  function bindPretrip() {
    const btn = $('#openPretripCheck'), modal = $('#pretripModal'), closeBtn = $('#closePretripCheck'), tabs = $('#pretripTabs'), body = $('#pretripBody');
    if (!btn || !modal) return;
    btn.addEventListener('click', openPretripModal);
    closeBtn?.addEventListener('click', () => modal.close());
    modal.addEventListener('click', event => { if (event.target === modal) modal.close(); });
    tabs?.addEventListener('click', event => {
      const t = event.target.closest('[data-pretrip-tab]')?.dataset.pretripTab;
      if (!t) return;
      pretripTab = t;
      renderPretripModal();
    });
    body?.addEventListener('click', event => {
      const c = event.target.closest('[data-pt-country]')?.dataset.ptCountry;
      if (c) { pretripCountry = c; renderPretripModal(); return; }
      const s = event.target.closest('[data-pt-season]')?.dataset.ptSeason;
      if (s) { pretripSeason = s; renderPretripModal(); return; }
      if (event.target.closest('#resetPretripCheck')) {
        pretripChecked = new Set();
        savePretripChecked();
        renderPretripModal();
        toast('已重置行前清單勾選。');
      }
    });
    body?.addEventListener('change', event => {
      const t = event.target;
      if (t.dataset.checkId) {
        if (t.checked) pretripChecked.add(t.dataset.checkId);
        else pretripChecked.delete(t.dataset.checkId);
        savePretripChecked();
        renderPretripModal();
      } else if (t.id === 'pbMahInput') {
        pbMah = Math.max(1000, Number(t.value) || 20000);
        renderPretripModal();
      } else if (t.id === 'pbVoltInput') {
        pbVolt = Math.max(3, Math.min(20, Number(t.value) || 3.7));
        renderPretripModal();
      }
    });
  }
  function renderAiAssistPrompt() {
    const citySel = $('#aiCardCity'), daysEl = $('#aiCardDays'), noteEl = $('#aiCardNote'), preview = $('#aiCardPreview');
    if (!citySel || !preview) return;
    const city = cityById.get(citySel.value) || cities[0] || {id:'tokyo', name_zh_hant:'東京'};
    const daysCount = Math.max(1, Math.min(T.MAX_DAYS, Number(daysEl?.value) || 4));
    const note = (noteEl?.value || '').trim();
    preview.value = T.buildAiPromptCard(city, daysCount, {
      companions: state?.trip?.people || '2 位旅人',
      interests: note || '美食、散步、拍照、逛街'
    });
  }
  function openAiAssistModal(preferredCityName = '') {
    const modal = $('#aiAssistModal');
    const citySel = $('#aiCardCity');
    const daysEl = $('#aiCardDays');
    if (!modal || !citySel) return;
    citySel.innerHTML = cities.map(c => `<option value="${esc(c.id)}">${c.country_code === 'KR' ? '🇰🇷 ' : '🇯🇵 '}${esc(c.name_zh_hant)}</option>`).join('');
    const targetCity = cityByName.get(preferredCityName || browseCity || heroChosenCity || '') || cities[0];
    if (targetCity) citySel.value = targetCity.id;
    if (daysEl) daysEl.value = String(Math.max(1, Math.min(T.MAX_DAYS, state?.days?.length >= 2 ? state.days.length : 4)));
    renderAiAssistPrompt();
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
  }
  function buildAiTripRaw(parsed, metaSource = '') {
    const trip = {cityPlan: parsed.cityPlan};
    const firstCity = parsed.cityPlan?.[0]?.city || '';
    const info = cityInfo(firstCity);
    const meta = metaSource ? T.parseAiTripMeta(metaSource, firstCity, info.hotel_areas || [], popularHotelsByCity[firstCity] || []) : null;
    if (meta) {
      if (meta.arrivalAirport) trip.arrivalAirport = meta.arrivalAirport;
      if (meta.hotelName || meta.hotelAddress || meta.hotelArea) {
        trip.hotels = {[firstCity]: {hotelName: meta.hotelName, hotelAddress: meta.hotelAddress, hotelArea: meta.hotelArea}};
      }
    }
    return {trip, days: parsed.days, day: 0};
  }
  async function importAiPlanText(rawText) {
    const extracted = T.extractAiPlanFromText(rawText) || String(rawText || '').trim();
    if (!extracted) return toast('請先貼上 AI 產生的行程網址或代碼。');
    const needed = T.detectAiCityIds(extracted, cities);
    if (needed.length) await Promise.all(needed.map(loadCity));
    const parsed = T.parseAiPlanParam(extracted, catalog, cities);
    if (!parsed) return toast('找不到可匯入的景點代碼，請確認是否貼上包含 ?ai= 的連結或地點 ID。');
    const urlMatch = String(rawText || '').match(/https?:\/\/(?:(?:www\.)?easytogo-jp\.com|(?:[a-z0-9-]+\.)?easytogo-jp\.pages\.dev)\/?\?[^\s"'<>)\]`。，、；！？]+/i);
    const imported = T.restoreState(buildAiTripRaw(parsed, urlMatch ? urlMatch[0] : ''), catalog);
    if (!T.hasUserData(imported)) return toast('解析後沒有可匯入的行程項目。');
    const prev = snapshotState();
    state = imported;
    const firstCity = T.cityPlan(state.trip)[0]?.city;
    if (firstCity && cityByName.has(firstCity)) { browseCity = firstCity; heroChosenCity = firstCity; }
    syncFormFromState();
    markTripEdited();
    trackEvent('ai_plan_import');
    commit();
    const customNote = parsed.customCount ? ` ＋ ${parsed.customCount} 個自訂地點` : '';
    toast(`已匯入 AI 行程（${parsed.days.length} 天 · ${parsed.matchedCount} 個實景地點${customNote}）！`, () => restoreUndoSnapshot(prev, '已復原匯入前的行程。'));
    renderBoardingPass(browseCity, true);
    renderHeroPostcards(browseCity);
    renderStarterTemplates();
    renderPlan();
    renderSeasonalRadar();
    updateTripPreview();
    filterChanged();
    if ($('#aiImportInput')) $('#aiImportInput').value = '';
    if ($('#aiImportBox')) $('#aiImportBox').open = false;
    $('#planner')?.scrollIntoView({behavior:'smooth', block:'start'});
  }
  function bindAiAssist() {
    const modal = $('#aiAssistModal');
    const closeBtn = $('#closeAiAssist');
    closeBtn?.addEventListener('click', () => modal?.close());
    modal?.addEventListener('click', event => { if (event.target === modal) modal.close(); });
    for (const id of ['aiCardCity', 'aiCardDays', 'aiCardNote']) {
      $('#' + id)?.addEventListener('input', renderAiAssistPrompt);
      $('#' + id)?.addEventListener('change', renderAiAssistPrompt);
    }
    $('#copyAiCardBtn')?.addEventListener('click', () => {
      const text = $('#aiCardPreview')?.value || '';
      if (!text) return;
      trackEvent('ai_card_copy');
      copy(text, '已複製 AI 規劃卡！貼給 ChatGPT／Gemini，回覆後點文末連結 1 秒回本站。');
    });
    $('#jumpAiImportBtn')?.addEventListener('click', () => {
      modal?.close();
      if ($('#aiImportBox')) $('#aiImportBox').open = true;
      $('#aiImportBox')?.scrollIntoView({behavior:'smooth', block:'center'});
      $('#aiImportInput')?.focus();
    });
    $('#aiOpenCardFromPlanner')?.addEventListener('click', () => openAiAssistModal(currentCity() || browseCity));
    $('#aiImportSubmit')?.addEventListener('click', () => {
      importAiPlanText($('#aiImportInput')?.value || '');
    });
  }
  let lastQuickReq = null, lastQuickOpts = {variant: 0, pace: '', rainy: undefined};
  function renderQuickResultBar(built) {
    const bar = $('#quickPlanResultBar');
    if (!bar) return;
    if (!built || !lastQuickReq) { bar.hidden = true; bar.innerHTML = ''; return; }
    const pills = [built.cityPlan.map(r => `📍 ${r.city} ${r.days} 天`).join('＋')];
    if (built.pace === 'relaxed') pills.push('🐢 輕鬆步調');
    else if (built.pace === 'packed') pills.push('⚡ 充實排滿');
    if (built.accessible) pills.push('🛗 長輩／推車友善');
    if (built.rainy) pills.push('☔ 雨天優先');
    if (built.mustGoNames.length) pills.push(`⭐ 必去：${built.mustGoNames.slice(0, 3).join('、')}`);
    if (built.customAddedNames?.length) pills.push(`🍜 已加入：${built.customAddedNames.slice(0, 2).join('、')}`);
    if (built.excludedNames?.length) pills.push(`🚫 略過：${built.excludedNames.slice(0, 2).join('、')}`);
    if (built.excludeTags?.length) pills.push(`🚫 不排：${built.excludeTags.slice(0, 2).join('、')}`);
    const hotelArea = Object.values(built.hotels || {}).map(h => h.hotelArea || h.hotelName).filter(Boolean)[0];
    if (hotelArea) pills.push(`🏨 住 ${hotelArea}`);
    if (built.arrivalAirport) pills.push(`✈️ ${built.arrivalAirport}`);
    const paceNext = built.pace === 'relaxed' ? 'normal' : 'relaxed';
    const paceBtn = built.pace === 'relaxed' ? '⚡ 改標準節奏（4 站／天）' : '🐢 改輕鬆步調（3 站／天）';
    bar.innerHTML = `
      <div class="quick-result-tags">${pills.map(p => `<span class="quick-result-pill">${esc(p)}</span>`).join('')}</div>
      <div class="quick-result-actions">
        <button type="button" class="button quiet" data-quick-tweak="shuffle">🎲 換一組景點</button>
        <button type="button" class="button quiet" data-quick-tweak="pace" data-pace="${paceNext}">${paceBtn}</button>
        <button type="button" class="button quiet" data-quick-tweak="rainy">${built.rainy ? '☀️ 取消雨天限制' : '☔ 改雨天備案'}</button>
      </div>`;
    bar.hidden = false;
  }
  async function applyQuickPlan(req, opts = {}, viaVoice = false, scrollToPlan = true) {
    const statusEl = $('#quickPlanStatus');
    if (statusEl) { statusEl.textContent = '✨ 正在依你的需求整理同區順路實景行程…'; statusEl.hidden = false; }
    await Promise.all(req.cityIds.map(loadCity));
    const built = T.buildQuickPlanFromRequest(req, catalog, routes, bloggerRanking, cities, popularHotelsByCity, opts);
    if (statusEl) statusEl.hidden = true;
    if (!built) return toast('找不到符合條件的地點，換個說法試試看！');
    const imported = T.restoreState(built.rawState, catalog);
    if (!T.hasUserData(imported)) return toast('暫時無法建立行程，請再試一次。');
    const prev = snapshotState();
    lastQuickReq = req;
    lastQuickOpts = {variant: opts.variant || 0, pace: built.pace, rainy: built.rainy};
    state = imported;
    const firstCity = T.cityPlan(state.trip)[0]?.city;
    if (firstCity && cityByName.has(firstCity)) { browseCity = firstCity; heroChosenCity = firstCity; }
    syncFormFromState();
    markTripEdited();
    trackEvent(viaVoice ? 'quick_voice_plan' : 'quick_text_plan');
    commit();
    const planText = built.cityPlan.map(r => `${r.city} ${r.days} 天`).join('＋');
    const notes = [];
    if (built.pace === 'relaxed') notes.push('輕鬆步調');
    else if (built.pace === 'packed') notes.push('充實排滿');
    if (built.rainy) notes.push('雨天優先');
    if (built.mustGoNames.length) notes.push(`含 ${built.mustGoNames.slice(0, 3).join('、')}`);
    toast(`已為你排好 ${planText}${notes.length ? `（${notes.join(' · ')}）` : ''}！`, () => restoreUndoSnapshot(prev, '已復原排程前的行程。'));
    renderQuickResultBar(built);
    renderBoardingPass(browseCity, true);
    renderHeroPostcards(browseCity);
    renderStarterTemplates();
    renderPlan();
    renderSeasonalRadar();
    updateTripPreview();
    filterChanged();
    if (scrollToPlan) $('#planner')?.scrollIntoView({behavior:'smooth', block:'start'});
  }
  async function runQuickPlan(sentence, viaVoice = false) {
    const text = String(sentence || '').trim();
    if (!text) return toast('請先說或輸入想去哪裡與天數，例如：東京 3 天逛淺草。');
    const fallbackId = cityByName.get(browseCity || heroChosenCity || '')?.id || 'tokyo';
    const req = T.parseQuickPlanRequest(text, cities, fallbackId);
    if (!req) return toast('請輸入想去的日韓城市與天數，例如：東京 3 天。');
    return applyQuickPlan(req, {variant: 0}, viaVoice, true);
  }
  function bindQuickPlan() {
    $('#quickPlanResultBar')?.addEventListener('click', event => {
      const btn = event.target.closest('[data-quick-tweak]');
      if (!btn || !lastQuickReq) return;
      const mode = btn.dataset.quickTweak;
      const nextOpts = {...lastQuickOpts};
      if (mode === 'shuffle') nextOpts.variant = (nextOpts.variant || 0) + 1;
      else if (mode === 'pace') nextOpts.pace = btn.dataset.pace || 'relaxed';
      else if (mode === 'rainy') nextOpts.rainy = !nextOpts.rainy;
      applyQuickPlan(lastQuickReq, nextOpts, false, false);
    });
    const formEl = $('#quickPlanForm');
    const inputEl = $('#quickPlanInput');
    const micBtn = $('#quickPlanMic');
    const statusEl = $('#quickPlanStatus');
    if (!formEl || !inputEl) return;
    let recognition = null;
    let listening = false;
    const setListening = active => {
      listening = active;
      micBtn?.classList.toggle('is-listening', active);
      if (micBtn) micBtn.setAttribute('aria-label', active ? '停止語音輸入' : '語音說出想去哪裡');
      if (statusEl) {
        statusEl.textContent = active ? '🎤 正在聽你說…（說完自動幫你排行程）' : '';
        statusEl.hidden = !active;
      }
    };
    formEl.addEventListener('submit', event => {
      event.preventDefault();
      if (listening && recognition) try { recognition.stop(); } catch {}
      runQuickPlan(inputEl.value, false);
    });
    formEl.addEventListener('click', event => {
      const sample = event.target.closest('[data-quick-sample]')?.dataset.quickSample;
      if (!sample) return;
      inputEl.value = sample;
      runQuickPlan(sample, false);
    });
    micBtn?.addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        toast('目前瀏覽器不支援語音辨識（建議改用 Safari／Chrome，或直接打字輸入）。');
        inputEl.focus();
        return;
      }
      if (listening && recognition) {
        try { recognition.stop(); } catch {}
        setListening(false);
        return;
      }
      try {
        recognition = new SR();
        recognition.lang = 'zh-TW';
        recognition.interimResults = true;
        recognition.continuous = false;
        let finalText = '';
        recognition.onstart = () => setListening(true);
        recognition.onresult = ev => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const seg = ev.results[i][0]?.transcript || '';
            if (ev.results[i].isFinal) finalText += seg;
            else interim += seg;
          }
          inputEl.value = (finalText + interim).trim();
        };
        recognition.onerror = ev => {
          setListening(false);
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            toast('麥克風權限未開啟，請允許存取或直接打字輸入。');
          } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
            toast('語音辨識暫時無法使用，請直接打字輸入。');
          }
        };
        recognition.onend = () => {
          const spoken = (finalText || inputEl.value || '').trim();
          setListening(false);
          if (spoken) runQuickPlan(spoken, true);
        };
        recognition.start();
      } catch {
        setListening(false);
        toast('無法啟動麥克風，請改用鍵盤輸入。');
      }
    });
  }
  async function init() {
    initUmami();
    initOfflinePwa();
    const readCatalog = async file => {
      const response = await fetch(file);
      if (!response.ok) throw new Error(`Catalog ${file} HTTP ${response.status}`);
      return response.json();
    };
    const readRanking = async () => { try { const response = await fetch('./blogger-rankings.json'); return response.ok ? response.json() : {}; } catch { return {}; } };
    const readSeasonal = async () => { try { const response = await fetch('./seasonal-events.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const readSeasonalLive = async () => { try { const response = await fetch('./seasonal-live.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const readPretrip = async () => { try { const response = await fetch('./pretrip-check.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const readMustBuy = async () => { try { const response = await fetch('./shopping-mustbuys.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const readHomepageP0 = async () => { try { const response = await fetch('./homepage-p0-pack.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const readExchangeRates = async () => { try { const response = await fetch('./exchange-rates.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const readPopularHotels = async () => { try { const response = await fetch('./popular-hotels.json'); return response.ok ? response.json() : null; } catch { return null; } };
    const [cityData, routeData, rankingData, seasonalJson, seasonalLiveJson, pretripJson, mustBuyJson, homepageP0Json, exchangeRatesJson, popularHotelsJson] = await Promise.all([readCatalog('./cities.json'),readCatalog('./halfday-routes.json'),readRanking(),readSeasonal(),readSeasonalLive(),readPretrip(),readMustBuy(),readHomepageP0(),readExchangeRates(),readPopularHotels()]);
    seasonalData = seasonalJson;
    seasonalLive = seasonalLiveJson;
    pretripData = pretripJson;
    mustBuyData = mustBuyJson;
    homepageP0 = homepageP0Json;
    popularHotelsByCity = popularHotelsJson?.hotels_by_city && typeof popularHotelsJson.hotels_by_city === 'object' ? popularHotelsJson.hotels_by_city : {};
    if (exchangeRatesJson && Number(exchangeRatesJson.JPY_TWD) > 0 && Number(exchangeRatesJson.KRW_TWD) > 0) {
      exchangeRates = { ...exchangeRates, ...exchangeRatesJson };
    }
    const copy = homepageP0?.copy_updates || {};
    if (copy.hero_subtitle && $('#heroSubtitle')) $('#heroSubtitle').textContent = copy.hero_subtitle;
    for (const [id, text] of Object.entries({privacy:copy.tooltips?.privacy, ranking:copy.tooltips?.ranking, transit:copy.tooltips?.transit, share:copy.tooltips?.share})) {
      for (const el of document.querySelectorAll(`#${id === 'privacy' ? 'privacyTooltip' : id === 'ranking' ? 'rankingTooltip' : id === 'transit' ? 'transitTooltip, #plannerTransitTooltip' : 'shareTooltip'}`)) if (text) el.textContent = text;
    }
    if ($('#transitTooltip')) {
      $('#transitTooltip').textContent = `${$('#transitTooltip').textContent}（參考匯率更新：${exchangeRates.updated_at}）`;
    }
    pretripChecked = loadPretripChecked();
    activeSeasonalTab = defaultSeasonalTabForMonth(new Date().getMonth() + 1);
    cities = Array.isArray(cityData?.cities) ? cityData.cities : [];
    cityByName = new Map(cities.map(city=>[city.name_zh_hant,city])); cityById = new Map(cities.map(city=>[city.id,city]));
    airportMeta = Object.fromEntries(cities.flatMap(city=>(city.airports || []).map(airport=>[airport.code,airport])));
    routes = Array.isArray(routeData) ? routeData.filter(route => route && cityById.has(route.city_id) && Array.isArray(route.stop_ids)) : [];
    bloggerRanking = rankingData && typeof rankingData.rankings === 'object' ? rankingData.rankings : {};
    rankingMeta = rankingData && typeof rankingData === 'object' ? rankingData : {};
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem('tabibiyori-v1')); hadStoredTrip = Boolean(saved && T.hasUserData(saved)); }
    catch { storageWarning('未能讀取先前的行程；本次會從空白行程開始。'); }
    const hashToken = location.hash.startsWith('#share=') ? location.hash.slice(7) : '';
    const queryToken = new URLSearchParams(location.search).get('plan') || '';
    const incomingToken = hashToken || queryToken;
    const decodedShare = incomingToken ? T.decodeShare(incomingToken) : null;
    const references = raw => [ ...(raw?.saved || []), ...((raw?.days || []).flat().map(item=>item?.id).filter(Boolean)) ];
    const hashAi = location.hash.startsWith('#ai=') ? location.hash.slice(4) : '';
    const queryAi = (new URLSearchParams(location.search).get('ai') || '').trim();
    const incomingAi = queryAi || hashAi;
    const aiCityIds = incomingAi ? T.detectAiCityIds(incomingAi, cities) : [];
    const cityForId = id => cities.find(city=>id.startsWith(`${city.id}-`))?.id;
    const required = new Set([cities[0]?.id, ...aiCityIds, ...[...references(saved),...references(decodedShare)].map(cityForId).filter(Boolean)].filter(Boolean));
    await Promise.all([...required].map(loadCity));
    state = T.restoreState(saved,catalog);
    const cityParam = (new URLSearchParams(location.search).get('city') || '').trim().toLowerCase();
    const matchedCity = cities.find(c => c.id === cityParam || c.name_zh_hant === cityParam);
    if (matchedCity) {
      await loadCity(matchedCity.id);
      if (!T.hasUserData(state)) state.trip.cityPlan = [{city: matchedCity.name_zh_hant, days: state.days.length}];
    }
    const defaultCity = cities.find(city => city.id === 'tokyo') || cities[0];
    browseCity = matchedCity?.name_zh_hant || (T.hasUserData(state) ? (T.cityPlan(state.trip)[0]?.city || defaultCity?.name_zh_hant || '') : (defaultCity?.name_zh_hant || ''));
    heroChosenCity = browseCity;
    const sharedState = decodedShare ? T.restoreState(decodedShare, catalog) : null;
    let importedAiNow = false;
    if (incomingToken) {
      const clean = new URL(location.href);
      if (hashToken) clean.hash = '';
      clean.searchParams.delete('plan');
      history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`);
      if (sharedState && T.hasUserData(sharedState)) {
        if (!T.hasUserData(state)) {
          state = sharedState;
          commit('已載入分享的行程！');
        } else {
          showShareBanner(sharedState, 'share');
        }
      } else {
        toast('分享連結無效或沒有包含行程資料。');
      }
    } else if (incomingAi) {
      const originalSearch = location.search;
      const clean = new URL(location.href);
      if (hashAi) clean.hash = '';
      for (const p of ['ai','h','hotel','ha','area','haddr','ap','airport']) clean.searchParams.delete(p);
      history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`);
      const aiParsed = T.parseAiPlanParam(incomingAi, catalog, cities);
      const aiState = aiParsed ? T.restoreState(buildAiTripRaw(aiParsed, originalSearch), catalog) : null;
      if (aiState && T.hasUserData(aiState)) {
        const firstAiCity = T.cityPlan(aiState.trip)[0]?.city;
        if (!T.hasUserData(state)) {
          state = aiState;
          if (firstAiCity && cityByName.has(firstAiCity)) { browseCity = firstAiCity; heroChosenCity = firstAiCity; }
          trackEvent('ai_plan_import');
          const customNote = aiParsed.customCount ? ` ＋ ${aiParsed.customCount} 個自訂地點` : '';
          commit(`已匯入 AI 規劃行程（${aiParsed.days.length} 天 · ${aiParsed.matchedCount} 個實景地點${customNote}）！`);
          importedAiNow = true;
        } else {
          showShareBanner(aiState, 'ai');
        }
      } else {
        toast('AI 行程連結格式無效或沒有包含有效地點。');
      }
    }
    $('#citySwitcher').innerHTML = cities.map(city=>{
      const flag = city.country_code === 'KR' ? '🇰🇷 ' : '';
      return `<button type="button" class="button quiet" data-browse-city="${esc(city.name_zh_hant)}" aria-pressed="false">${flag}${esc(city.name_zh_hant)}</button>`;
    }).join('');
    const heroStamps = $('#heroStamps');
    if (heroStamps) {
      const renderCityBtn = city => {
        const cls = city.country_code === 'KR' ? ' kr' : '';
        const code = city.airports?.[0]?.code || city.id.toUpperCase().slice(0, 3);
        return `<button type="button" class="hero-dest${cls}" data-hero-city="${esc(city.name_zh_hant)}" aria-pressed="false">${esc(city.name_zh_hant)}<small>${esc(code)}</small></button>`;
      };
      const primaryJp = cities.filter(c => c.country_code !== 'KR' && PRIMARY_HERO_CITY_IDS.has(c.id));
      const primaryKr = cities.filter(c => c.country_code === 'KR' && PRIMARY_HERO_CITY_IDS.has(c.id));
      const secondary = cities.filter(c => !PRIMARY_HERO_CITY_IDS.has(c.id));
      const expandMore = Boolean(heroChosenCity && !PRIMARY_HERO_CITY_IDS.has(cityByName.get(heroChosenCity)?.id));
      heroStamps.innerHTML = `
        <div class="hero-country-group">
          <p class="hero-country-label">🇯🇵 日本熱門</p>
          <div class="hero-dests">${primaryJp.map(renderCityBtn).join('')}</div>
        </div>
        <div class="hero-country-group">
          <p class="hero-country-label">🇰🇷 韓國熱門</p>
          <div class="hero-dests">${primaryKr.map(renderCityBtn).join('')}${secondary.length ? `<button type="button" class="hero-more-cities-btn" id="toggleMoreCities" data-count="${secondary.length}" aria-expanded="${expandMore}" aria-controls="heroMoreCities">${expandMore ? '− 收起更多城市' : `＋ 更多城市（${secondary.length}）`}</button>` : ''}</div>
        </div>
        ${secondary.length ? `<div id="heroMoreCities" class="hero-dests hero-more-cities"${expandMore ? '' : ' hidden'}>${secondary.map(renderCityBtn).join('')}</div>` : ''}`;
    }
    const qs = new URLSearchParams(location.search);
    const toolParam = (qs.get('tool') || '').trim().toLowerCase();
    if (['tax', 'split', 'busanpass', 'mustbuy'].includes(toolParam)) activeToolTab = toolParam;
    const openParam = (qs.get('open') || '').trim().toLowerCase();
    renderStarterTemplates();
    renderBoardingPass(heroChosenCity, false);
    renderHeroPostcards(heroChosenCity);
    for (const id of ['arrivalAirport','departureAirport']) $('#'+id).innerHTML='<option value="">請選擇</option>'+Object.entries(airportMeta).map(([code,a])=>`<option value="${code}">${esc(a.label)}</option>`).join('');
    syncFormFromState();
    bind(); bindToolbox(); bindPretrip(); bindBigCard(); bindAiAssist(); bindQuickPlan(); updateTripPreview(); renderFilters(); renderPlan(); renderRankingAttribution(); renderFooterLinks(); renderSeasonalRadar(); renderToolbox(); updatePretripBadge(); renderCards();
    if (openParam === 'pretrip') openPretripModal();
    else if (['tax', 'split', 'busanpass', 'mustbuy'].includes(toolParam) || location.hash === '#toolbox') {
      if ($('#toolboxFold')) $('#toolboxFold').open = true;
      $('#toolbox')?.scrollIntoView({behavior:'smooth'});
    }
    else if (location.hash === '#seasonal') {
      if ($('#seasonalFold')) $('#seasonalFold').open = true;
      $('#seasonal')?.scrollIntoView({behavior:'smooth'});
    }
    else if (importedAiNow || pendingShare || (sharedState && T.hasUserData(sharedState))) $('#planner').scrollIntoView({behavior:'smooth'});
  }
  init().catch(error => {
    $('#resultCount').textContent = '載入失敗';
    $('#cards').textContent = '無法載入目的地。請使用靜態 HTTP 伺服器開啟此網站，再重新整理。';
    $('#saveTrip').disabled = true;
    console.error(error);
  });
})();
