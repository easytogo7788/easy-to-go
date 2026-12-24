(function (root) {
  'use strict';

  function buildCardModel(state, byId, options = {}) {
    const T = root.TripUtils;
    const includeFlights = Boolean(options.includeFlights);
    const includeHotels = Boolean(options.includeHotels);
    const includeNotes = Boolean(options.includeNotes);
    const tr = state?.trip || {};
    const region = T.tripRegionCode(state, byId);
    const title = region === 'korea' ? '韓國自由行行程' : region === 'jpkr' ? '日韓自由行行程' : '日本自由行行程';
    const count = T.dateCount(tr.start, tr.end);
    const subtitle = count
      ? `${tr.start} ～ ${tr.end}（${count} 天）· ${tr.people || '2 位旅人'}`
      : `共 ${(state?.days || []).length} 天 · ${tr.people || '2 位旅人'}`;
    const metaLines = [];
    if (includeFlights && (tr.flightOut || tr.landing)) {
      metaLines.push(`去程：${[T.AIRPORTS[tr.arrivalAirport]?.label, tr.flightOut, tr.landing ? tr.landing.replace('T', ' ') : ''].filter(Boolean).join(' · ')}`);
    }
    if (includeFlights && (tr.flightBack || tr.departure)) {
      metaLines.push(`回程：${[T.AIRPORTS[tr.departureAirport]?.label, tr.flightBack, tr.departure ? tr.departure.replace('T', ' ') : ''].filter(Boolean).join(' · ')}`);
    }
    if (includeHotels) {
      for (const city of [...new Set(T.cityPlan(tr).map(row => row.city))]) {
        const h = T.cityHotel(tr, city);
        const fields = [h.hotelName, h.hotelArea, h.hotelAddress].filter(Boolean);
        if (fields.length) metaLines.push(`${city}住宿：${fields.join(' · ')}`);
      }
    }
    const days = (state?.days || []).map((items, i) => {
      const date = count ? T.dateAt(tr.start, i) : '';
      const city = T.dayCity(tr, i);
      const totals = T.durations(items);
      const stops = items.map((item, idx) => {
        if (T.isMeal(item)) {
          return { num: idx + 1, label: T.MEALS[item.meal].label, meta: `${item.mins} 分`, isMeal: true };
        }
        if (T.isCustom(item)) {
          const extra = [item.area, includeNotes ? item.note : '', `${item.mins} 分`].filter(Boolean).join(' · ');
          return { num: idx + 1, label: `[自訂] ${item.name}`, meta: extra, isCustom: true };
        }
        const p = byId?.get(item.id);
        return {
          num: idx + 1,
          label: p?.name_zh_hant || item.id,
          meta: [p?.area, `${item.mins} 分`].filter(Boolean).join(' · ')
        };
      });
      return {
        index: i + 1,
        city,
        date,
        summary: `地點 ${totals.places} 分${totals.meals ? ` · 用餐 ${totals.meals} 分` : ''}`,
        stops
      };
    });
    return { region, title, subtitle, metaLines, days };
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const chars = Array.from(String(text || ''));
    const lines = [];
    let current = '';
    for (const ch of chars) {
      const next = current + ch;
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [''];
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderItineraryCanvas(state, byId, options = {}) {
    const model = buildCardModel(state, byId, options);
    const W = 1080;
    const PAD = 56;
    const INNER = W - PAD * 2;
    const FONT = '-apple-system, BlinkMacSystemFont, "PingFang TC", "Microsoft JhengHei", sans-serif';
    const MAX_CANVAS_H = 4200;

    const measureCanvas = document.createElement('canvas');
    measureCanvas.width = W;
    measureCanvas.height = 100;
    const mctx = measureCanvas.getContext('2d');

    let headerH = 224;
    if (model.metaLines.length) headerH += 24 + model.metaLines.length * 32;

    const dayLayouts = [];
    let yCursor = headerH + 28;
    let truncatedDays = 0;

    for (const day of model.days) {
      let blockH = 88;
      const stopRows = [];
      if (!day.stops.length) {
        blockH += 44;
      } else {
        for (const st of day.stops) {
          mctx.font = `700 28px ${FONT}`;
          const titleLines = wrapCanvasText(mctx, `${st.num}. ${st.label}`, INNER - 88);
          mctx.font = `500 22px ${FONT}`;
          const metaLines = st.meta ? wrapCanvasText(mctx, st.meta, INNER - 122) : [];
          const rowH = titleLines.length * 36 + metaLines.length * 28 + 20;
          stopRows.push({ st, titleLines, metaLines, rowH });
          blockH += rowH;
        }
      }
      blockH += 18;
      if (yCursor + blockH + 130 > MAX_CANVAS_H && dayLayouts.length > 0) {
        truncatedDays = model.days.length - dayLayouts.length;
        break;
      }
      dayLayouts.push({ day, stopRows, y: yCursor, h: blockH });
      yCursor += blockH + 24;
    }

    const totalH = Math.min(MAX_CANVAS_H, yCursor + (truncatedDays ? 54 : 0) + 108);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');

    // Warm editorial background
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(0, 0, W, totalH);

    // Top boarding-pass header card
    roundRectPath(ctx, PAD, 44, INNER, headerH - 44, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E8E2D5';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Accent strip
    roundRectPath(ctx, PAD, 44, INNER, 12, 6);
    ctx.fillStyle = model.region === 'korea' ? '#2F5D8A' : '#B5443A';
    ctx.fill();

    ctx.fillStyle = '#6D675E';
    ctx.font = `800 20px ${FONT}`;
    ctx.fillText('EASY TO GO · 個人旅行筆記', PAD + 34, 96);

    ctx.fillStyle = '#1E1D1B';
    ctx.font = `900 44px ${FONT}`;
    ctx.fillText(model.title, PAD + 34, 150);

    ctx.fillStyle = '#6D675E';
    ctx.font = `600 25px ${FONT}`;
    ctx.fillText(model.subtitle, PAD + 34, 192);

    if (model.metaLines.length) {
      ctx.strokeStyle = '#EFE9DD';
      ctx.beginPath();
      ctx.moveTo(PAD + 34, 212);
      ctx.lineTo(W - PAD - 34, 212);
      ctx.stroke();
      ctx.fillStyle = '#4A453E';
      ctx.font = `500 22px ${FONT}`;
      model.metaLines.forEach((line, idx) => {
        const clipped = wrapCanvasText(ctx, line, INNER - 68)[0];
        ctx.fillText(clipped, PAD + 34, 246 + idx * 32);
      });
    }

    // Day cards
    for (const layout of dayLayouts) {
      const { day, stopRows, y, h } = layout;
      roundRectPath(ctx, PAD, y, INNER, h, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#E8E2D5';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Day pill
      const isKr = root.TripUtils.KR_CITIES.has(day.city);
      roundRectPath(ctx, PAD + 28, y + 22, 168, 42, 21);
      ctx.fillStyle = isKr ? '#EAF0F7' : '#FCECEB';
      ctx.fill();
      ctx.fillStyle = isKr ? '#2F5D8A' : '#8C2F27';
      ctx.font = `800 22px ${FONT}`;
      ctx.fillText(`第 ${day.index} 天 · ${day.city}`, PAD + 44, y + 51);

      ctx.fillStyle = '#6D675E';
      ctx.font = `600 22px ${FONT}`;
      const rightLabel = `${day.date ? `${day.date} · ` : ''}${day.summary}`;
      ctx.fillText(rightLabel, PAD + 214, y + 51);

      let sy = y + 92;
      if (!stopRows.length) {
        ctx.fillStyle = '#8C857B';
        ctx.font = `500 24px ${FONT}`;
        ctx.fillText('（尚未安排地點）', PAD + 34, sy + 20);
      } else {
        for (const row of stopRows) {
          ctx.fillStyle = row.st.isMeal ? '#5C6F4E' : '#1E1D1B';
          ctx.font = `700 28px ${FONT}`;
          row.titleLines.forEach((line, li) => {
            ctx.fillText(line, PAD + 34, sy + 26 + li * 36);
          });
          let my = sy + 26 + row.titleLines.length * 36 - 4;
          if (row.metaLines.length) {
            ctx.fillStyle = '#6D675E';
            ctx.font = `500 22px ${FONT}`;
            row.metaLines.forEach((line, mi) => {
              ctx.fillText(line, PAD + 68, my + mi * 28);
            });
          }
          sy += row.rowH;
        }
      }
    }

    if (truncatedDays > 0) {
      ctx.fillStyle = '#8C2F27';
      ctx.font = `700 24px ${FONT}`;
      ctx.fillText(`⋯ 其餘 ${truncatedDays} 天行程請開啟 Easy to Go 網頁或文字版查看`, PAD + 10, yCursor + 26);
    }

    // Footer watermark
    const footY = totalH - 46;
    ctx.strokeStyle = '#E8E2D5';
    ctx.beginPath();
    ctx.moveTo(PAD, footY - 34);
    ctx.lineTo(W - PAD, footY - 34);
    ctx.stroke();
    ctx.fillStyle = '#6D675E';
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText('Easy to Go · 個人旅行筆記｜easytogo-jp.pages.dev（免費・免登入・零廣告）', PAD, footY);

    return { canvas, model };
  }

  root.ItineraryCard = { buildCardModel, renderItineraryCanvas };
})(globalThis);
