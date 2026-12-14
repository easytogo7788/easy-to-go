(function (root) {
  'use strict';
  const DAY = 86_400_000;
  const MAX_DAYS = 14;
  const HOTEL_AREAS = Object.freeze(['上野・淺草','新宿','澀谷・原宿','東京站・銀座','池袋','台場・舞濱','其他']);
  const MEALS = Object.freeze({lunch:{label:'午餐', mins:60}, dinner:{label:'晚餐', mins:90}});
  const isMeal = item => Object.hasOwn(MEALS, item?.meal);
  const validMinutes = (mins, fallback) => Number.isInteger(mins) && mins >= 5 && mins <= 1440 ? mins : fallback;
  const LEGACY_IDS = {t1:'tokyo-01', t2:'tokyo-34', t4:'tokyo-16', t5:'tokyo-17', t6:'tokyo-18'};
  const AIRPORTS = {NRT:{label:'成田國際機場 NRT', query:'成田国際空港'}, HND:{label:'羽田機場 HND', query:'東京国際空港 羽田空港'}};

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
  function rankPlaces(places, main, secondary, editorial) {
    const priority = new Map(editorial.map((id,index) => [id,index]));
    const rank = id => priority.get(id) ?? editorial.length;
    const overlap = p => secondary ? Number(p.tags.includes(secondary)) : 0;
    return places.filter(p => !main || p.tags.includes(main))
      .sort((a,b) => overlap(b) - overlap(a) || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  }
  function durations(items) {
    return items.reduce((sum,item) => {
      sum[isMeal(item) ? 'meals' : 'places'] += item.mins;
      return sum;
    }, {places:0, meals:0});
  }
  function mealContext(items, index, byId) {
    for (let i = index - 1; i >= 0; i--) {
      const place = byId.get(items[i].id);
      if (place) return {area:place.area, hint:place.dining_hint, url:search(`${place.map_query} 周辺 レストラン`)};
    }
    return null;
  }
  function countAreas(items, byId) {
    return new Set(items.filter(item=>!isMeal(item)).map(item=>byId.get(item.id)?.planning_area).filter(Boolean)).size;
  }
  function hotelDestination(trip) {
    return trip.hotelAddress?.trim() || (trip.hotelName?.trim() ? `${trip.hotelName.trim()} 東京` : '');
  }
  function lateReturn(items, byId, trip, hasNightSuggestion) {
    if (!HOTEL_AREAS.includes(trip.hotelArea)) return null;
    const stops = items.filter(item=>!isMeal(item)).map(item=>byId.get(item.id)).filter(Boolean);
    if (!hasNightSuggestion && !stops.some(place=>place.evening_activity || place.tags?.includes('夜景・展望台'))) return null;
    return {area:trip.hotelArea, url:directions(stops.at(-1)?.map_query || '',hotelDestination(trip))};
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
  function restoreState(raw, places) {
    const valid = new Map(places.map(p => [p.id, p]));
    const source = raw?.trip || {};
    const value = k => typeof source[k] === 'string' ? source[k] : '';
    const airport = k => value(k).match(/\b(NRT|HND)\b/)?.[1] || '';
    const trip = {
      start:value('start'), end:value('end'), people:value('people') || '2 位旅人',
      arrivalAirport:airport('arrivalAirport'), departureAirport:airport('departureAirport'),
      landing:addMinutes(value('landing') || value('arrival'), 0), departure:addMinutes(value('departure'), 0),
      flightOut:value('flightOut'), flightBack:value('flightBack'), hotelName:value('hotelName'), hotelAddress:value('hotelAddress'),
      hotelArea:HOTEL_AREAS.includes(value('hotelArea')) ? value('hotelArea') : ''
    };
    let days = (Array.isArray(raw?.days) ? raw.days : []).slice(0, MAX_DAYS).map(day => {
      const seen = new Set();
      const meals = new Set();
      return (Array.isArray(day) ? day : []).flatMap(item => {
        if (isMeal(item)) {
          if (meals.has(item.meal)) return [];
          meals.add(item.meal);
          return [{meal:item.meal, mins:validMinutes(item.mins,MEALS[item.meal].mins)}];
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
    return {trip, days, day:Math.max(0, Math.min(days.length - 1, Number.isInteger(raw?.day) ? raw.day : 0))};
  }
  root.TripUtils = {MAX_DAYS, AIRPORTS, MEALS, HOTEL_AREAS, isMeal, dateAt, dateCount, reconcileDays, addMinutes, flightForDay, dayWarnings, directions, search, rankPlaces, durations, mealContext, countAreas, hotelDestination, lateReturn, daySchedule, restoreState};
})(globalThis);
