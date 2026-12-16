(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TravelTools = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_RATES = {
    JPY: 0.215,
    KRW: 0.0235,
    TWD: 1,
  };

  const BUSAN_PASS_PLANS = [
    { id: '24h', label: '24 小時無限通票', priceKrw: 55000, maxSpots: Infinity },
    { id: '48h', label: '48 小時無限通票', priceKrw: 85000, maxSpots: Infinity },
    { id: 'big3', label: 'BIG 3 精選票（3 處）', priceKrw: 45000, maxSpots: 3 },
    { id: 'big5', label: 'BIG 5 精選票（5 處）', priceKrw: 65000, maxSpots: 5 },
  ];

  function roundMoney(n) {
    return Math.round(Number(n || 0));
  }

  /**
   * 2026 Japan (new Nov 2026 airport refund system) & Korea tax-free calculator.
   * @param {{country:'JP'|'KR', amount:number, category?:'general'|'food', feePct?:number, totalTripKrw?:number}} opts
   */
  function calculateTaxFree(opts) {
    const country = opts && opts.country === 'KR' ? 'KR' : 'JP';
    const amount = Math.max(0, Number(opts && opts.amount) || 0);
    const feePct = Math.max(0, Math.min(5, Number(opts && opts.feePct) || 0));

    if (country === 'JP') {
      const taxRate = opts && opts.category === 'food' ? 0.08 : 0.10;
      const preTax = Math.round(amount / (1 + taxRate));
      const minPreTax = 5000;
      const minTaxIncl = Math.ceil(minPreTax * (1 + taxRate));
      const eligible = preTax >= minPreTax;
      const grossRefund = eligible ? amount - preTax : 0;
      const handlingFee = eligible ? Math.round(amount * (feePct / 100)) : 0;
      const netRefund = Math.max(0, grossRefund - handlingFee);
      const shortfallPreTax = eligible ? 0 : Math.max(0, minPreTax - preTax);

      return {
        country: 'JP',
        currency: 'JPY',
        eligible,
        amount: roundMoney(amount),
        preTax,
        taxRatePct: Math.round(taxRate * 100),
        minThresholdLabel: `單店未稅 ¥5,000（含稅約 ¥${minTaxIncl.toLocaleString('en-US')}）`,
        shortfall: shortfallPreTax,
        grossRefund: roundMoney(grossRefund),
        handlingFee: roundMoney(handlingFee),
        netRefund: roundMoney(netRefund),
        finalCost: roundMoney(amount - netRefund),
        ruleBadge: '2026/11 日本機場退稅新制',
        notices: [
          '2026 年 11 月起改採「先含稅結帳、離境前機場海關查驗退稅」新制，不再於店內封裝消耗品免稅袋，也取消 50 萬日圓消耗品上限。',
          eligible
            ? '已達單店未稅 ¥5,000 門檻！請務必於結帳出示護照登記免稅紀錄，離境前在機場過海關驗證即可入帳（信用卡／電子支付或現金）。'
            : `距離未稅 ¥5,000 門檻還差約未稅 ¥${shortfallPreTax.toLocaleString('en-US')}，同店湊滿即可退稅。`,
        ],
      };
    }

    // Korea tax refund rules (2024+ standard: single receipt ₩15,000+, instant refund up to ₩1,000,000 per receipt / ₩5,000,000 per trip)
    const minKrw = 15000;
    const instantMaxSingle = 1000000;
    const instantMaxTrip = 5000000;
    const totalTripKrw = Math.max(amount, Number(opts && opts.totalTripKrw) || amount);
    const eligible = amount >= minKrw;

    // Korea VAT is 10%, effective refund after agency fee is typically ~6.5%–8% tiered
    let effectivePct = 0;
    if (eligible) {
      if (amount < 30000) effectivePct = 0.065;
      else if (amount < 100000) effectivePct = 0.07;
      else effectivePct = 0.075;
    }
    const netRefund = eligible ? Math.round((amount * effectivePct) / 100) * 100 : 0;
    const instantEligible = eligible && amount < instantMaxSingle && totalTripKrw <= instantMaxTrip;
    const shortfall = eligible ? 0 : Math.max(0, minKrw - amount);

    const notices = [];
    if (!eligible) {
      notices.push(`距離韓國單筆退稅門檻 ₩15,000 還差 ₩${shortfall.toLocaleString('en-US')}。`);
    } else if (instantEligible) {
      notices.push('符合「現場立即退稅」條件（單筆 ₩15,000–₩999,999 且單趟累計 ≤ ₩500 萬）！結帳出示護照可直接扣稅，最省事。');
    } else {
      notices.push('超過單筆 ₩100 萬或單趟 ₩500 萬現場即退上限，請改持退稅單於仁川／金海／濟州機場海關與自助機辦理退稅。');
    }
    notices.push('單筆超過 ₩75,000 或需機場海關查驗之商品，託運前請先於出境大廳掃描退稅機確認是否須人工查驗。');

    return {
      country: 'KR',
      currency: 'KRW',
      eligible,
      instantEligible,
      amount: roundMoney(amount),
      preTax: roundMoney(amount / 1.1),
      taxRatePct: 10,
      minThresholdLabel: '單筆含稅滿 ₩15,000（現場即退單筆 < ₩100 萬）',
      shortfall: roundMoney(shortfall),
      grossRefund: netRefund,
      handlingFee: 0,
      netRefund,
      finalCost: roundMoney(amount - netRefund),
      ruleBadge: instantEligible ? '可現場即退（出示護照）' : eligible ? '須機場退稅' : '未達退稅門檻',
      notices,
    };
  }

  /**
   * Minimal-transfer multi-currency trip expense splitter (no login needed).
   * @param {{members:string[], expenses:Array<{title:string, payer:string, amount:number, currency:'JPY'|'KRW'|'TWD', participants?:string[]}>, rates?:{JPY?:number, KRW?:number}}} input
   */
  function settleExpenses(input) {
    const members = Array.from(
      new Set((input && Array.isArray(input.members) ? input.members : []).map((m) => String(m || '').trim()).filter(Boolean))
    );
    const rates = {
      JPY: Number(input && input.rates && input.rates.JPY) > 0 ? Number(input.rates.JPY) : DEFAULT_RATES.JPY,
      KRW: Number(input && input.rates && input.rates.KRW) > 0 ? Number(input.rates.KRW) : DEFAULT_RATES.KRW,
      TWD: 1,
    };
    const expenses = Array.isArray(input && input.expenses) ? input.expenses : [];

    const balances = {};
    const paidByMember = {};
    const shareByMember = {};
    members.forEach((m) => {
      balances[m] = 0;
      paidByMember[m] = 0;
      shareByMember[m] = 0;
    });

    let totalTwd = 0;
    const totalsByCurrency = { JPY: 0, KRW: 0, TWD: 0 };

    expenses.forEach((exp) => {
      const amount = Number(exp && exp.amount);
      if (!(amount > 0)) return;
      const cur = rates[exp.currency] ? exp.currency : 'TWD';
      const payer = String(exp.payer || '').trim();
      if (!members.includes(payer)) return;
      const rawParts = Array.isArray(exp.participants) && exp.participants.length
        ? exp.participants.filter((p) => members.includes(p))
        : members;
      const participants = rawParts.length ? rawParts : members;
      const twd = amount * rates[cur];
      const perHead = twd / participants.length;

      totalsByCurrency[cur] += amount;
      totalTwd += twd;
      paidByMember[payer] += twd;
      balances[payer] += twd;
      participants.forEach((p) => {
        shareByMember[p] += perHead;
        balances[p] -= perHead;
      });
    });

    const creditors = [];
    const debtors = [];
    members.forEach((m) => {
      const bal = Math.round(balances[m]);
      if (bal > 1) creditors.push({ name: m, amount: bal });
      else if (bal < -1) debtors.push({ name: m, amount: -bal });
    });

    creditors.sort((a, b) => b.amount - a.amount);
    debtors.sort((a, b) => b.amount - a.amount);

    const transfers = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const pay = Math.min(debtors[i].amount, creditors[j].amount);
      if (pay > 0) {
        transfers.push({
          from: debtors[i].name,
          to: creditors[j].name,
          amountTwd: roundMoney(pay),
        });
      }
      debtors[i].amount -= pay;
      creditors[j].amount -= pay;
      if (debtors[i].amount <= 1) i += 1;
      if (creditors[j].amount <= 1) j += 1;
    }

    return {
      members,
      rates,
      totalTwd: roundMoney(totalTwd),
      totalsByCurrency: {
        JPY: roundMoney(totalsByCurrency.JPY),
        KRW: roundMoney(totalsByCurrency.KRW),
        TWD: roundMoney(totalsByCurrency.TWD),
      },
      summary: members.map((m) => ({
        name: m,
        paidTwd: roundMoney(paidByMember[m]),
        shareTwd: roundMoney(shareByMember[m]),
        netTwd: roundMoney(balances[m]),
      })),
      transfers,
    };
  }

  function formatSplitForLine(settlement, tripTitle) {
    const title = tripTitle ? `${tripTitle}｜` : '';
    const lines = [
      `💰 ${title}公費分帳結算（Easy to Go）`,
      `總支出：約 NT$${settlement.totalTwd.toLocaleString('en-US')}`,
    ];
    const parts = [];
    if (settlement.totalsByCurrency.JPY > 0) parts.push(`¥${settlement.totalsByCurrency.JPY.toLocaleString('en-US')}（匯率 ${settlement.rates.JPY}）`);
    if (settlement.totalsByCurrency.KRW > 0) parts.push(`₩${settlement.totalsByCurrency.KRW.toLocaleString('en-US')}（匯率 ${settlement.rates.KRW}）`);
    if (settlement.totalsByCurrency.TWD > 0) parts.push(`NT$${settlement.totalsByCurrency.TWD.toLocaleString('en-US')}`);
    if (parts.length) lines.push(`幣別明細：${parts.join(' ＋ ')}`);

    lines.push('');
    lines.push('📌 最少轉帳結清方式：');
    if (!settlement.transfers.length) {
      lines.push('大家已經平帳，無須轉帳 🎉');
    } else {
      settlement.transfers.forEach((t) => {
        lines.push(`• ${t.from} 轉給 ${t.to}：NT$${t.amountTwd.toLocaleString('en-US')}`);
      });
    }
    return lines.join('\n');
  }

  /**
   * Visit Busan Pass breakeven calculator.
   * @param {Array<{id:string, name_zh_hant:string, valueKrw:number}>} selectedSpots
   * @param {string} planId
   */
  function evaluateBusanPass(selectedSpots, planId) {
    const plan = BUSAN_PASS_PLANS.find((p) => p.id === planId) || BUSAN_PASS_PLANS[0];
    const sorted = (selectedSpots || [])
      .map((s) => ({
        id: s.id,
        name: s.name_zh_hant || s.name || s.id,
        valueKrw: Math.max(0, Number(s.valueKrw || (s.practical && s.practical.busan_pass_value_krw) || 0)),
      }))
      .filter((s) => s.valueKrw > 0)
      .sort((a, b) => b.valueKrw - a.valueKrw);

    const counted = Number.isFinite(plan.maxSpots) ? sorted.slice(0, plan.maxSpots) : sorted;
    const totalValueKrw = counted.reduce((sum, s) => sum + s.valueKrw, 0);
    const savingsKrw = totalValueKrw - plan.priceKrw;
    return {
      plan,
      countedSpots: counted,
      totalValueKrw,
      savingsKrw,
      worthIt: savingsKrw > 0,
      savingsTwd: roundMoney(savingsKrw * DEFAULT_RATES.KRW),
    };
  }

  return {
    DEFAULT_RATES,
    BUSAN_PASS_PLANS,
    calculateTaxFree,
    settleExpenses,
    formatSplitForLine,
    evaluateBusanPass,
  };
}));
