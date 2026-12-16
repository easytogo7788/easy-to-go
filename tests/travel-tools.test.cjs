const test = require('node:test');
const assert = require('node:assert/strict');
const TravelTools = require('../dist/travel-tools.js');

test('2026 Japan tax-free calculator checks ¥5,000 pre-tax threshold and food vs general rates', () => {
  const below = TravelTools.calculateTaxFree({ country: 'JP', amount: 5000, category: 'general' });
  assert.equal(below.eligible, false);
  assert.equal(below.netRefund, 0);
  assert.ok(below.shortfall > 0);

  const general = TravelTools.calculateTaxFree({ country: 'JP', amount: 11000, category: 'general' });
  assert.equal(general.eligible, true);
  assert.equal(general.preTax, 10000);
  assert.equal(general.netRefund, 1000);

  const food = TravelTools.calculateTaxFree({ country: 'JP', amount: 10800, category: 'food', feePct: 1.5 });
  assert.equal(food.eligible, true);
  assert.equal(food.preTax, 10000);
  assert.equal(food.grossRefund, 800);
  assert.ok(food.netRefund < 800 && food.netRefund > 600);
});

test('Korea tax-free calculator distinguishes instant refund vs airport refund thresholds', () => {
  const low = TravelTools.calculateTaxFree({ country: 'KR', amount: 12000 });
  assert.equal(low.eligible, false);
  assert.equal(low.shortfall, 3000);

  const instant = TravelTools.calculateTaxFree({ country: 'KR', amount: 120000 });
  assert.equal(instant.eligible, true);
  assert.equal(instant.instantEligible, true);
  assert.ok(instant.netRefund >= 8000);

  const airport = TravelTools.calculateTaxFree({ country: 'KR', amount: 1200000 });
  assert.equal(airport.eligible, true);
  assert.equal(airport.instantEligible, false);
});

test('Multi-currency expense splitter minimizes transfers and formats LINE summary', () => {
  const res = TravelTools.settleExpenses({
    members: ['小明', '阿美', '阿強'],
    rates: { JPY: 0.2, KRW: 0.025 },
    expenses: [
      { title: '一蘭拉麵', payer: '小明', amount: 6000, currency: 'JPY' }, // 1200 TWD -> 400 each
      { title: '首爾烤肉', payer: '阿美', amount: 60000, currency: 'KRW' }, // 1500 TWD -> 500 each
      { title: '機場接送', payer: '小明', amount: 900, currency: 'TWD' }, // 900 TWD -> 300 each
    ],
  });
  // Total = 3600 TWD -> 1200 each. 小明 paid 2100 (+900), 阿美 paid 1500 (+300), 阿強 paid 0 (-1200)
  assert.equal(res.totalTwd, 3600);
  assert.equal(res.transfers.length, 2);
  assert.deepEqual(res.transfers[0], { from: '阿強', to: '小明', amountTwd: 900 });
  assert.deepEqual(res.transfers[1], { from: '阿強', to: '阿美', amountTwd: 300 });

  const msg = TravelTools.formatSplitForLine(res, '東京 5 天');
  assert.match(msg, /阿強 轉給 小明：NT\$900/);
  assert.match(msg, /¥6,000/);
});

test('Visit Busan Pass evaluator computes savings and respects BIG 3 cap', () => {
  const spots = [
    { id: 'busan-02', name_zh_hant: 'X the SKY', valueKrw: 27000 },
    { id: 'busan-21', name_zh_hant: 'Skyline Luge', valueKrw: 29000 },
    { id: 'busan-20', name_zh_hant: '釜山樂天世界', valueKrw: 47000 },
    { id: 'busan-12', name_zh_hant: 'Spa Land', valueKrw: 23000 },
  ];
  const r24 = TravelTools.evaluateBusanPass(spots, '24h');
  assert.equal(r24.totalValueKrw, 126000);
  assert.equal(r24.savingsKrw, 71000);
  assert.equal(r24.worthIt, true);

  const big3 = TravelTools.evaluateBusanPass(spots, 'big3');
  assert.equal(big3.countedSpots.length, 3);
  assert.equal(big3.totalValueKrw, 47000 + 29000 + 27000);
  assert.equal(big3.worthIt, true);
});
