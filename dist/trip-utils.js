(function (root) {
  'use strict';
  const DAY = 86_400_000;
  const MAX_DAYS = 14;
  const MAX_SHARE_LEN = 32_768;
  const MAX_STOPS_PER_DAY = 30;
  const MAX_SAVED = 200;
  const HOTEL_AREAS = Object.freeze(['上野・淺草','新宿','澀谷・原宿','東京站・銀座','池袋','台場・舞濱','其他']);
  const OSAKA_HOTEL_AREAS = Object.freeze(['梅田・大阪站','難波・心齋橋','天王寺・新世界','大阪城・中之島','USJ・大阪灣','北大阪・府內近郊','其他']);
  const MEALS = Object.freeze({lunch:{label:'午餐', mins:60}, dinner:{label:'晚餐', mins:90}});
  const isMeal = item => Object.hasOwn(MEALS, item?.meal);
  const validMinutes = (mins, fallback) => Number.isInteger(mins) && mins >= 5 && mins <= 1440 ? mins : fallback;
  const LEGACY_IDS = {t1:'tokyo-01', t2:'tokyo-34', t4:'tokyo-16', t5:'tokyo-17', t6:'tokyo-18'};
  // Airport metadata is intentionally supplied by cities.json in app.js. This
  // empty fallback allows future three-letter airport codes without utility edits.
  const AIRPORTS = Object.freeze({});
  const isCustom = item => Boolean(item && item.custom === true && typeof item.name === 'string' && item.name.trim());
  const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '') ? value : '';
  const isHttpUrl = value => /^https?:\/\//i.test((value || '').trim());
  const isGoogleMapsUrl = value => {
    try {
      const url = new URL(String(value || '').trim());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
      const host = url.hostname.toLowerCase();
      return host === 'maps.google.com' || host === 'maps.app.goo.gl'
        || (host === 'goo.gl' && url.pathname.startsWith('/maps'))
        || (/^(www\.)?google\.(com|co\.jp|com\.tw|com\.hk)$/.test(host) && url.pathname.startsWith('/maps'));
    } catch { return false; }
  };
  const isNaverMapUrl = value => {
    try {
      const url = new URL(String(value || '').trim());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
      const host = url.hostname.toLowerCase();
      return host === 'map.naver.com' || host === 'm.map.naver.com' || host === 'naver.me';
    } catch { return false; }
  };
  const isAllowedMapUrl = value => isGoogleMapsUrl(value) || isNaverMapUrl(value);
  function naverQuery(query) {
    const raw = String(query || '').trim();
    if (!/[\uAC00-\uD7A3]/.test(raw)) return raw;
    const koreanTokens = raw.split(/\s+/).filter(tok => /[\uAC00-\uD7A3]/.test(tok) || /^\d+[가-힣A-Za-z-]*$/.test(tok));
    return koreanTokens.join(' ').trim() || raw;
  }
  const stopQuery = (item, byId, city = '東京') => {
    if (isCustom(item)) {
      const q = (item.map_query || '').trim();
      if (q && !isHttpUrl(q)) return q;
      const area = (item.area || '').trim();
      return `${item.name.trim()}${area ? ` ${area}` : ''} ${city}`;
    }
    return byId?.get(item?.id)?.map_query || '';
  };
  const stopLink = (item, byId, city = '東京', provider = 'google') => {
    if (isCustom(item) && (provider === 'naver' ? isNaverMapUrl(item.map_query) : isAllowedMapUrl(item.map_query))) return item.map_query.trim();
    const q = stopQuery(item, byId, city);
    return q ? search(q, provider) : '';
  };

  function utcDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(+date) && date.toISOString().slice(0,10) === value ? date : null;
  }
  function dateAt(start, index) {
    const date = utcDay(start);
    return date ? new Date(+date + index * DAY).toISOString().slice(0,10) : '';
  }
  function dateCount(start, end) {
    const a = utcDay(start), b = utcDay(end);
    return a && b ? (b - a) / DAY + 1 : null;
  }
  function reconcileDays(days, count) {
    if (days.slice(count).some(day => day.length)) return null;
    return Array.from({length:count}, (_, i) => days[i] || []);
  }
  function resizeDays(days, count) {
    if (!Number.isInteger(count) || count < 1 || count > MAX_DAYS) return null;
    return {days:Array.from({length:count}, (_, i) => days[i] || []), displaced:days.slice(count).flat()};
  }
  // Treat the input as a Japanese wall-clock time, independent of device timezone.
  function addMinutes(value, minutes) {
    const [, day, hh, mm] = /^(\d{4}-\d{2}-\d{2})T(\d\d):(\d\d)$/.exec(value || '') || [];
    const date = utcDay(day);
    if (!date || +hh > 23 || +mm > 59) return '';
    return new Date(+date + (+hh * 60 + +mm + minutes) * 60_000).toISOString().slice(0,16);
  }
  function flightForDay(trip, index) {
    const day = dateAt(trip.start, index);
    if (!day) return [];
    const flights = [];
    if (trip.landing?.slice(0,10) === day) flights.push({type:'arrival', time:trip.landing, clearance:addMinutes(trip.landing, 60), airport:trip.arrivalAirport || '', number:trip.flightOut || ''});
    if (trip.departure?.slice(0,10) === day) flights.push({type:'departure', time:trip.departure, airport:trip.departureAirport || '', number:trip.flightBack || ''});
    return flights;
  }
  function dayWarnings(flights, minutes) {
    const warnings = [];
    for (const f of flights) {
      if (f.type === 'arrival' && f.clearance) {
        const time = f.clearance.slice(11);
        const overnight = f.clearance.slice(0,10) !== f.time.slice(0,10);
        if (overnight || time >= '20:00') warnings.push('rest');
        else if (time >= '15:00') warnings.push('nearby');
      }
      if (f.type === 'departure' && f.time.slice(11) < '12:00') warnings.push('early-departure');
    }
    if (minutes > 360) warnings.push('busy');
    return warnings;
  }
  function directions(origin, destination, travelmode = 'transit', provider = 'google') {
    if (!origin.trim() || !destination.trim()) return '';
    if (provider === 'naver') return search(destination, 'naver');
    const params = new URLSearchParams({api:'1', origin, destination, travelmode});
    return `https://www.google.com/maps/dir/?${params}`;
  }
  function search(query, provider = 'google') {
    if (provider === 'naver') return `https://map.naver.com/p/search/${encodeURIComponent(naverQuery(query))}`;
    return `https://www.google.com/maps/search/?${new URLSearchParams({api:'1', query})}`;
  }
  const SEARCH_ALIASES = Object.freeze({
    '涉谷':'澀谷','道顿堀':'道頓堀','拉面':'拉麵','浅草':'淺草','东京':'東京','环球':'環球','心斋桥':'心齋橋','难波':'難波','银座':'銀座','秋叶原':'秋葉原','台场':'台場','药妆':'藥妝','烧肉':'燒肉','寿司':'壽司','甜点':'甜點','黑门':'黑門','通天阁':'通天閣','海游馆':'海遊館','铁塔':'鐵塔','晴空塔':'晴空塔','美术馆':'美術館','展望台':'展望台','渋谷':'澀谷'
  });
  function normalizeSearch(value) {
    let text = String(value || '').toLowerCase().replace(/\s+/g,'');
    for (const [from,to] of Object.entries(SEARCH_ALIASES)) text = text.replaceAll(from,to.toLowerCase());
    return text;
  }
  function placeMatches(place, query, includeDining = false) {
    const needle = normalizeSearch(query);
    if (!needle) return true;
    const primary = [place.name_zh_hant,place.area,place.planning_area,place.reason,place.map_query,...(place.tags||[])].join(' ');
    const dining = place.dining_hint || '';
    return normalizeSearch(includeDining ? dining : primary).includes(needle);
  }
  function rankPlaces(places, main, secondary, editorial, query = '', area = '') {
    const priority = new Map(editorial.map((id,index) => [id,index]));
    const rank = id => priority.get(id) ?? editorial.length;
    const overlap = p => secondary ? Number(p.tags.includes(secondary)) : 0;
    const needle = normalizeSearch(query);
    const areaFilter = (area || '').trim();
    return places.filter(p => {
      if (main && !p.tags.includes(main)) return false;
      if (areaFilter && p.planning_area !== areaFilter) return false;
      if (!needle) return true;
      return placeMatches(p,needle);
    }).sort((a,b) => overlap(b) - overlap(a) || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  }
  function nearbyDiningMatches(places, main, secondary, editorial, query = '', area = '') {
    if (!normalizeSearch(query)) return [];
    const primary = new Set(rankPlaces(places,main,secondary,editorial,query,area).map(p=>p.id));
    return rankPlaces(places,main,secondary,editorial,'',area).filter(p=>!primary.has(p.id) && placeMatches(p,query,true));
  }
  function durations(items) {
    return items.reduce((sum,item) => {
      sum[isMeal(item) ? 'meals' : 'places'] += item.mins;
      return sum;
    }, {places:0, meals:0});
  }
  function mealContext(items, index, byId, city = '東京', nearbyFoodSuffix = '周辺 レストラン', provider = 'google') {
    for (let i = index - 1; i >= 0; i--) {
      const item = items[i];
      if (isMeal(item)) continue;
      if (isCustom(item)) {
        const query = stopQuery(item, byId, city);
        return {area: item.area?.trim() || item.name.trim(), hint: item.note?.trim() || '依上一個自訂地點搜尋附近餐廳。', url: search(`${query} ${nearbyFoodSuffix}`, provider)};
      }
      const place = byId.get(item.id);
      if (place) return {area:place.area, hint:place.dining_hint, url:search(`${place.map_query} ${nearbyFoodSuffix}`, provider)};
    }
    return null;
  }
  function countAreas(items, byId) {
    return new Set(items.filter(item=>!isMeal(item) && !isCustom(item)).map(item=>byId.get(item.id)?.planning_area).filter(Boolean)).size;
  }
  function mergeRouteStops(dayItems, routeStops, mode = 'append') {
    const routeIds = new Set((routeStops || []).map(stop => stop?.id).filter(Boolean));
    const present = new Set((dayItems || []).map(item => item?.id).filter(Boolean));
    const missing = (routeStops || []).filter(stop => stop?.id && !present.has(stop.id));
    if (mode !== 'reorder') return [...(dayItems || []), ...missing.map(stop => ({id:stop.id, mins:stop.mins}))];
    const firstRouteIndex = (dayItems || []).findIndex(item => routeIds.has(item?.id));
    const outside = (dayItems || []).filter(item => !routeIds.has(item?.id));
    const orderedRoute = (routeStops || []).filter(stop => stop?.id).map(stop => ({id:stop.id, mins:stop.mins}));
    const at = firstRouteIndex < 0 ? outside.length : Math.min(firstRouteIndex, outside.length);
    return [...outside.slice(0, at), ...orderedRoute, ...outside.slice(at)];
  }
  function validSplit(tokyo, osaka, total) {
    const integer = v => /^(0|[1-9]\d*)$/.test(String(v));
    return Number.isInteger(total) && total>=1 && total<=MAX_DAYS && integer(tokyo) && integer(osaka) && Number(tokyo)+Number(osaka)===total;
  }
  function cityPlan(trip) {
    if (Array.isArray(trip?.cityPlan) && trip.cityPlan.length) {
      const plan = trip.cityPlan.flatMap(row => {
        const city = typeof row?.city === 'string' ? row.city.trim() : '';
        const days = Number(row?.days);
        return city && Number.isInteger(days) && days > 0 ? [{city, days}] : [];
      });
      if (plan.length) return plan;
    }
    const tokyo = Number(trip.tokyoDays) || 0, osaka = Number(trip.osakaDays) || 0;
    if (trip?.cityOrder === 'osaka-first') return [{city:'大阪',days:osaka},{city:'東京',days:tokyo}].filter(row=>row.days);
    return [{city:'東京',days:tokyo},{city:'大阪',days:osaka}].filter(row=>row.days);
  }
  function dayCity(trip, index) {
    let cursor = 0;
    for (const row of cityPlan(trip)) { if (index < cursor + row.days) return row.city; cursor += row.days; }
    return cityPlan(trip)[0]?.city || '東京';
  }
  function canPlaceOnDay(place, trip, index) { return Boolean(place && (place.city || '東京')===dayCity(trip,index)); }
  function changedOccupiedDays(days, before, after) {
    return days.flatMap((items,i)=>items.length && dayCity(before,i)!==dayCity(after,i) ? [i] : []);
  }
  function cityHotel(trip, city) {
    if (trip?.hotels && typeof trip.hotels === 'object' && trip.hotels[city]) return {city, ...trip.hotels[city]};
    return city==='大阪'
      ? {city,hotelName:trip.osakaHotelName,hotelAddress:trip.osakaHotelAddress,hotelArea:trip.osakaHotelArea}
      : {city:'東京',hotelName:trip.hotelName,hotelAddress:trip.hotelAddress,hotelArea:trip.hotelArea};
  }
  function transferLink(trip, index, provider = 'google') {
    const plan = cityPlan(trip);
    const offset = Number.isInteger(index) ? index : plan.slice(0,-1).reduce((n,row)=>n+row.days,0);
    const from = dayCity(trip, Math.max(0, offset - 1)), to = dayCity(trip, offset);
    return from === to ? '' : directions(hotelDestination(cityHotel(trip,from)),hotelDestination(cityHotel(trip,to)),'transit',provider);
  }
  function extractMapPlaceQuery(value) {
    const raw = String(value || '').trim();
    if (!isAllowedMapUrl(raw)) return '';
    try {
      const url = new URL(raw);
      const q = url.searchParams.get('query') || url.searchParams.get('q') || url.searchParams.get('destination') || '';
      if (q && q.trim()) return q.trim();
      const placeMatch = /\/maps\/place\/([^/?#]+)/i.exec(url.pathname);
      if (placeMatch && placeMatch[1]) {
        return decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      }
      const naverMatch = /\/p\/search\/([^/?#]+)/i.exec(url.pathname);
      if (naverMatch && naverMatch[1]) {
        return decodeURIComponent(naverMatch[1]).trim();
      }
    } catch { return ''; }
    return '';
  }
  function hotelDestination(trip) {
    const addr = (trip?.hotelAddress || '').trim();
    const name = (trip?.hotelName || '').trim();
    const city = trip?.city || '東京';
    if (addr) {
      if (isAllowedMapUrl(addr)) {
        const extracted = extractMapPlaceQuery(addr);
        if (extracted) return extracted;
        if (name) return `${name} ${city}`;
        return '';
      }
      return addr;
    }
    if (name) {
      if (isAllowedMapUrl(name)) return extractMapPlaceQuery(name);
      return `${name} ${city}`;
    }
    return '';
  }
  function hotelDirectMapUrl(trip, provider = 'google') {
    for (const raw of [trip?.hotelAddress, trip?.hotelName]) {
      const v = String(raw || '').trim();
      if (!v) continue;
      if (provider === 'naver' ? isNaverMapUrl(v) : isAllowedMapUrl(v)) return v;
    }
    return '';
  }
  const HOTEL_AREA_HINTS = Object.freeze([
    ['新宿|shinjuku|歌舞伎町', '新宿'],
    ['上野|淺草|浅草|押上|藏前|御徒町|ueno|asakusa', '上野・淺草'],
    ['澀谷|涩谷|渋谷|原宿|表參道|代官山|shibuya|harajuku', '澀谷・原宿'],
    ['銀座|银座|東京站|东京站|丸之內|日本橋|大手町|ginza|tokyo station', '東京站・銀座'],
    ['池袋|ikebukuro', '池袋'],
    ['台場|舞濱|舞浜|迪士尼|豐洲|丰洲|odaiba|maihama', '台場・舞濱'],
    ['梅田|大阪站|中之島西|umeda|osaka station', '梅田・大阪站'],
    ['難波|难波|心齋橋|心斋桥|道頓堀|日本橋|namba|shinsaibashi', '難波・心齋橋'],
    ['天王寺|新世界|阿倍野|tennoji|abeno', '天王寺・新世界'],
    ['大阪城|京橋|中之島', '大阪城・中之島'],
    ['環球|环球|usj|大阪灣|櫻島', 'USJ・大阪灣'],
    ['博多|hakata', '博多站周邊'],
    ['天神|大名|tenjin', '天神・大名'],
    ['中洲|川端|nakasu', '中洲川端'],
    ['大濠|百道|momochi', '大濠・百道'],
    ['國際通|国际通|那霸|牧志|縣廳前|美榮橋|naha', '那霸國際通・單軌沿線'],
    ['瀨長島|糸滿|系滿', '南部・瀨長島・糸滿'],
    ['美國村|美国村|北谷|chatan', '中部・美國村・北谷'],
    ['恩納|恩纳|瀨良垣|onna', '恩納村・海濱渡假區'],
    ['名護|本部|美麗海|nago', '名護・本部・美麗海'],
    ['京都站|京都車站|八條口|kyoto station', '京都車站周邊'],
    ['四條|四条|河原町|烏丸|乌丸|三條|kawaramachi', '四條河原町・烏丸'],
    ['祇園|祇园|東山|东山|清水|gion', '祇園・東山'],
    ['嵐山|岚山|嵯峨野|arashiyama', '嵐山・嵯峨野'],
    ['二條|二条|丸太町', '二條・丸太町'],
    ['札幌站|札幌車站|大通|sapporo', '札幌車站・大通'],
    ['薄野|狸小路|susukino', '薄野・狸小路'],
    ['小樽|otaru', '小樽運河周邊'],
    ['函館|函馆|元町|hakodate', '函館車站・元町'],
    ['富良野|美瑛|furano', '富良野・美瑛'],
    ['登別|洞爺湖|洞爷湖|noboribetsu|toya', '登別・洞爺湖溫泉'],
    ['明洞|乙支路|忠武路|myeongdong', '明洞・乙支路'],
    ['弘大|延南洞|合井|新村|hongdae', '弘大・延南洞'],
    ['聖水|圣水|建大|seongsu', '聖水洞・建大'],
    ['江南|新沙|蠶室|蚕室|三成|gangnam', '江南・新沙・蠶室'],
    ['東大門|东大门|鐘路|钟路|安國|dongdaemun', '東大門・鐘路'],
    ['首爾站|首尔站|龍山|龙山|seoul station', '首爾站・龍山'],
    ['西面|seomyeon', '西面（交通樞紐）'],
    ['海雲台|海云台|冬柏|haeundae', '海雲台・冬柏'],
    ['廣安里|广安里|gwangalli', '廣安里海景'],
    ['南浦|札嘎其|nampo', '南浦洞・札嘎其'],
    ['釜山站|busan station', '釜山站周邊'],
    ['蓮洞|莲洞|濟州市|济州市|老衡|濟州機場', '濟州市區・蓮洞・機場'],
    ['涯月|挾才|aewol', '涯月・挾才（西濟州）'],
    ['咸德|城山|表善|seongsan', '咸德・城山（東濟州）'],
    ['中文|神話世界|jungmun', '中文觀光區（南濟州）'],
    ['西歸浦|西归浦|seogwipo', '西歸浦市區'],
    ['名驛|名古屋站|櫻通口|太閤通', '名古屋車站（名驛）'],
    ['榮|久屋大通|sakae', '榮・久屋大通'],
    ['大須|伏見|osu', '大須・伏見'],
    ['西口|一番町|國分町', '仙台車站西口・一番町'],
    ['東口', '仙台車站東口'],
    ['松島|松岛', '松島海岸'],
    ['青森站', '青森車站周邊'],
    ['弘前', '弘前車站・公園周邊'],
    ['奧入瀨|十和田', '奧入瀨・十和田湖'],
    ['八戶|青森屋', '八戶車站・中心街'],
    ['熊本站', '熊本車站周邊'],
    ['上下通|新市街|辛島町|熊本城', '上下通・辛島町・熊本城'],
    ['黑川溫泉|黑川温泉', '黑川溫泉']
  ]);
  function guessHotelArea(text, hotelAreas = [], popularHotels = []) {
    const raw = String(text || '').trim();
    if (!raw || !Array.isArray(hotelAreas) || !hotelAreas.length) return '';
    const norm = normalizeAiLookup(raw);
    for (const h of Array.isArray(popularHotels) ? popularHotels : []) {
      const hName = h?.zh || h?.name || '';
      if (!hName || !h?.area || !hotelAreas.includes(h.area)) continue;
      for (const field of [hName, h.en, h.local]) {
        if (!field) continue;
        const hn = normalizeAiLookup(field);
        if (hn && (norm === hn || norm.includes(hn) || (norm.length >= 4 && hn.includes(norm)))) return h.area;
      }
    }
    for (const area of hotelAreas) {
      if (area === '其他') continue;
      for (const token of area.split(/[・（()）]/)) {
        const t = token.trim();
        if (t.length >= 2 && norm.includes(normalizeAiLookup(t))) return area;
      }
    }
    const lower = raw.toLowerCase();
    for (const [pattern, targetArea] of HOTEL_AREA_HINTS) {
      if (!hotelAreas.includes(targetArea)) continue;
      if (new RegExp(pattern, 'i').test(lower)) return targetArea;
    }
    return '';
  }
  function searchPopularHotels(query, popularHotels = [], limit = 6) {
    const raw = String(query || '').trim();
    if (!raw || !Array.isArray(popularHotels) || !popularHotels.length) return [];
    const norm = normalizeAiLookup(raw);
    const lower = raw.toLowerCase();
    if (!norm) return [];
    const scored = [];
    for (const h of popularHotels) {
      const zh = String(h?.zh || h?.name || '').trim();
      const en = String(h?.en || '').trim();
      const local = String(h?.local || '').trim();
      const area = String(h?.area || '').trim();
      if (!zh) continue;
      const nZh = normalizeAiLookup(zh), nEn = normalizeAiLookup(en), nLocal = normalizeAiLookup(local), nArea = normalizeAiLookup(area);
      let rank = 0;
      if (nZh === norm || nEn === norm || nLocal === norm) rank = 100;
      else if (nZh.startsWith(norm) || nEn.startsWith(norm) || nLocal.startsWith(norm)) rank = 80;
      else if (nZh.includes(norm) || nEn.includes(norm) || nLocal.includes(norm) || en.toLowerCase().includes(lower) || local.toLowerCase().includes(lower)) rank = 60;
      else if (nArea.includes(norm)) rank = 35;
      if (rank > 0) scored.push({zh, en, local, area, _rank: rank});
    }
    scored.sort((a, b) => b._rank - a._rank);
    return scored.slice(0, limit).map(({zh, en, local, area}) => ({zh, en, local, area}));
  }
  function parseAiTripMeta(searchOrUrl, primaryCityName, hotelAreas = [], popularHotels = []) {
    let params;
    try {
      const s = String(searchOrUrl || '').trim();
      if (!s) return null;
      if (/^https?:\/\//i.test(s)) params = new URL(s).searchParams;
      else params = new URLSearchParams(s.startsWith('?') ? s.slice(1) : s);
    } catch { return null; }
    const hotelName = cleanAiText(params.get('h') || params.get('hotel') || '', 80);
    const rawArea = cleanAiText(params.get('ha') || params.get('area') || '', 40);
    const hotelAddress = cleanAiText(params.get('haddr') || '', 160);
    const apRaw = cleanAiText(params.get('ap') || params.get('airport') || '', 10).toUpperCase();
    const arrivalAirport = /^[A-Z]{3}$/.test(apRaw) ? apRaw : '';
    const hotelArea = (hotelAreas.includes(rawArea) ? rawArea : '') || guessHotelArea(`${rawArea} ${hotelName} ${hotelAddress}`, hotelAreas, popularHotels);
    if (!hotelName && !hotelArea && !hotelAddress && !arrivalAirport) return null;
    return {city: primaryCityName || '', hotelName, hotelAddress, hotelArea, arrivalAirport};
  }
  function lateReturn(items, byId, trip, hasNightSuggestion, provider = 'google', allowedAreas = null) {
    const areas = Array.isArray(allowedAreas) && allowedAreas.length ? allowedAreas : (trip.city==='大阪' ? OSAKA_HOTEL_AREAS : HOTEL_AREAS);
    if (!areas.includes(trip.hotelArea)) return null;
    const stops = items.filter(item => !isMeal(item)).filter(item => isCustom(item) || byId.get(item.id));
    const hasNight = stops.some(item => {
      const place = byId.get(item.id);
      return place && (place.evening_activity || place.tags?.includes('夜景・展望台'));
    });
    if (!hasNightSuggestion && !hasNight) return null;
    const dest = hotelDestination(trip);
    const url = dest
      ? directions(stops.length ? stopQuery(stops.at(-1), byId, trip.city) : '', dest, 'transit', provider)
      : hotelDirectMapUrl(trip, provider);
    return {area:trip.hotelArea, url};
  }
  function daySchedule(items, flights, options = {}) {
    const arrival = flights.find(f=>f.type==='arrival' && f.clearance);
    const clearance = arrival?.clearance;
    const clock = value => {
      const match = /(?:T|^)(\d\d):(\d\d)$/.exec(value || '');
      return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
    };
    const overnight = clearance && clearance.slice(0,10)!==arrival.time.slice(0,10);
    const transferStart = validTime(options.transferArrival);
    const start = clearance ? clock(clearance) + (overnight ? 1440 : 0) : transferStart ? clock(transferStart) : 540;
    const suggestions = [];
    const warnings = dayWarnings(flights,0);
    if (overnight || warnings.includes('early-departure') || (clearance && clock(clearance) >= 1200)) return {start,suggestions};
    const pending = new Set(['lunch','dinner'].filter(kind=>!items.some(item=>item.meal===kind)));
    if (clearance && clock(clearance) >= 900) pending.delete('lunch');
    let minutes = start, dinnerFinished = false, nightSuggested = false;
    const conflicts = [];
    for (let index=0; index<=items.length && minutes<1440; index++) {
      // Only offer meals at their natural boundary; late arrivals never get an auto lunch.
      if (minutes>=690 && minutes<1080 && pending.delete('lunch')) suggestions.push({kind:'lunch',index,minutes});
      if (minutes>=1080 && pending.delete('dinner')) suggestions.push({kind:'dinner',index,minutes});
      if (dinnerFinished && minutes>=1170 && !nightSuggested && !warnings.includes('rest')) {
        suggestions.push({kind:'night',index,minutes});
        nightSuggested = true;
      }
      if (index===items.length) break;
      const fixed = validTime(items[index].fixedTime);
      if (fixed) {
        const target = clock(fixed);
        if (minutes > target) conflicts.push({id:items[index].id || '',name:items[index].name || '',fixedTime:fixed,lateBy:minutes-target});
        else minutes = target;
      }
      minutes += items[index].mins;
      if (items[index].meal==='dinner') dinnerFinished = true;
    }
    return conflicts.length ? {start,suggestions,conflicts} : {start,suggestions};
  }
  function sanitizeCustomStop(item, fallbackIndex) {
    const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 80) : '';
    if (!name) return null;
    const rawId = typeof item?.id === 'string' && /^custom-[a-z0-9_-]{1,40}$/i.test(item.id) ? item.id : `custom-${fallbackIndex}`;
    const area = typeof item?.area === 'string' ? item.area.trim().slice(0, 60) : '';
    const note = typeof item?.note === 'string' ? item.note.trim().slice(0, 200) : '';
    const mapQuery = typeof item?.map_query === 'string' ? item.map_query.trim().slice(0, 240) : '';
    const fixedTime = validTime(item?.fixedTime);
    return {custom:true, id:rawId, name, area, note, map_query:mapQuery, ...(fixedTime ? {fixedTime} : {}), mins:validMinutes(item?.mins, 60)};
  }
  const isPlainObject = value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  };
  function restoreState(raw, places) {
    const valid = new Map(places.map(p => [p.id, p]));
    const source = isPlainObject(raw?.trip) ? raw.trip : {};
    const value = (k, max = Infinity) => typeof source[k] === 'string' ? source[k].trim().slice(0, max) : '';
    const airport = k => value(k).match(/\b[A-Z]{3}\b/)?.[0] || '';
    const trip = {
      start:value('start'), end:value('end'), people:value('people',40) || '2 位旅人',
      arrivalAirport:airport('arrivalAirport'), departureAirport:airport('departureAirport'),
      landing:addMinutes(value('landing') || value('arrival'), 0), departure:addMinutes(value('departure'), 0),
      flightOut:value('flightOut',32), flightBack:value('flightBack',32), hotelName:value('hotelName',80), hotelAddress:value('hotelAddress',160),
      hotelArea:HOTEL_AREAS.includes(value('hotelArea',40)) ? value('hotelArea',40) : '',
      tokyoDays:value('tokyoDays'),osakaDays:value('osakaDays'),osakaHotelName:value('osakaHotelName',80),osakaHotelAddress:value('osakaHotelAddress',160),
      osakaHotelArea:OSAKA_HOTEL_AREAS.includes(value('osakaHotelArea',40)) ? value('osakaHotelArea',40) : '',
      cityOrder:value('cityOrder') === 'osaka-first' ? 'osaka-first' : 'tokyo-first', transferArrival:validTime(value('transferArrival')),
      cityPlan: [], hotels: Object.create(null)
    };
    const rawPlan = Array.isArray(source.cityPlan) ? source.cityPlan : [];
    const allowedCities = new Set([...places.map(p => p.city).filter(Boolean), '東京', '大阪', '福岡', '沖繩']);
    if (isPlainObject(source.hotels)) {
      for (const city of Object.keys(source.hotels)) {
        if (!allowedCities.has(city) || ['__proto__','constructor','prototype'].includes(city)) continue;
        const hotel = source.hotels[city];
        if (!isPlainObject(hotel)) continue;
        const cleaned = Object.create(null);
        if (typeof hotel.hotelName === 'string') cleaned.hotelName = hotel.hotelName.trim().slice(0,80);
        if (typeof hotel.hotelAddress === 'string') cleaned.hotelAddress = hotel.hotelAddress.trim().slice(0,160);
        if (typeof hotel.hotelArea === 'string') cleaned.hotelArea = hotel.hotelArea.trim().slice(0,40);
        if (Object.keys(cleaned).length) trip.hotels[city] = cleaned;
      }
    }
    trip.cityPlan = rawPlan.flatMap(row => {
      const city = typeof row?.city === 'string' ? row.city.trim() : '';
      const days = Number(row?.days);
      return allowedCities.has(city) && Number.isInteger(days) && days > 0 ? [{city,days}] : [];
    });
    let customSeq = 1;
    let days = (Array.isArray(raw?.days) ? raw.days : []).slice(0, MAX_DAYS).map(day => {
      const seen = new Set();
      const meals = new Set();
      return (Array.isArray(day) ? day : []).flatMap(item => {
        if (isMeal(item)) {
          if (meals.has(item.meal)) return [];
          meals.add(item.meal);
          return [{meal:item.meal, mins:validMinutes(item.mins,MEALS[item.meal].mins)}];
        }
        if (item?.custom === true) {
          const custom = sanitizeCustomStop(item, customSeq++);
          if (!custom || seen.has(custom.id)) return [];
          seen.add(custom.id);
          return [custom];
        }
        if (item?.id === 't3' && item.custom !== true) {
          const id = 'custom-legacy-t3';
          if (seen.has(id)) return [];
          seen.add(id);
          return [{custom:true, id, name:'代官山', area:'代官山', note:'', map_query:'代官山 東京', mins:validMinutes(item.mins,150)}];
        }
        const p = valid.get(item?.id) || valid.get(LEGACY_IDS[item?.id]);
        if (!p || seen.has(p.id)) return [];
        seen.add(p.id);
        const fixedTime=validTime(item?.fixedTime);
        return [{id:p.id, mins:validMinutes(item.mins,p.stay_minutes), ...(fixedTime ? {fixedTime} : {})}];
      }).slice(0, MAX_STOPS_PER_DAY);
    });
    if (!days.length) days = [[]];
    const count = dateCount(trip.start, trip.end);
    if (count >= 1 && count <= MAX_DAYS) days = reconcileDays(days, count) || days;
    if (trip.cityPlan.length) {
      const total = trip.cityPlan.reduce((n,row)=>n+row.days,0);
      if (total !== days.length) trip.cityPlan = [{city: trip.cityPlan[0].city, days:days.length}];
    } else if (!validSplit(trip.tokyoDays,trip.osakaDays,days.length)) {
      trip.tokyoDays=String(days.length); trip.osakaDays='0';
    }
    if (!trip.cityPlan.length) trip.cityPlan = cityPlan(trip);
    days = days.map((items,i)=>items.filter(item=>isMeal(item)||isCustom(item)||canPlaceOnDay(valid.get(item.id),trip,i)));
    const saved = [...new Set((Array.isArray(raw?.saved) ? raw.saved : []).filter(id=>typeof id==='string' && valid.has(id)))].slice(0, MAX_SAVED);
    return {trip, days, saved, day:Math.max(0, Math.min(days.length - 1, Number.isInteger(raw?.day) ? raw.day : 0))};
  }
  function compactState(state, options = {}) {
    const includeFlights = Boolean(options.includeFlights || options.includeFlightInfo);
    const includeHotels = Boolean(options.includeHotels || options.includeHotelInfo);
    const includeNotes = Boolean(options.includeNotes || options.includeCustomNotes);
    const trip = {};
    for (const [k, v] of Object.entries(state?.trip || {})) {
      const flight = ['arrivalAirport','departureAirport','landing','departure','flightOut','flightBack'].includes(k);
      const hotel = ['hotelName','hotelAddress','hotelArea','osakaHotelName','osakaHotelAddress','osakaHotelArea','hotels'].includes(k);
      if (k === 'cityPlan' && Array.isArray(v)) trip[k] = v;
      else if (k === 'hotels' && includeHotels && v && typeof v === 'object') trip[k] = v;
      else if (typeof v === 'string' && v.trim() && !(k === 'people' && v === '2 位旅人') && (!flight || includeFlights) && (!hotel || includeHotels)) trip[k] = v.trim();
    }
    const days = (state?.days || [[]]).map(day => day.map(item => {
      if (isMeal(item)) return {meal:item.meal, mins:item.mins};
      if (isCustom(item)) {
        const out = {custom:true, id:item.id, name:item.name, mins:item.mins};
        if (item.area) out.area = item.area;
        if (item.note && includeNotes) out.note = item.note;
        if (item.map_query) out.map_query = item.map_query;
        if (item.fixedTime) out.fixedTime = item.fixedTime;
        return out;
      }
      return {id:item.id, mins:item.mins, ...(item.fixedTime ? {fixedTime:item.fixedTime} : {})};
    }));
    return {v:1, trip, days, saved:Array.isArray(state?.saved) ? state.saved : [], day:state?.day || 0};
  }
  function encodeShare(state, options) {
    const json = JSON.stringify(compactState(state,options));
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeShare(token) {
    if (typeof token !== 'string' || !token.trim() || token.length > MAX_SHARE_LEN) return null;
    try {
      const normalized = token.trim().replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  function summarizeState(state) {
    const days = state?.days || [];
    let stops = 0, customStops = 0, meals = 0;
    for (const day of days) {
      for (const item of day) {
        if (isMeal(item)) meals += 1;
        else if (isCustom(item)) { stops += 1; customStops += 1; }
        else stops += 1;
      }
    }
    return {dayCount: days.length, stops, customStops, meals};
  }
  function hasUserData(state) {
    const summary = summarizeState(state);
    if (summary.stops > 0 || summary.meals > 0) return true;
    const trip = state?.trip || {};
    return Object.entries(trip).some(([k, v]) => !['tokyoDays','osakaDays','cityOrder','cityPlan','hotels'].includes(k) && Boolean(v) && !(k === 'people' && v === '2 位旅人'));
  }
  function removeDay(state, dayIndex) {
    const days = Array.isArray(state?.days) ? state.days : [];
    if (days.length <= 1 || !Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days.length) return null;
    const removed = days[dayIndex] || [];
    const nextDays = days.filter((_, i) => i !== dayIndex);
    const plan = cityPlan(state.trip || {}).map(row => ({...row}));
    const nextPlan = [];
    let cursor = 0;
    for (const row of plan) {
      const end = cursor + row.days;
      const kept = (dayIndex >= cursor && dayIndex < end) ? row.days - 1 : row.days;
      cursor = end;
      if (kept <= 0) continue;
      if (nextPlan.length && nextPlan[nextPlan.length - 1].city === row.city) {
        nextPlan[nextPlan.length - 1].days += kept;
      } else {
        nextPlan.push({city: row.city, days: kept});
      }
    }
    const totalPlanDays = nextPlan.reduce((n, r) => n + r.days, 0);
    if (!nextPlan.length || totalPlanDays !== nextDays.length) {
      const fallbackCity = dayCity(state.trip || {}, Math.min(dayIndex, nextDays.length - 1));
      nextPlan.length = 0;
      nextPlan.push({city: fallbackCity, days: nextDays.length});
    }
    const nextTrip = {...(state.trip || {}), cityPlan: nextPlan};
    const count = dateCount(nextTrip.start, nextTrip.end);
    if (count && count >= 2 && nextTrip.start) {
      nextTrip.end = dateAt(nextTrip.start, nextDays.length - 1);
    }
    const displacedIds = removed.filter(item => !isMeal(item) && !isCustom(item) && item?.id).map(item => item.id);
    const nextDay = Math.max(0, Math.min(nextDays.length - 1, state.day > dayIndex ? state.day - 1 : state.day));
    return {
      state: {...state, trip: nextTrip, days: nextDays, day: nextDay},
      removed,
      displacedIds
    };
  }
  function buildDayRouteAction(items, byId, city = '東京', provider = 'google') {
    const stops = (Array.isArray(items) ? items : []).filter(item => !isMeal(item) && (isCustom(item) || byId?.get(item?.id)));
    if (stops.length < 2) return null;
    const queries = stops.map(item => stopQuery(item, byId, city)).filter(Boolean);
    if (queries.length < 2) return null;
    if (provider === 'naver') {
      const lines = stops.map((item, idx) => {
        const name = isCustom(item) ? item.name : (byId?.get(item.id)?.name_zh_hant || item.id);
        const q = naverQuery(stopQuery(item, byId, city));
        return `${idx + 1}. ${name}：${q}`;
      });
      return {
        type: 'copy',
        count: stops.length,
        label: `📋 複製本日 ${stops.length} 站韓文（貼 Naver Map）`,
        text: `【${city}本日路線｜Naver Map 搜尋】\n${lines.join('\n')}`
      };
    }
    const capped = queries.slice(0, 9);
    const origin = capped[0];
    const destination = capped[capped.length - 1];
    const waypoints = capped.slice(1, -1);
    const params = new URLSearchParams({ api: '1', origin, destination, travelmode: 'transit' });
    if (waypoints.length) params.set('waypoints', waypoints.join('|'));
    return {
      type: 'link',
      count: capped.length,
      label: `🗺️ Google Maps 整日路線（${capped.length} 站）`,
      url: `https://www.google.com/maps/dir/?${params.toString()}`
    };
  }
  const KR_CITIES = new Set(['首爾', '釜山', '濟州']);
  function tripRegionCode(state, byId) {
    const cities = new Set();
    for (const row of cityPlan(state?.trip || {})) {
      if (row?.city) cities.add(row.city);
    }
    for (const day of state?.days || []) {
      for (const item of Array.isArray(day) ? day : []) {
        if (isMeal(item) || isCustom(item)) continue;
        const p = byId?.get(item?.id);
        if (p?.city) cities.add(p.city);
      }
    }
    let hasKr = false, hasJp = false;
    for (const city of cities) {
      if (KR_CITIES.has(city)) hasKr = true;
      else hasJp = true;
    }
    if (hasKr && hasJp) return 'jpkr';
    if (hasKr) return 'korea';
    return 'japan';
  }
  function validateBackupPayload(raw, places) {
    if (!isPlainObject(raw)) {
      return {ok:false, error:'備份檔結構無效（必須為 JSON 物件），已取消匯入。', warnings:[]};
    }
    if (raw.v !== undefined && raw.v !== 1) {
      return {ok:false, error:`不支援的備份檔版本（v:${String(raw.v)}），已取消匯入。`, warnings:[]};
    }
    if (raw.trip === undefined && raw.days === undefined && raw.saved === undefined) {
      return {ok:false, error:'這個檔案不是有效的 Easy to Go 行程備份，已取消匯入。', warnings:[]};
    }
    if (raw.trip !== undefined && !isPlainObject(raw.trip)) {
      return {ok:false, error:'備份檔的 trip 欄位格式錯誤，已取消匯入。', warnings:[]};
    }
    if (raw.days !== undefined && (!Array.isArray(raw.days) || raw.days.some(day => !Array.isArray(day)))) {
      return {ok:false, error:'備份檔的 days 欄位格式錯誤，已取消匯入。', warnings:[]};
    }
    if (raw.saved !== undefined && !Array.isArray(raw.saved)) {
      return {ok:false, error:'備份檔的 saved 欄位格式錯誤，已取消匯入。', warnings:[]};
    }
    const valid = new Map((places || []).map(p => [p.id, p]));
    const warnings = [];
    const rawDays = Array.isArray(raw.days) ? raw.days : [];
    if (rawDays.length > MAX_DAYS) {
      warnings.push(`備份原含 ${rawDays.length} 天，已依上限截為 ${MAX_DAYS} 天。`);
    }
    let droppedStops = 0;
    rawDays.slice(0, MAX_DAYS).forEach((day, dayIdx) => {
      const seen = new Set();
      const meals = new Set();
      let validCount = 0;
      let customSeq = 1;
      for (const item of day) {
        if (isMeal(item)) {
          if (meals.has(item.meal)) { droppedStops++; continue; }
          meals.add(item.meal); validCount++; continue;
        }
        if (item?.custom === true) {
          const custom = sanitizeCustomStop(item, customSeq++);
          if (!custom || seen.has(custom.id)) { droppedStops++; continue; }
          seen.add(custom.id); validCount++; continue;
        }
        if (item?.id === 't3' && item.custom !== true) {
          if (seen.has('custom-legacy-t3')) { droppedStops++; continue; }
          seen.add('custom-legacy-t3'); validCount++; continue;
        }
        const p = valid.get(item?.id) || valid.get(LEGACY_IDS[item?.id]);
        if (!p || seen.has(p.id)) { droppedStops++; continue; }
        seen.add(p.id); validCount++;
      }
      if (validCount > MAX_STOPS_PER_DAY) {
        warnings.push(`第 ${dayIdx + 1} 天原有 ${validCount} 個項目，已依單日上限保留前 ${MAX_STOPS_PER_DAY} 個。`);
      }
    });
    const state = restoreState(raw, places || []);
    const restoredStopTotal = state.days.reduce((n, d) => n + d.length, 0);
    const expectedKept = rawDays.slice(0, MAX_DAYS).reduce((n, day) => {
      const seen = new Set(), meals = new Set();
      let kept = 0, customSeq = 1;
      for (const item of day) {
        if (isMeal(item)) { if (!meals.has(item.meal)) { meals.add(item.meal); kept++; } continue; }
        if (item?.custom === true) { const c = sanitizeCustomStop(item, customSeq++); if (c && !seen.has(c.id)) { seen.add(c.id); kept++; } continue; }
        if (item?.id === 't3' && item.custom !== true) { if (!seen.has('custom-legacy-t3')) { seen.add('custom-legacy-t3'); kept++; } continue; }
        const p = valid.get(item?.id) || valid.get(LEGACY_IDS[item?.id]);
        if (p && !seen.has(p.id)) { seen.add(p.id); kept++; }
      }
      return n + Math.min(kept, MAX_STOPS_PER_DAY);
    }, 0);
    const cityMismatchDropped = Math.max(0, expectedKept - restoredStopTotal);
    const totalDropped = droppedStops + cityMismatchDropped;
    if (totalDropped > 0) {
      warnings.push(`略過 ${totalDropped} 筆無效、重複或與當日城市不符的項目。`);
    }
    if (Array.isArray(raw.saved)) {
      const uniqueValidSaved = [...new Set(raw.saved.filter(id => typeof id === 'string' && valid.has(id)))];
      if (uniqueValidSaved.length > MAX_SAVED) {
        warnings.push(`收藏原有 ${uniqueValidSaved.length} 筆，已依上限保留前 ${MAX_SAVED} 筆。`);
      }
      const droppedSaved = raw.saved.length - uniqueValidSaved.length;
      if (droppedSaved > 0) {
        warnings.push(`略過 ${droppedSaved} 筆無效或重複的收藏項目。`);
      }
    }
    if (!hasUserData(state) && state.saved.length === 0) {
      return {ok:false, error:'備份檔沒有可匯入的行程或收藏資料，已取消匯入（原行程未受影響）。', warnings};
    }
    return {ok:true, state, warnings};
  }
  function formatItineraryText(state, byId, options = {}) {
    const includeFlights = Boolean(options.includeFlights || options.includeFlightInfo);
    const includeHotels = Boolean(options.includeHotels || options.includeHotelInfo);
    const includeNotes = Boolean(options.includeNotes || options.includeCustomNotes);
    const tr = state?.trip || {};
    const region = tripRegionCode(state, byId);
    const regionTitle = region === 'korea' ? '韓國自由行行程' : region === 'jpkr' ? '日韓自由行行程' : '日本自由行行程';
    const lines = [`【Easy to Go｜${regionTitle}】`];
    const count = dateCount(tr.start, tr.end);
    if (count) lines.push(`日期：${tr.start} ～ ${tr.end}（${count} 天） · ${tr.people || '2 位旅人'}`);
    else lines.push(`天數：共 ${state.days.length} 天 · ${tr.people || '2 位旅人'}`);
    if (includeFlights && (tr.flightOut || tr.landing)) {
      lines.push(`去程：${[AIRPORTS[tr.arrivalAirport]?.label, tr.flightOut, tr.landing ? tr.landing.replace('T', ' ') : ''].filter(Boolean).join(' · ')}`);
    }
    if (includeFlights && (tr.flightBack || tr.departure)) {
      lines.push(`回程：${[AIRPORTS[tr.departureAirport]?.label, tr.flightBack, tr.departure ? tr.departure.replace('T', ' ') : ''].filter(Boolean).join(' · ')}`);
    }
    for (const city of [...new Set(cityPlan(tr).map(row=>row.city))]) {
      if (!includeHotels) continue;
      const h=cityHotel(tr,city), fields=[h.hotelName,h.hotelArea,h.hotelAddress].filter(Boolean);
      if(fields.length) lines.push(`${city}住宿：${fields.join(' · ')}`);
    }
    state.days.forEach((items, i) => {
      const date = count ? dateAt(tr.start, i) : '';
      const totals = durations(items);
      lines.push('');
      lines.push(`第 ${i + 1} 天 · ${dayCity(tr,i)}${date ? `（${date}）` : ''}｜地點 ${totals.places} 分${totals.meals ? ` · 用餐 ${totals.meals} 分` : ''}`);
      if (!items.length) {
        lines.push('  （尚未安排）');
        return;
      }
      items.forEach((item, idx) => {
        if (isMeal(item)) {
          lines.push(`  ${idx + 1}. ${MEALS[item.meal].label}（${item.mins} 分）`);
          return;
        }
        if (isCustom(item)) {
          const extra = [item.area, includeNotes ? item.note : ''].filter(Boolean).join(' · ');
          lines.push(`  ${idx + 1}. [自訂] ${item.name}（${item.mins} 分）${extra ? ` - ${extra}` : ''}`);
          return;
        }
        const p = byId?.get(item.id);
        if (p) lines.push(`  ${idx + 1}. ${p.name_zh_hant}（${p.area} · ${item.mins} 分）`);
      });
    });
    return lines.join('\n');
  }
  const AI_CONTROL_RE = /[\u0000-\u001F\u007F]/g;
  const AI_HTML_TAG_RE = /<[^>]*>/g;
  const AI_MAX_TOKEN_LEN = 80;
  const AI_SIMP_MAP = Object.freeze({
    '浅':'淺','涩':'澀','顿':'頓','斋':'齋','铁':'鐵','丰':'豐','筑':'築','场':'場','横':'橫','阁':'閣',
    '游':'遊','园':'園','体':'體','万':'萬','广':'廣','乐':'樂','厅':'廳','国':'國','台':'臺','茑':'蔦',
    '东':'東','门':'門','岛':'島','桥':'橋','馆':'館','湾':'灣','宫':'宮','绳':'繩','冈':'岡','尔':'爾',
    '济':'濟','车':'車','风':'風','点':'點','买':'買','面':'麵','烧':'燒','药':'藥','妆':'妝','甜':'甜',
    '环':'環','银':'銀','叶':'葉','树':'樹','参':'參','泽':'澤','宫':'宮','仓':'倉','滨':'濱','户':'戶',
    '涩':'澀','渋谷':'澀谷'
  });
  const AI_PLACE_ALIASES = Object.freeze({
    '雷門':'tokyo-01','淺草':'tokyo-01','淺草寺':'tokyo-01','淺草雷門':'tokyo-01','仲見世通':'tokyo-02','晴空塔':'tokyo-06',
    '東京晴空塔':'tokyo-06','上野':'tokyo-08','上野公園':'tokyo-08','阿美橫丁':'tokyo-12','阿美橫商店街':'tokyo-12','阿美橫':'tokyo-12',
    '明治神宮':'tokyo-15','原宿':'tokyo-16','竹下通':'tokyo-16','表參道':'tokyo-17','shibuyasky':'tokyo-18','澀谷sky':'tokyo-18',
    '澀谷':'tokyo-19','澀谷十字路口':'tokyo-19','新宿御苑':'tokyo-22','東京都廳':'tokyo-23','東京都廳舍':'tokyo-23','都廳展望台':'tokyo-23',
    '哈利波特影城':'tokyo-25','東京車站':'tokyo-27','東京站':'tokyo-27','銀座':'tokyo-29','銀座six':'tokyo-29','築地':'tokyo-31',
    '築地市場':'tokyo-31','築地場外市場':'tokyo-31','秋葉原':'tokyo-32','東京鐵塔':'tokyo-34','麻布台':'tokyo-36','麻布台之丘':'tokyo-36',
    '下北澤':'tokyo-46','中目黑':'tokyo-47','吉卜力美術館':'tokyo-49','代官山蔦屋書店':'tokyo-56','迪士尼':'tokyo-44',
    '梅田':'osaka-01','梅田藍天大廈':'osaka-01','難波':'osaka-11','道頓堀':'osaka-11','心齋橋':'osaka-12','黑門':'osaka-13','黑門市場':'osaka-13',
    '難波八阪神社':'osaka-15','通天閣':'osaka-21','阿倍野':'osaka-22','大阪城':'osaka-32','大阪城天守閣':'osaka-32','環球影城':'osaka-51',
    '日本環球影城':'osaka-51','usj':'osaka-51','海遊館':'osaka-53',
    '清水寺':'kyoto-01','伏見稻荷大社':'kyoto-02','伏見稻荷':'kyoto-02','八坂神社':'kyoto-05','祇園':'kyoto-05','金閣寺':'kyoto-08','嵐山':'kyoto-12','錦市場':'kyoto-15',
    '太宰府':'fukuoka-30','大濠公園':'fukuoka-22','博多運河城':'fukuoka-03','門司港':'fukuoka-35',
    '美麗海水族館':'okinawa-01','美國村':'okinawa-05','國際通':'okinawa-02','玉泉洞':'okinawa-18','瀨長島':'okinawa-07',
    '小樽運河':'hokkaido-12','白色戀人':'hokkaido-09','函館山':'hokkaido-23','登別地獄谷':'hokkaido-38','北海道神宮':'hokkaido-06',
    '名古屋城':'nagoya-01','大須商店街':'nagoya-05','吉卜力公園':'nagoya-26','松島':'sendai-15','仙台朝市':'sendai-05',
    '熊本城':'kumamoto-01','阿蘇火山':'kumamoto-20','奧入瀨溪流':'aomori-16','弘前城':'aomori-10',
    '景福宮':'seoul-01','北村':'seoul-02','北村韓屋村':'seoul-02','廣藏市場':'seoul-08','明洞':'seoul-09','南山首爾塔':'seoul-10','弘大':'seoul-15','聖水洞':'seoul-19','愛寶樂園':'seoul-43',
    '海雲台':'busan-01','廣安里':'busan-08','甘川洞':'busan-22','札嘎其':'busan-26','城山日出峰':'jeju-01','牛島':'jeju-05'
  });

  function normalizeAiLookup(value) {
    let text = String(value || '').normalize('NFKC').toLowerCase();
    text = text.replace(/渋谷/g, '澀谷');
    let out = '';
    for (const ch of text) out += AI_SIMP_MAP[ch] || ch;
    return out.replace(/[\s\-_/·・,.，。、()（）\[\]【】'\"：:]+/g, '');
  }
  function cleanAiText(input, maxLen = AI_MAX_TOKEN_LEN) {
    if (typeof input !== 'string') return '';
    return input
      .replace(AI_HTML_TAG_RE, '')
      .replace(AI_CONTROL_RE, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }
  function safeDecodeAiParam(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (!trimmed.includes('%')) return trimmed;
    try {
      return decodeURIComponent(trimmed.replace(/\+/g, ' '));
    } catch {
      return trimmed;
    }
  }
  function buildAiCustomStop(name, index) {
    return sanitizeCustomStop({
      custom: true,
      id: `custom-ai-${index}`,
      name,
      area: '',
      note: '由 AI 規劃推薦加入',
      map_query: '',
      mins: 60
    }, index);
  }
  function detectAiCityIds(rawParam, cities = []) {
    const decoded = safeDecodeAiParam(rawParam);
    if (!decoded) return [];
    const validIds = new Set((Array.isArray(cities) ? cities : []).map(c => (typeof c === 'string' ? c : c?.id)).filter(Boolean).map(s => String(s).toLowerCase()));
    const found = new Set();
    for (const seg of decoded.split(/[|~;]/)) {
      const s = seg.trim();
      if (!s) continue;
      const colonIdx = s.indexOf(':');
      let stopsText = s;
      if (colonIdx > 0) {
        const prefix = cleanAiText(s.slice(0, colonIdx), 32).toLowerCase();
        if (prefix !== 'custom' && /^[a-z0-9_-]+$/.test(prefix) && (!validIds.size || validIds.has(prefix))) {
          found.add(prefix);
          stopsText = s.slice(colonIdx + 1);
        }
      }
      for (const tok of stopsText.split(',')) {
        const cleaned = cleanAiText(tok, AI_MAX_TOKEN_LEN).toLowerCase();
        if (!cleaned || cleaned.startsWith('custom:')) continue;
        const m = /^([a-z0-9_-]+)-\d+$/i.exec(cleaned);
        if (m && (!validIds.size || validIds.has(m[1]))) found.add(m[1]);
      }
    }
    return [...found];
  }
  function parseAiPlanParam(rawParam, places = [], cities = []) {
    const decoded = safeDecodeAiParam(rawParam);
    if (!decoded) return null;
    const cityNameById = new Map();
    const cityIdByName = new Map();
    for (const c of Array.isArray(cities) ? cities : []) {
      if (!c) continue;
      const cid = String(typeof c === 'string' ? c : (c.id || '')).trim().toLowerCase();
      if (!cid) continue;
      const cname = String(typeof c === 'string' ? c : (c.name_zh_hant || c.name || cid)).trim();
      cityNameById.set(cid, cname);
      cityIdByName.set(cname, cid);
    }
    const validCitySet = new Set(cityNameById.keys());
    const placeMap = new Map();
    const placeCityIdMap = new Map();
    const placeNameMap = new Map();
    const registerName = (key, place) => {
      if (!key || key.length < 2) return;
      const list = placeNameMap.get(key) || [];
      if (!list.some(x => x.id === place.id)) list.push(place);
      placeNameMap.set(key, list);
    };
    for (const p of Array.isArray(places) ? places : []) {
      if (!p || !p.id) continue;
      const pid = String(p.id).trim();
      const key = pid.toLowerCase();
      placeMap.set(key, p);
      const inferredCid = cityIdByName.get(p.city) || String(p.city_id || pid.split('-')[0] || '').trim().toLowerCase();
      if (inferredCid) placeCityIdMap.set(key, inferredCid);
      const rawName = String(p.name_zh_hant || '').trim();
      if (rawName) {
        registerName(normalizeAiLookup(rawName), p);
        const stripped = rawName.replace(/\s*[（(][^）)]*[）)]/g, '').trim();
        if (stripped) registerName(normalizeAiLookup(stripped), p);
        const parenMatch = /[（(]([^）)]+)[）)]/.exec(rawName);
        if (parenMatch && parenMatch[1].trim().length >= 3) registerName(normalizeAiLookup(parenMatch[1]), p);
      }
      if (p.map_query && String(p.map_query).trim().length >= 3) {
        registerName(normalizeAiLookup(p.map_query), p);
      }
    }
    const resolvePlaceByName = (rawName, preferredCityId) => {
      const key = normalizeAiLookup(rawName);
      if (!key || key.length < 2) return null;
      const aliasId = AI_PLACE_ALIASES[key];
      if (aliasId && placeMap.has(aliasId)) {
        const aliased = placeMap.get(aliasId);
        if (!preferredCityId || placeCityIdMap.get(aliasId) === preferredCityId) return aliased;
      }
      const candidates = placeNameMap.get(key);
      if (candidates && candidates.length) {
        if (preferredCityId) {
          const sameCity = candidates.find(c => placeCityIdMap.get(c.id.toLowerCase()) === preferredCityId);
          if (sameCity) return sameCity;
        }
        return candidates[0];
      }
      if (key.length >= 3) {
        const strippedKey = key.replace(/(?:商店街|展望台|展望室|車站|市場|公園|大樓|大廈|神社|寺廟|美術館|博物館|樂園|園區)$/, '');
        let best = null, bestScore = 0;
        for (const [candKey, list] of placeNameMap.entries()) {
          if (candKey.length < 3) continue;
          const match = candKey.includes(key) || key.includes(candKey) || (strippedKey.length >= 3 && (candKey.includes(strippedKey) || strippedKey.includes(candKey)));
          if (!match) continue;
          for (const c of list) {
            const sameCity = preferredCityId && placeCityIdMap.get(c.id.toLowerCase()) === preferredCityId;
            if (preferredCityId && !sameCity) continue;
            const overlap = Math.min(key.length, candKey.length) / Math.max(key.length, candKey.length);
            const score = overlap + (sameCity ? 1 : 0);
            if (score > bestScore) { bestScore = score; best = c; }
          }
        }
        if (best && bestScore >= 1.45) return best;
      }
      return null;
    };
    const inferCityId = tokenLower => {
      if (placeCityIdMap.has(tokenLower)) return placeCityIdMap.get(tokenLower);
      const prefix = tokenLower.split('-')[0];
      if (prefix && (!validCitySet.size || validCitySet.has(prefix))) return prefix;
      return '';
    };
    const rawSegments = decoded.split(/[|~;]/).map(s => s.trim()).filter(Boolean);
    if (!rawSegments.length) return null;

    const days = [];
    const dayCityIds = [];
    let currentCityId = '';
    let matchedCount = 0;
    let customCount = 0;
    let skippedCount = 0;
    let customSeq = 0;

    for (const segment of rawSegments) {
      if (days.length >= MAX_DAYS) {
        skippedCount += segment.split(',').filter(t => t.trim()).length;
        continue;
      }
      let dayCityId = '';
      let stopsText = segment;
      const colonIdx = segment.indexOf(':');
      if (colonIdx > 0) {
        const candidate = cleanAiText(segment.slice(0, colonIdx), 32).toLowerCase();
        if (candidate !== 'custom' && /^[a-z0-9_-]+$/.test(candidate) && (!validCitySet.size || validCitySet.has(candidate))) {
          dayCityId = candidate;
          currentCityId = candidate;
          stopsText = segment.slice(colonIdx + 1);
        }
      }
      const dayStops = [];
      const seenKeys = new Set();
      for (const rawToken of stopsText.split(',')) {
        const cleaned = cleanAiText(rawToken, AI_MAX_TOKEN_LEN + 7);
        if (!cleaned) continue;
        if (dayStops.length >= MAX_STOPS_PER_DAY) { skippedCount += 1; continue; }
        if (/^custom:/i.test(cleaned)) {
          const customName = cleanAiText(cleaned.slice(7), AI_MAX_TOKEN_LEN);
          if (!customName) { skippedCount += 1; continue; }
          const matchedFromCustom = resolvePlaceByName(customName, dayCityId || currentCityId);
          if (matchedFromCustom) {
            const dedupeKey = `id:${matchedFromCustom.id.toLowerCase()}`;
            if (seenKeys.has(dedupeKey)) { skippedCount += 1; continue; }
            seenKeys.add(dedupeKey);
            dayStops.push({id: matchedFromCustom.id, mins: validMinutes(matchedFromCustom.stay_minutes, 60)});
            matchedCount += 1;
            if (!dayCityId) {
              dayCityId = inferCityId(matchedFromCustom.id.toLowerCase()) || currentCityId;
              if (dayCityId) currentCityId = dayCityId;
            }
            continue;
          }
          const dedupeKey = `custom:${customName.toLowerCase()}`;
          if (seenKeys.has(dedupeKey)) { skippedCount += 1; continue; }
          seenKeys.add(dedupeKey);
          customSeq += 1;
          const stop = buildAiCustomStop(customName, customSeq);
          if (stop) { dayStops.push(stop); customCount += 1; } else skippedCount += 1;
          continue;
        }
        const tokenLower = cleaned.toLowerCase();
        const foundPlace = placeMap.get(tokenLower) || resolvePlaceByName(cleaned, dayCityId || currentCityId);
        if (foundPlace) {
          const dedupeKey = `id:${foundPlace.id.toLowerCase()}`;
          if (seenKeys.has(dedupeKey)) { skippedCount += 1; continue; }
          seenKeys.add(dedupeKey);
          dayStops.push({id: foundPlace.id, mins: validMinutes(foundPlace.stay_minutes, 60)});
          matchedCount += 1;
          if (!dayCityId) {
            dayCityId = inferCityId(foundPlace.id.toLowerCase()) || currentCityId;
            if (dayCityId) currentCityId = dayCityId;
          }
          continue;
        }
        const fallbackName = cleanAiText(cleaned, AI_MAX_TOKEN_LEN);
        if (!fallbackName) { skippedCount += 1; continue; }
        const dedupeKey = `custom:${fallbackName.toLowerCase()}`;
        if (seenKeys.has(dedupeKey)) { skippedCount += 1; continue; }
        seenKeys.add(dedupeKey);
        customSeq += 1;
        const stop = buildAiCustomStop(fallbackName, customSeq);
        if (stop) { dayStops.push(stop); customCount += 1; } else skippedCount += 1;
      }
      if (!dayStops.length) continue;
      const resolvedCityId = dayCityId || currentCityId || (validCitySet.size ? [...validCitySet][0] : 'tokyo');
      currentCityId = resolvedCityId;
      days.push(dayStops);
      dayCityIds.push(resolvedCityId);
    }
    if (!days.length || matchedCount + customCount === 0) return null;

    const firstKnown = dayCityIds.find(Boolean) || 'tokyo';
    const cityIds = [];
    const cityPlan = [];
    for (const rawCid of dayCityIds) {
      const cid = rawCid || firstKnown;
      const cname = cityNameById.get(cid) || cid;
      if (!cityIds.includes(cid)) cityIds.push(cid);
      const last = cityPlan[cityPlan.length - 1];
      if (last && last.city === cname) last.days += 1;
      else cityPlan.push({city: cname, days: 1});
    }
    return {cityIds, cityPlan, days, matchedCount, customCount, skippedCount};
  }
  function extractAiPlanFromText(text) {
    if (typeof text !== 'string') return '';
    const source = text.trim();
    if (!source) return '';
    const urlMatch = source.match(/https?:\/\/(?:(?:www\.)?easytogo-jp\.com|(?:[a-z0-9-]+\.)?easytogo-jp\.pages\.dev)\/?(?:\?(?:[^\s"'<>)\]}]*?&)?ai=|#ai=)([^\s"'<>)\]`&。，、；！？]+)/i);
    if (urlMatch && urlMatch[1]) {
      return cleanAiText(safeDecodeAiParam(urlMatch[1]).replace(/[。，、；！？.,;!?]+$/, ''), 4000);
    }
    const bareMatch = source.match(/(?:^|[\s`「『(（])((?:[a-z]{2,16}:)?(?:[a-z]{2,16}-\d{1,3}|custom:[^\s,|~;"'()\]}]+)(?:\s*,\s*(?:[a-z]{2,16}-\d{1,3}|custom:[^\s,|~;"'()\]}]+))*(?:\s*[|~;]\s*(?:[a-z]{2,16}:)?(?:[a-z]{2,16}-\d{1,3}|custom:[^\s,|~;"'()\]}]+)(?:\s*,\s*(?:[a-z]{2,16}-\d{1,3}|custom:[^\s,|~;"'()\]}]+))*)*)/i);
    if (bareMatch && bareMatch[1]) {
      const candidate = bareMatch[1].replace(/\s+/g, '').replace(/[。，、；！？.,;!?]+$/, '');
      if (/[a-z]{2,16}-\d{1,3}/i.test(candidate) || /custom:/i.test(candidate)) {
        return cleanAiText(candidate, 4000);
      }
    }
    return '';
  }
  function buildAiPromptCard(cityMeta, daysCount = 4, options = {}) {
    const cityId = cleanAiText(typeof cityMeta === 'string' ? cityMeta : (cityMeta?.id || 'tokyo'), 32).toLowerCase() || 'tokyo';
    const cityName = cleanAiText(typeof cityMeta === 'string' ? cityMeta : (cityMeta?.name_zh_hant || cityMeta?.name || cityId), 32) || cityId;
    const clampedDays = Math.min(MAX_DAYS, Math.max(1, Number.parseInt(daysCount, 10) || 4));
    const opts = options && typeof options === 'object' ? options : {};
    const companions = cleanAiText(opts.companions || '', 40) || '2 位大人（可自行修改）';
    const pace = cleanAiText(opts.pace || '', 30) || '適中，不想趕行程';
    const interests = cleanAiText(opts.interests || '', 60) || '美食、散步、拍照、逛街';
    const hotelArea = cleanAiText(opts.hotelArea || '', 40) || '未定（可請 AI 建議住宿分區）';
    const avoid = cleanAiText(opts.avoid || '', 50) || '不走回頭路、避開定休日';
    const feedUrl = `https://easytogo-jp.com/ai/${cityId}.txt`;
    return [
      `請幫我規劃【${cityName} ${clampedDays} 天自由行】行程，請先讀取 Easy to Go 官方實景地點清單：`,
      feedUrl,
      '',
      '【我的旅遊條件】',
      `- 城市與天數：${cityName} ${clampedDays} 天`,
      `- 同行對象：${companions}`,
      `- 旅遊節奏：${pace}`,
      `- 想去的風格：${interests}`,
      `- 預計住宿區域：${hotelArea}`,
      `- 特別需求：${avoid}`,
      '',
      '【排程規則】',
      '0. 若上方條件有缺（如還沒說必去景點、住宿區或班機落地/起飛大概時段），請先一次簡短追問 1 輪（可告知回「隨你排」即直接規劃），收齊後再排程。',
      '1. 優先從清單內挑選地點 ID，同一天盡量排在相同或相鄰「分區」，避免走回頭路。',
      '2. 留意清單內的「定休與建議時段」、「預約等級」與「避雷提示」。',
      '3. 若想補充清單外的人氣餐廳或小店，請用 custom:店名 表示（例：custom:阿夫利拉麵）。',
      '4. 回覆最下方務必附上可點擊的一鍵匯入連結（用 ~ 分隔每天，不要用空格；若用戶有提供飯店或住宿區，可選加 &h=飯店名&ha=住宿區）：',
      `   https://easytogo-jp.com/?ai=${cityId}:Day1逗號分隔ID~Day2逗號分隔ID`,
      '   （我要點這個連結直接回到 Easy to Go 看實景地圖、路線檢查與離線行程卡）'
    ].join('\n');
  }
  const QUICK_CITY_PATTERNS = Object.freeze([
    ['tokyo', /(?:東京|东京|\btokyo\b)/i],
    ['osaka', /(?:大阪|\bosaka\b)/i],
    ['kyoto', /(?:京都|\bkyoto\b)/i],
    ['fukuoka', /(?:福岡|福冈|博多|\bfukuoka\b)/i],
    ['okinawa', /(?:沖繩|冲绳|那霸|那覇|\bokinawa\b)/i],
    ['hokkaido', /(?:北海道|札幌|函館|函馆|小樽|\bhokkaido\b|\bsapporo\b)/i],
    ['aomori', /(?:青森|弘前|\baomori\b)/i],
    ['kumamoto', /(?:熊本|阿蘇|阿苏|\bkumamoto\b)/i],
    ['nagoya', /(?:名古屋|\bnagoya\b)/i],
    ['sendai', /(?:仙台|\bsendai\b)/i],
    ['seoul', /(?:首爾|首尔|\bseoul\b)/i],
    ['busan', /(?:釜山|\bbusan\b)/i],
    ['jeju', /(?:濟州|济州|\bjeju\b)/i]
  ]);
  const QUICK_ZH_NUMS = Object.freeze({'一':1,'二':2,'兩':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,'十一':11,'十二':12,'十三':13,'十四':14});
  const QUICK_TAG_RULES = Object.freeze([
    ['美食街區', /(?:美食|好吃|吃吃喝喝|拉麵|拉面|燒肉|烧肉|烤肉|咖啡|甜點|甜点|小吃|市場|市场|海鮮|海鲜|壽司|寿司)/i],
    ['逛街購物', /(?:逛街|購物|购物|血拼|買東西|买东西|藥妝|药妆|百貨|百货|伴手禮|伴手礼|古著|古着|潮牌)/i],
    ['夜景・展望台', /(?:夜景|展望台|看海|夕陽|夕阳|看景|高空)/i],
    ['文青散步', /(?:文青|散步|漫步|小店|咖啡廳|咖啡厅|拍照|網美|网红|老街|聖水|圣水|下北澤|下北泽|中目黑|代官山)/i],
    ['親子景點', /(?:親子|亲子|小孩|帶娃|带娃|小朋友|兒童|儿童|樂園|乐园|迪士尼|環球|环球|動物園|动物园|水族館|水族馆)/i],
    ['動漫・遊戲', /(?:動漫|动漫|遊戲|游戏|二次元|秋葉原|秋叶原|寶可夢|宝可梦|吉卜力|哈利波特|任天堂)/i],
    ['美術館・展覽', /(?:美術館|美术馆|展覽|展览|博物館|博物馆|藝術|艺术|建築|建筑|teamlab)/i],
    ['經典景點', /(?:經典|经典|第一次|新手|必去|地標|地标|神社|寺廟|寺庙)/i]
  ]);

  const QUICK_AIRPORT_RULES = Object.freeze([
    ['NRT', /(?:成田|\bNRT\b)/i], ['HND', /(?:羽田|\bHND\b)/i],
    ['KIX', /(?:關西機場|关西机场|關空|关空|\bKIX\b)/i], ['FUK', /(?:福岡機場|福冈机场|\bFUK\b)/i],
    ['OKA', /(?:那霸機場|那霸机场|沖繩機場|冲绳机场|\bOKA\b)/i], ['CTS', /(?:新千歲|新千岁|札幌機場|\bCTS\b)/i],
    ['NGO', /(?:中部機場|中部机场|名古屋機場|\bNGO\b)/i], ['SDJ', /(?:仙台機場|仙台机场|\bSDJ\b)/i],
    ['KMJ', /(?:熊本機場|熊本机场|\bKMJ\b)/i], ['AOJ', /(?:青森機場|青森机场|\bAOJ\b)/i],
    ['ICN', /(?:仁川|\bICN\b)/i], ['GMP', /(?:金浦|\bGMP\b)/i],
    ['PUS', /(?:金海|釜山機場|釜山机场|\bPUS\b)/i], ['CJU', /(?:濟州機場|济州机场|\bCJU\b)/i]
  ]);
  const FAR_SUBURB_AREA_RE = /(?:郊區|近郊|高尾山|多摩中心|立川|泉州|枚方|箕面|池田)/;

  function parseQuickDateRange(raw, refDate = null) {
    const m = /(?:(\d{4})[\/年.-])?(\d{1,2})\s*[\/月.-]\s*(\d{1,2})[日號号]?\s*(?:到|至|~|～|-|—)\s*(?:(\d{4})[\/年.-])?(?:(\d{1,2})\s*[\/月.-]\s*)?(\d{1,2})[日號号]?/.exec(raw || '');
    if (!m) return null;
    const now = refDate instanceof Date ? refDate : new Date();
    const baseYear = now.getFullYear();
    const y1 = m[1] ? Number(m[1]) : baseYear;
    const mo1 = Number(m[2]), d1 = Number(m[3]);
    const mo2 = m[5] ? Number(m[5]) : mo1;
    const d2 = Number(m[6]);
    let y2 = m[4] ? Number(m[4]) : y1;
    if (!m[4] && (mo2 < mo1 || (mo2 === mo1 && d2 < d1))) y2 = y1 + 1;
    const fmtIso = (y, mo, d) => `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const start = fmtIso(y1, mo1, d1);
    const end = fmtIso(y2, mo2, d2);
    const cnt = dateCount(start, end);
    if (!cnt || cnt < 1 || cnt > MAX_DAYS) return null;
    return {start, end, days: cnt};
  }
  function parseQuickDaysNumber(str) {
    if (!str) return 0;
    const digits = /^\d+$/.exec(str);
    if (digits) return Math.max(1, Math.min(MAX_DAYS, Number(digits[0])));
    return QUICK_ZH_NUMS[str] || 0;
  }
  function parseQuickPlanRequest(sentence, cities = [], fallbackCityId = 'tokyo') {
    const raw = cleanAiText(String(sentence || ''), 280);
    if (!raw) return null;
    const cityById = new Map((Array.isArray(cities) ? cities : []).map(c => [c.id, c]));

    // Extract negative clauses first (e.g. "不要逛街", "不去淺草寺", "避開動物園") so they never boost positive tags!
    const negativeClauses = [];
    const positiveRaw = raw.replace(/(?:不要|不想去|不想逛|不想|不去|避開|避开|別排|别排|不愛|不爱|不喜歡|不喜欢)[^，,。、！？；;]{1,16}/g, match => {
      if (/不要太趕|不要太赶|不想走太累|不想累|不想太趕|不想太赶|不走回頭路|不走回头路/.test(match)) return match;
      negativeClauses.push(match);
      return ' ';
    });
    const negativeText = negativeClauses.join(' ');

    const foundCities = [];
    for (const [cid, re] of QUICK_CITY_PATTERNS) {
      if (cityById.size && !cityById.has(cid)) continue;
      const m = re.exec(positiveRaw);
      if (m) foundCities.push({id: cid, index: m.index, matchLen: m[0].length});
    }
    foundCities.sort((a, b) => a.index - b.index);
    const cityIds = foundCities.length ? foundCities.map(c => c.id) : [cityById.has(fallbackCityId) ? fallbackCityId : (cities[0]?.id || 'tokyo')];

    const dateRange = parseQuickDateRange(raw);
    const explicitSplit = [];
    if (foundCities.length >= 2) {
      for (const item of foundCities) {
        const after = positiveRaw.slice(item.index + item.matchLen, item.index + item.matchLen + 10);
        const dm = /^[\s玩住待排約约]*(\d{1,2}|十[一二三四]?|[一二兩两三四五六七八九])\s*[天日]/.exec(after);
        if (dm) explicitSplit.push({id: item.id, days: parseQuickDaysNumber(dm[1])});
      }
    }
    let totalDays = dateRange?.days || 0;
    if (!totalDays) {
      const dayMatch = /(\d{1,2}|十[一二三四]?|[一二兩两三四五六七八九])\s*(?:天|日|days?)/i.exec(raw);
      if (dayMatch) totalDays = parseQuickDaysNumber(dayMatch[1]);
      else if (/(?:一週|一周|1週|1周|禮拜|礼拜)/i.test(raw)) totalDays = 7;
      else if (/(?:週末|周末)/i.test(raw)) totalDays = 2;
    }

    let cityDays = [];
    if (explicitSplit.length === cityIds.length) {
      const sum = explicitSplit.reduce((n, r) => n + r.days, 0);
      if (sum >= 1 && sum <= MAX_DAYS) cityDays = explicitSplit;
    }
    if (!cityDays.length) {
      const days = Math.max(cityIds.length, Math.min(MAX_DAYS, totalDays || (cityIds.length >= 2 ? cityIds.length * 2 + 1 : 3)));
      const base = Math.floor(days / cityIds.length);
      let rem = days % cityIds.length;
      cityDays = cityIds.map(id => {
        const extra = rem > 0 ? 1 : 0;
        if (rem > 0) rem -= 1;
        return {id, days: base + extra};
      });
    }

    const excludeTags = [];
    for (const [tag, re] of QUICK_TAG_RULES) {
      if (negativeText && re.test(negativeText)) excludeTags.push(tag);
    }
    const tags = [];
    for (const [tag, re] of QUICK_TAG_RULES) {
      if (!excludeTags.includes(tag) && re.test(positiveRaw)) tags.push(tag);
    }
    const accessible = /(?:長輩|长辈|爸媽|爸妈|媽媽|妈妈|爸爸|老人|推車|推车|嬰兒車|婴儿车|輪椅|轮椅|行動不便)/i.test(raw);
    const rainy = /(?:雨天|下雨|室內|室内|避雨)/i.test(positiveRaw);
    const solo = /(?:獨旅|独旅|一個人|一个人|自己去|單人|单人)/i.test(raw);
    const kids = /(?:親子|亲子|小孩|帶娃|带娃|小朋友|兒童|儿童)/i.test(raw);
    const noDriving = /(?:不自駕|不自驾|沒開車|没开车|搭地鐵|搭地铁|搭電車|搭电车|大眾運輸|大众运输)/i.test(raw);
    const driving = !noDriving && /(?:自駕|自驾|開車|开车|租車|租车)/i.test(raw);
    const wantsSuburb = driving || /(?:郊區|郊区|近郊|溫泉|温泉|看山|賞楓|赏枫)/i.test(positiveRaw);
    const relaxed = accessible || kids || /(?:輕鬆|轻松|慢遊|慢游|不要太趕|不要太赶|不想走太累|不想太趕|不想太赶|不累|悠閒|悠闲|懶人|懒人|少走)/i.test(raw);
    const packed = !relaxed && /(?:排滿|排满|充實|充实|特種兵|特种兵|多跑|趕行程|赶行程)/i.test(raw);
    const pace = relaxed ? 'relaxed' : (packed ? 'packed' : 'normal');
    const people = solo ? '1 位旅人' : (kids ? '3 位旅人' : (/(?:4人|四人|全家|一家)/.test(raw) ? '4 位旅人' : '2 位旅人'));
    const lightFirstDay = /(?:晚班機|晚班机|下午落地|傍晚落地|晚上落地|晚上到|晚到)/i.test(raw);
    const lightLastDay = /(?:早班機回|早班机回|早機回|早机回|中午起飛|中午起飞|上午起飛|上午起飞)/i.test(raw);

    let arrivalAirport = '';
    for (const [code, re] of QUICK_AIRPORT_RULES) {
      if (re.test(raw)) { arrivalAirport = code; break; }
    }

    let hotelHint = '';
    const hotelMatch = /(?:住在|住於|住|飯店在|饭店在|酒店在)\s*([^\s，,。、！？；;]{2,18})/.exec(positiveRaw);
    if (hotelMatch && hotelMatch[1]) {
      hotelHint = hotelMatch[1].replace(/(?:附近|周邊|周边|一帶|一带|不想.*|想.*|去.*|玩.*)$/, '').trim();
    }

    const customWishes = [];
    const foodRe = /(?:想吃|要吃|必吃|想去吃)\s*([^\s，,。、！？；;]{2,14})/g;
    let fm;
    while ((fm = foodRe.exec(positiveRaw)) !== null) {
      const wish = fm[1].replace(/(?:跟.*|和.*|還有.*|还有.*|、.*)$/, '').trim();
      if (wish.length >= 2 && !/^(?:美食|拉麵|拉面|燒肉|烧肉|烤肉|小吃|海鮮|海鲜|壽司|寿司|甜點|甜点|咖啡|早餐|午餐|晚餐)$/.test(wish)) {
        if (!customWishes.includes(wish)) customWishes.push(wish);
      }
    }

    return {
      raw, positiveRaw, negativeText, cityIds, cityDays, totalDays: cityDays.reduce((n, r) => n + r.days, 0),
      start: dateRange?.start || '', end: dateRange?.end || '', arrivalAirport,
      tags, excludeTags, pace, accessible, rainy, solo, kids, noDriving, driving, wantsSuburb,
      lightFirstDay, lightLastDay, people, hotelHint, customWishes
    };
  }
  function buildQuickPlanFromRequest(req, places = [], routes = [], rankings = {}, cities = [], popularHotelsByCity = {}, options = {}) {
    if (!req || !Array.isArray(req.cityDays) || !req.cityDays.length) return null;
    const cityById = new Map((Array.isArray(cities) ? cities : []).map(c => [c.id, c]));
    const normPos = normalizeAiLookup(req.positiveRaw || req.raw);
    const normNeg = normalizeAiLookup(req.negativeText || '');
    const pace = options.pace || req.pace;
    const rainy = options.rainy !== undefined ? Boolean(options.rainy) : req.rainy;
    const variant = Math.max(0, Number(options.variant) || 0);
    const baseStopsPerDay = pace === 'relaxed' ? 3 : (pace === 'packed' ? 5 : 4);
    const cityPlan = [];
    const days = [];
    const mustGoNames = [];
    const excludedNames = [];
    const customAddedNames = [];
    const hotels = {};
    let customSeq = 1;

    const matchIdsInText = (normText, cityPlaces) => {
      const hit = new Set();
      if (!normText) return hit;
      for (const [alias, targetId] of Object.entries(AI_PLACE_ALIASES)) {
        if (normText.includes(normalizeAiLookup(alias)) && cityPlaces.some(p => p.id === targetId)) hit.add(targetId);
      }
      for (const p of cityPlaces) {
        const names = [p.name_zh_hant, String(p.name_zh_hant || '').replace(/\s*[（(][^）)]*[）)]/g, '').trim()];
        const paren = /[（(]([^）)]+)[）)]/.exec(String(p.name_zh_hant || ''));
        if (paren && paren[1].trim().length >= 3) names.push(paren[1].trim());
        for (const nm of names) {
          const nk = normalizeAiLookup(nm);
          if (nk.length >= 2 && normText.includes(nk)) { hit.add(p.id); break; }
        }
      }
      return hit;
    };

    const totalGlobalDays = req.cityDays.reduce((n, s) => n + s.days, 0);
    let globalDayCursor = 0;

    for (const seg of req.cityDays) {
      const cityMeta = cityById.get(seg.id);
      if (!cityMeta) continue;
      const cname = cityMeta.name_zh_hant;
      const cityPlaces = places.filter(p => p && p.city === cname && p.public_pick !== false);
      if (!cityPlaces.length) continue;
      const featuredSet = new Set(cityMeta.featured_ids || []);

      const excludeIds = matchIdsInText(normNeg, cityPlaces);
      const mustIds = new Set([...matchIdsInText(normPos, cityPlaces)].filter(id => !excludeIds.has(id)));
      for (const id of mustIds) {
        const found = cityPlaces.find(p => p.id === id);
        if (found && !mustGoNames.includes(found.name_zh_hant)) mustGoNames.push(found.name_zh_hant);
      }
      for (const id of excludeIds) {
        const found = cityPlaces.find(p => p.id === id);
        if (found && !excludedNames.includes(found.name_zh_hant)) excludedNames.push(found.name_zh_hant);
      }

      const eligiblePlaces = cityPlaces.filter(p => !excludeIds.has(p.id));
      const scoreOf = p => {
        let s = 0;
        if (mustIds.has(p.id)) s += 130;
        for (const t of req.tags) {
          if (Array.isArray(p.tags) && p.tags.includes(t)) s += 20;
        }
        for (const et of (req.excludeTags || [])) {
          if (Array.isArray(p.tags) && p.tags.includes(et)) s -= 45;
        }
        if (rainy && p.practical?.rainy_day) s += 24;
        if (rainy && !p.practical?.rainy_day && !mustIds.has(p.id)) s -= 10;
        if (req.accessible && p.practical?.accessible) s += 16;
        if (req.solo && p.practical?.solo_friendly) s += 10;
        if (req.noDriving && p.access_mode === 'driving') s -= 35;
        if (req.driving && p.access_mode === 'driving') s += 12;
        if (!req.driving && !mustIds.has(p.id) && p.access_mode === 'driving') s -= 18;
        if (!req.wantsSuburb && !mustIds.has(p.id) && FAR_SUBURB_AREA_RE.test(p.planning_area || '')) s -= 22;
        const r = rankings?.[p.id];
        const bloggers = Number(r?.total_bloggers || 0);
        if (bloggers >= 3) s += Math.min(14, bloggers * 1.4);
        if (featuredSet.has(p.id)) s += 6;
        return s;
      };

      const ranked = eligiblePlaces.slice().sort((a, b) => scoreOf(b) - scoreOf(a) || a.id.localeCompare(b.id));
      const used = new Set();
      const cityRoutes = (Array.isArray(routes) ? routes : []).filter(rt => rt && rt.city === cname && Array.isArray(rt.stop_ids));
      const byIdLocal = new Map(eligiblePlaces.map(p => [p.id, p]));

      const builtDays = [];
      for (let d = 0; d < seg.days; d++) {
        const isGlobalFirst = globalDayCursor === 0;
        const isGlobalLast = globalDayCursor === totalGlobalDays - 1;
        let stopsPerDay = baseStopsPerDay;
        if ((isGlobalFirst && req.lightFirstDay) || (isGlobalLast && req.lightLastDay)) {
          stopsPerDay = Math.min(2, baseStopsPerDay);
        }
        const dayPicks = [];
        const addStop = p => {
          if (!p || used.has(p.id) || dayPicks.length >= stopsPerDay) return false;
          used.add(p.id);
          dayPicks.push(p);
          return true;
        };

        const mustSeed = ranked.find(p => !used.has(p.id) && mustIds.has(p.id));
        let seed = mustSeed;
        if (!seed) {
          const pool = ranked.filter(p => !used.has(p.id));
          if (!pool.length) break;
          const skip = variant > 0 ? Math.min(pool.length - 1, (variant * 3 + d) % Math.min(pool.length, 10)) : 0;
          seed = pool[skip] || pool[0];
        }
        if (!seed) break;

        const matchingRoute = cityRoutes.find(rt => rt.stop_ids.includes(seed.id) && rt.stop_ids.some(id => byIdLocal.has(id) && !used.has(id)));
        if (matchingRoute && !rainy && variant === 0) {
          const routePlaces = matchingRoute.stop_ids
            .map(sid => byIdLocal.get(sid))
            .filter(rp => rp && !used.has(rp.id) && (!req.noDriving || rp.access_mode !== 'driving'));
          const chosen = [];
          const pickFromRoute = rp => {
            if (!rp || chosen.some(x => x.id === rp.id) || chosen.length >= stopsPerDay) return;
            chosen.push(rp);
          };
          for (const rp of routePlaces) { if (mustIds.has(rp.id) || rp.id === seed.id) pickFromRoute(rp); }
          for (const rp of routePlaces) pickFromRoute(rp);
          chosen.sort((a, b) => matchingRoute.stop_ids.indexOf(a.id) - matchingRoute.stop_ids.indexOf(b.id));
          for (const rp of chosen) addStop(rp);
        } else {
          addStop(seed);
        }

        const primaryArea = dayPicks[0]?.planning_area || seed.planning_area;
        if (primaryArea) {
          for (const p of ranked) {
            if (dayPicks.length >= stopsPerDay) break;
            if (!used.has(p.id) && p.planning_area === primaryArea) addStop(p);
          }
        }
        if (dayPicks.length < stopsPerDay) {
          const nextSeed = ranked.find(p => !used.has(p.id) && mustIds.has(p.id)) || ranked.find(p => !used.has(p.id));
          if (nextSeed) {
            addStop(nextSeed);
            const secondArea = nextSeed.planning_area;
            for (const p of ranked) {
              if (dayPicks.length >= stopsPerDay) break;
              if (!used.has(p.id) && p.planning_area === secondArea) addStop(p);
            }
          }
        }
        const isNight = p => Boolean(p.evening_activity || (Array.isArray(p.tags) && p.tags.includes('夜景・展望台')));
        dayPicks.sort((a, b) => Number(isNight(a)) - Number(isNight(b)));
        if (dayPicks.length) builtDays.push(dayPicks.map(p => ({id: p.id, mins: validMinutes(p.stay_minutes, 60)})));
        globalDayCursor += 1;
      }

      if (builtDays.length) {
        // Attach explicit unlisted food wishes (e.g. "想吃敘敘苑") cleanly to Day 1 of first city
        if (cityPlan.length === 0 && Array.isArray(req.customWishes) && req.customWishes.length) {
          for (const wish of req.customWishes) {
            const alreadyCatalog = matchIdsInText(normalizeAiLookup(wish), cityPlaces).size > 0;
            if (alreadyCatalog) continue;
            const customStop = sanitizeCustomStop({custom: true, id: `custom-voice-${customSeq++}`, name: wish, area: '', note: '由語音／一句話必吃清單加入', map_query: '', mins: 75}, customSeq);
            if (customStop) {
              builtDays[0].push(customStop);
              customAddedNames.push(wish);
            }
          }
        }
        cityPlan.push({city: cname, days: builtDays.length});
        days.push(...builtDays);
        if (req.hotelHint) {
          const pop = popularHotelsByCity?.[cname] || [];
          const hitHotel = searchPopularHotels(req.hotelHint, pop, 1)[0];
          const guessedArea = hitHotel?.area || guessHotelArea(req.hotelHint, cityMeta.hotel_areas || [], pop);
          if (hitHotel || guessedArea) {
            hotels[cname] = {
              hotelName: hitHotel ? hitHotel.zh : (guessedArea && normalizeAiLookup(req.hotelHint) === normalizeAiLookup(guessedArea.split('・')[0]) ? '' : req.hotelHint),
              hotelAddress: '',
              hotelArea: guessedArea || ''
            };
          }
        }
      }
    }

    if (!days.length) return null;
    const tripPayload = {people: req.people, cityPlan, hotels};
    if (req.start && req.end && dateCount(req.start, req.end) === days.length) {
      tripPayload.start = req.start;
      tripPayload.end = req.end;
    }
    if (req.arrivalAirport) tripPayload.arrivalAirport = req.arrivalAirport;

    return {
      rawState: {trip: tripPayload, days, day: 0},
      cityPlan,
      days,
      mustGoNames,
      excludedNames,
      customAddedNames,
      hotels,
      arrivalAirport: req.arrivalAirport,
      start: tripPayload.start || '',
      end: tripPayload.end || '',
      pace,
      tags: req.tags,
      excludeTags: req.excludeTags || [],
      accessible: req.accessible,
      rainy,
      solo: req.solo,
      variant
    };
  }
  root.TripUtils = {MAX_DAYS, MAX_SHARE_LEN, MAX_STOPS_PER_DAY, MAX_SAVED, AIRPORTS, MEALS, HOTEL_AREAS, OSAKA_HOTEL_AREAS, KR_CITIES, tripRegionCode, validateBackupPayload, removeDay, buildDayRouteAction, detectAiCityIds, parseAiPlanParam, extractAiPlanFromText, buildAiPromptCard, extractMapPlaceQuery, hotelDirectMapUrl, guessHotelArea, searchPopularHotels, parseAiTripMeta, parseQuickPlanRequest, buildQuickPlanFromRequest, validSplit, cityPlan, dayCity, canPlaceOnDay, changedOccupiedDays, cityHotel, transferLink, isMeal, isCustom, isHttpUrl, isGoogleMapsUrl, isNaverMapUrl, isAllowedMapUrl, naverQuery, stopQuery, stopLink, dateAt, dateCount, reconcileDays, resizeDays, addMinutes, flightForDay, dayWarnings, directions, search, normalizeSearch, placeMatches, rankPlaces, nearbyDiningMatches, durations, mealContext, countAreas, mergeRouteStops, hotelDestination, lateReturn, daySchedule, restoreState, compactState, encodeShare, decodeShare, summarizeState, hasUserData, formatItineraryText};
})(globalThis);
