(function (root) {
  'use strict';
  const DAY = 86_400_000;
  const MAX_DAYS = 14;
  const HOTEL_AREAS = Object.freeze(['上野・淺草','新宿','澀谷・原宿','東京站・銀座','池袋','台場・舞濱','其他']);
  const OSAKA_HOTEL_AREAS = Object.freeze(['梅田・大阪站','難波・心齋橋','天王寺・新世界','大阪城・中之島','USJ・大阪灣','北大阪・府內近郊','其他']);
  const MEALS = Object.freeze({lunch:{label:'午餐', mins:60}, dinner:{label:'晚餐', mins:90}});
  const isMeal = item => Object.hasOwn(MEALS, item?.meal);
  const validMinutes = (mins, fallback) => Number.isInteger(mins) && mins >= 5 && mins <= 1440 ? mins : fallback;
  const LEGACY_IDS = {t1:'tokyo-01', t2:'tokyo-34', t4:'tokyo-16', t5:'tokyo-17', t6:'tokyo-18'};
  const AIRPORTS = {NRT:{label:'成田國際機場 NRT', query:'成田国際空港'}, HND:{label:'羽田機場 HND', query:'東京国際空港 羽田空港'}, KIX:{label:'關西國際機場 KIX',query:'関西国際空港'}, ITM:{label:'大阪國際機場 ITM',query:'大阪国際空港 伊丹空港'}};
  const isCustom = item => Boolean(item && item.custom === true && typeof item.name === 'string' && item.name.trim());
  const isHttpUrl = value => /^https?:\/\//i.test((value || '').trim());
  const stopQuery = (item, byId, city = '東京') => {
    if (isCustom(item)) {
      const q = (item.map_query || '').trim();
      if (q && !isHttpUrl(q)) return q;
      const area = (item.area || '').trim();
      return `${item.name.trim()}${area ? ` ${area}` : ''} ${city}`;
    }
    return byId?.get(item?.id)?.map_query || '';
  };
  const stopLink = (item, byId, city = '東京') => {
    if (isCustom(item) && isHttpUrl(item.map_query)) return item.map_query.trim();
    const q = stopQuery(item, byId, city);
    return q ? search(q) : '';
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
  function directions(origin, destination, travelmode = 'transit') {
    if (!origin.trim() || !destination.trim()) return '';
    const params = new URLSearchParams({api:'1', origin, destination, travelmode});
    return `https://www.google.com/maps/dir/?${params}`;
  }
  function search(query) {
    return `https://www.google.com/maps/search/?${new URLSearchParams({api:'1', query})}`;
  }
  function rankPlaces(places, main, secondary, editorial, query = '', area = '') {
    const priority = new Map(editorial.map((id,index) => [id,index]));
    const rank = id => priority.get(id) ?? editorial.length;
    const overlap = p => secondary ? Number(p.tags.includes(secondary)) : 0;
    const needle = (query || '').trim().toLowerCase();
    const areaFilter = (area || '').trim();
    return places.filter(p => {
      if (main && !p.tags.includes(main)) return false;
      if (areaFilter && p.planning_area !== areaFilter) return false;
      if (!needle) return true;
      const haystack = [p.name_zh_hant, p.area, p.planning_area, p.reason, p.map_query, ...(p.tags || [])].join(' ').toLowerCase();
      return haystack.includes(needle);
    }).sort((a,b) => overlap(b) - overlap(a) || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  }
  function durations(items) {
    return items.reduce((sum,item) => {
      sum[isMeal(item) ? 'meals' : 'places'] += item.mins;
      return sum;
    }, {places:0, meals:0});
  }
  function mealContext(items, index, byId, city = '東京') {
    for (let i = index - 1; i >= 0; i--) {
      const item = items[i];
      if (isMeal(item)) continue;
      if (isCustom(item)) {
        const query = stopQuery(item, byId, city);
        return {area: item.area?.trim() || item.name.trim(), hint: item.note?.trim() || '依上一個自訂地點搜尋附近餐廳。', url: search(`${query} 周辺 レストラン`)};
      }
      const place = byId.get(item.id);
      if (place) return {area:place.area, hint:place.dining_hint, url:search(`${place.map_query} 周辺 レストラン`)};
    }
    return null;
  }
  function countAreas(items, byId) {
    return new Set(items.filter(item=>!isMeal(item) && !isCustom(item)).map(item=>byId.get(item.id)?.planning_area).filter(Boolean)).size;
  }
  function validSplit(tokyo, osaka, total) {
    const integer = v => /^(0|[1-9]\d*)$/.test(String(v));
    return Number.isInteger(total) && total>=1 && total<=MAX_DAYS && integer(tokyo) && integer(osaka) && Number(tokyo)+Number(osaka)===total;
  }
  function dayCity(trip, index) { return Number(trip.osakaDays)>0 && index>=Number(trip.tokyoDays) ? '大阪' : '東京'; }
  function canPlaceOnDay(place, trip, index) { return Boolean(place && (place.city || '東京')===dayCity(trip,index)); }
  function changedOccupiedDays(days, before, after) {
    return days.flatMap((items,i)=>items.length && dayCity(before,i)!==dayCity(after,i) ? [i] : []);
  }
  function cityHotel(trip, city) {
    return city==='大阪'
      ? {city,hotelName:trip.osakaHotelName,hotelAddress:trip.osakaHotelAddress,hotelArea:trip.osakaHotelArea}
      : {city:'東京',hotelName:trip.hotelName,hotelAddress:trip.hotelAddress,hotelArea:trip.hotelArea};
  }
  function transferLink(trip) {
    if (!(Number(trip.tokyoDays)>0 && Number(trip.osakaDays)>0)) return '';
    return directions(hotelDestination(cityHotel(trip,'東京')),hotelDestination(cityHotel(trip,'大阪')));
  }
  function hotelDestination(trip) {
    return trip.hotelAddress?.trim() || (trip.hotelName?.trim() ? `${trip.hotelName.trim()} ${trip.city || '東京'}` : '');
  }
  function lateReturn(items, byId, trip, hasNightSuggestion) {
    if (!(trip.city==='大阪' ? OSAKA_HOTEL_AREAS : HOTEL_AREAS).includes(trip.hotelArea)) return null;
    const stops = items.filter(item => !isMeal(item)).filter(item => isCustom(item) || byId.get(item.id));
    const hasNight = stops.some(item => {
      const place = byId.get(item.id);
      return place && (place.evening_activity || place.tags?.includes('夜景・展望台'));
    });
    if (!hasNightSuggestion && !hasNight) return null;
    return {area:trip.hotelArea, url:directions(stops.length ? stopQuery(stops.at(-1), byId, trip.city) : '', hotelDestination(trip))};
  }
  function daySchedule(items, flights) {
    const arrival = flights.find(f=>f.type==='arrival' && f.clearance);
    const clearance = arrival?.clearance;
    const clock = value => Number(value.slice(11,13))*60 + Number(value.slice(14,16));
    const overnight = clearance && clearance.slice(0,10)!==arrival.time.slice(0,10);
    const start = clearance ? clock(clearance) + (overnight ? 1440 : 0) : 540;
    const suggestions = [];
    const warnings = dayWarnings(flights,0);
    if (overnight || warnings.includes('early-departure')) return {start,suggestions};
    const pending = new Set(['lunch','dinner'].filter(kind=>!items.some(item=>item.meal===kind)));
    let minutes = start, dinnerFinished = false, nightSuggested = false;
    for (let index=0; index<=items.length && minutes<1440; index++) {
      // Offer lunch before the dinner window, even when arrivals start after 11:30.
      if (minutes>=690 && minutes<1080 && pending.delete('lunch')) suggestions.push({kind:'lunch',index,minutes});
      if (minutes>=1080 && pending.delete('dinner')) suggestions.push({kind:'dinner',index,minutes});
      if (dinnerFinished && minutes>=1170 && !nightSuggested && !warnings.includes('rest')) {
        suggestions.push({kind:'night',index,minutes});
        nightSuggested = true;
      }
      if (index===items.length) break;
      minutes += items[index].mins;
      if (items[index].meal==='dinner') dinnerFinished = true;
    }
    return {start,suggestions};
  }
  function sanitizeCustomStop(item, fallbackIndex) {
    const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 80) : '';
    if (!name) return null;
    const rawId = typeof item?.id === 'string' && /^custom-[a-z0-9_-]{1,40}$/i.test(item.id) ? item.id : `custom-${fallbackIndex}`;
    const area = typeof item?.area === 'string' ? item.area.trim().slice(0, 60) : '';
    const note = typeof item?.note === 'string' ? item.note.trim().slice(0, 200) : '';
    const mapQuery = typeof item?.map_query === 'string' ? item.map_query.trim().slice(0, 240) : '';
    return {custom:true, id:rawId, name, area, note, map_query:mapQuery, mins:validMinutes(item?.mins, 60)};
  }
  function restoreState(raw, places) {
    const valid = new Map(places.map(p => [p.id, p]));
    const source = raw?.trip || {};
    const value = k => typeof source[k] === 'string' ? source[k] : '';
    const airport = k => value(k).match(/\b(NRT|HND|KIX|ITM)\b/)?.[1] || '';
    const trip = {
      start:value('start'), end:value('end'), people:value('people') || '2 位旅人',
      arrivalAirport:airport('arrivalAirport'), departureAirport:airport('departureAirport'),
      landing:addMinutes(value('landing') || value('arrival'), 0), departure:addMinutes(value('departure'), 0),
      flightOut:value('flightOut'), flightBack:value('flightBack'), hotelName:value('hotelName'), hotelAddress:value('hotelAddress'),
      hotelArea:HOTEL_AREAS.includes(value('hotelArea')) ? value('hotelArea') : '',
      tokyoDays:value('tokyoDays'),osakaDays:value('osakaDays'),osakaHotelName:value('osakaHotelName'),osakaHotelAddress:value('osakaHotelAddress'),
      osakaHotelArea:OSAKA_HOTEL_AREAS.includes(value('osakaHotelArea')) ? value('osakaHotelArea') : ''
    };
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
        return [{id:p.id, mins:validMinutes(item.mins,p.stay_minutes)}];
      });
    });
    if (!days.length) days = [[]];
    const count = dateCount(trip.start, trip.end);
    if (count >= 1 && count <= MAX_DAYS) days = reconcileDays(days, count) || days;
    if (!validSplit(trip.tokyoDays,trip.osakaDays,days.length)) {
      trip.tokyoDays=String(days.length); trip.osakaDays='0';
    }
    days = days.map((items,i)=>items.filter(item=>isMeal(item)||isCustom(item)||canPlaceOnDay(valid.get(item.id),trip,i)));
    return {trip, days, day:Math.max(0, Math.min(days.length - 1, Number.isInteger(raw?.day) ? raw.day : 0))};
  }
  function compactState(state) {
    const trip = {};
    for (const [k, v] of Object.entries(state?.trip || {})) {
      if (typeof v === 'string' && v.trim() && !(k === 'people' && v === '2 位旅人')) trip[k] = v.trim();
    }
    const days = (state?.days || [[]]).map(day => day.map(item => {
      if (isMeal(item)) return {meal:item.meal, mins:item.mins};
      if (isCustom(item)) {
        const out = {custom:true, id:item.id, name:item.name, mins:item.mins};
        if (item.area) out.area = item.area;
        if (item.note) out.note = item.note;
        if (item.map_query) out.map_query = item.map_query;
        return out;
      }
      return {id:item.id, mins:item.mins};
    }));
    return {v:1, trip, days, day:state?.day || 0};
  }
  function encodeShare(state) {
    const json = JSON.stringify(compactState(state));
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeShare(token) {
    if (typeof token !== 'string' || !token.trim() || token.length > 32_768) return null;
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
    return Object.entries(trip).some(([k, v]) => !['tokyoDays','osakaDays'].includes(k) && Boolean(v) && !(k === 'people' && v === '2 位旅人'));
  }
  function formatItineraryText(state, byId) {
    const tr = state?.trip || {};
    const lines = ['【Easy to Go｜日本自由行行程】'];
    const count = dateCount(tr.start, tr.end);
    if (count) lines.push(`日期：${tr.start} ～ ${tr.end}（${count} 天） · ${tr.people || '2 位旅人'}`);
    else lines.push(`天數：共 ${state.days.length} 天 · ${tr.people || '2 位旅人'}`);
    if (tr.flightOut || tr.landing) {
      lines.push(`去程：${[AIRPORTS[tr.arrivalAirport]?.label, tr.flightOut, tr.landing ? tr.landing.replace('T', ' ') : ''].filter(Boolean).join(' · ')}`);
    }
    if (tr.flightBack || tr.departure) {
      lines.push(`回程：${[AIRPORTS[tr.departureAirport]?.label, tr.flightBack, tr.departure ? tr.departure.replace('T', ' ') : ''].filter(Boolean).join(' · ')}`);
    }
    for (const city of ['東京','大阪']) {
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
          const extra = [item.area, item.note].filter(Boolean).join(' · ');
          lines.push(`  ${idx + 1}. [自訂] ${item.name}（${item.mins} 分）${extra ? ` - ${extra}` : ''}`);
          return;
        }
        const p = byId?.get(item.id);
        if (p) lines.push(`  ${idx + 1}. ${p.name_zh_hant}（${p.area} · ${item.mins} 分）`);
      });
    });
    return lines.join('\n');
  }
  root.TripUtils = {MAX_DAYS, AIRPORTS, MEALS, HOTEL_AREAS, OSAKA_HOTEL_AREAS, validSplit, dayCity, canPlaceOnDay, changedOccupiedDays, cityHotel, transferLink, isMeal, isCustom, isHttpUrl, stopQuery, stopLink, dateAt, dateCount, reconcileDays, addMinutes, flightForDay, dayWarnings, directions, search, rankPlaces, durations, mealContext, countAreas, hotelDestination, lateReturn, daySchedule, restoreState, encodeShare, decodeShare, summarizeState, hasUserData, formatItineraryText};
})(globalThis);
