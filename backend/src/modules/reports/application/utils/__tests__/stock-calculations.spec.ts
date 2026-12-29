import {
  allocateSupplierDebt,
  batchUrgencyOf,
  buildCoPurchasePairs,
  capitalDaysOf,
  classifyAbc,
  coverageOf,
  deadStockUrgencyOf,
  inventoryCapitalOf,
  isMonthlyReviewPeriod,
  isPreSeasonWindow,
  leadTimeOf,
  repurchaseGroups,
  sameMonthForecast,
  seasonalIndexOf,
} from '../stock-calculations';

describe('coverageOf (F7–F11)', () => {
  it('tồn 6, bán 84/28 ngày, NCC chưa có lịch sử → 3/ngày, đủ 2 ngày, thiếu 15, điểm đặt lại 30', () => {
    expect(coverageOf({ onHand: 6, soldQty: 84, windowDays: 28, leadAvgDays: null })).toEqual({
      dailyRate: 3,
      daysOfCover: 2,
      leadTimeDays: 7,
      leadTimeSource: 'G2',
      shortageQty: 15,
      reorderPoint: 30,
      belowReorderPoint: true,
      belowReorderBy: 24,
      slowMover: false,
      status: 'SAP_THIEU',
    });
  });

  it('hết hàng mà còn bán → HET_HANG, thiếu đúng số bán trong thời gian chờ', () => {
    const r = coverageOf({ onHand: 0, soldQty: 84, windowDays: 28, leadAvgDays: null });
    expect(r.status).toBe('HET_HANG');
    expect(r.shortageQty).toBe(21);
  });

  it('tồn 300, bán 3/ngày → đủ 100 ngày (> 90) → THUA, không thiếu', () => {
    const r = coverageOf({ onHand: 300, soldQty: 84, windowDays: 28, leadAvgDays: null });
    expect(r).toMatchObject({ daysOfCover: 100, status: 'THUA', shortageQty: 0, belowReorderPoint: false });
  });

  it('thời gian chờ lấy từ lịch sử: chờ 4,5 ngày, bán 2/ngày, tồn 5 → thiếu (4,5 − 2,5) × 2 = 4', () => {
    const r = coverageOf({ onHand: 5, soldQty: 56, windowDays: 28, leadAvgDays: 4.5 });
    expect(r).toMatchObject({ dailyRate: 2, daysOfCover: 2.5, leadTimeDays: 4.5, leadTimeSource: 'lich_su', shortageQty: 4, reorderPoint: 15 });
  });

  it('còn tồn mà không bán → KHONG_BAN, không có số ngày, không đặt lại', () => {
    const r = coverageOf({ onHand: 5, soldQty: 0, windowDays: 28, leadAvgDays: null });
    expect(r).toMatchObject({ dailyRate: 0, daysOfCover: null, shortageQty: 0, reorderPoint: 0, belowReorderPoint: false, status: 'KHONG_BAN' });
  });

  it('leadTimeOf: chưa có lịch sử dùng G2 = 7 ngày', () => {
    expect(leadTimeOf(null)).toEqual({ days: 7, source: 'G2' });
    expect(leadTimeOf(5.04)).toEqual({ days: 5, source: 'lich_su' });
  });
});

describe('classifyAbc (G4: 80/15/5)', () => {
  it('doanh thu 500/300/100/60/40 → A A B B C; món chạm đúng 80% rơi vào B', () => {
    const items = [40, 500, 100, 300, 60].map((revenue, i) => ({ revenue, id: i }));
    const ranked = classifyAbc(items);
    expect(ranked.map((r) => r.revenue)).toEqual([500, 300, 100, 60, 40]);
    expect(ranked.map((r) => r.abcClass)).toEqual(['A', 'A', 'B', 'B', 'C']);
    expect(ranked.map((r) => r.cumulativePercent)).toEqual([50, 80, 90, 96, 100]);
    expect(ranked[0].sharePercent).toBe(50);
  });

  it('không có doanh thu thì tất cả là C', () => {
    expect(classifyAbc([{ revenue: 0 }]).map((r) => r.abcClass)).toEqual(['C']);
  });
});

describe('vốn, cận date, hàng chết', () => {
  it('F12: 6 × 240.000 + 10 × 100.000 = 2.440.000; bằng 61 ngày giá vốn khi 30 ngày bán giá vốn 1,2 tr', () => {
    const capital = inventoryCapitalOf([
      { quantity: 6, costPrice: 240_000 },
      { quantity: 10, costPrice: 100_000 },
    ]);
    expect(capital).toBe(2_440_000);
    expect(capitalDaysOf(capital, 1_200_000, 30)).toBe(61);
    expect(capitalDaysOf(capital, 0, 30)).toBeNull();
  });

  it('mức gấp của lô: hết hạn, còn ≤ 30 ngày, bán không kịp, bán kịp', () => {
    expect(batchUrgencyOf(-1, 5, 3)).toBe('HET_HAN');
    expect(batchUrgencyOf(20, 30, 3)).toBe('GAP');
    expect(batchUrgencyOf(60, 300, 3)).toBe('GAP');
    expect(batchUrgencyOf(60, 30, 3)).toBe('CHU_Y');
    expect(batchUrgencyOf(60, 30, 0)).toBe('GAP');
  });

  it('hàng không bán: chưa từng bán hoặc ≥ 90 ngày là GAP, còn lại CHU_Y', () => {
    expect(deadStockUrgencyOf(null)).toBe('GAP');
    expect(deadStockUrgencyOf(90)).toBe('GAP');
    expect(deadStockUrgencyOf(45)).toBe('CHU_Y');
  });
});

describe('allocateSupplierDebt (G1: nhận + 30 ngày)', () => {
  const receipts = [
    { supplierId: 's1', supplierName: 'NCC 1', receivedDay: '2026-10-20', amount: 200 },
    { supplierId: 's1', supplierName: 'NCC 1', receivedDay: '2026-09-15', amount: 100 },
    { supplierId: 's1', supplierName: 'NCC 1', receivedDay: '2026-11-20', amount: 300 },
    { supplierId: 's2', supplierName: 'NCC 2', receivedDay: '2026-11-01', amount: 80 },
  ];

  it('đã trả 150 bù phiếu cũ trước: còn nợ 450, quá hạn 150 (phiếu 20/10 hạn 19/11), 300 đến hạn trong 30 ngày; NCC trả đủ thì bỏ', () => {
    const result = allocateSupplierDebt(receipts, new Map([['s1', 150], ['s2', 80]]), '2026-11-28', 30);
    expect(result).toEqual([
      { supplierId: 's1', supplierName: 'NCC 1', balance: 450, overdue: 150, dueInHorizon: 300, dueLater: 0, nextDueDay: '2026-11-19' },
    ]);
  });

  it('phiếu có hạn sau mốc 30 ngày thì vào dueLater', () => {
    const [d] = allocateSupplierDebt(receipts.slice(3), new Map(), '2026-11-28', 1);
    expect(d).toMatchObject({ balance: 80, overdue: 0, dueInHorizon: 0, dueLater: 80, nextDueDay: '2026-12-01' });
  });
});

describe('buildCoPurchasePairs', () => {
  it('support, confidence, lift tính tay; bỏ cặp gần như độc lập và cặp ít đơn', () => {
    const products = new Map([['a', 100], ['b', 50], ['c', 400]]);
    const pairs = [
      { aId: 'a', aName: 'A', bId: 'b', bName: 'B', orders: 30 },
      { aId: 'a', aName: 'A', bId: 'c', bName: 'C', orders: 40 },
      { aId: 'b', aName: 'B', bId: 'c', bName: 'C', orders: 2 },
    ];
    const result = buildCoPurchasePairs(pairs, products, 1000, 3);
    expect(result).toEqual([
      { aId: 'a', aName: 'A', bId: 'b', bName: 'B', orders: 30, support: 0.03, confidenceAtoB: 0.3, confidenceBtoA: 0.6, lift: 6 },
    ]);
  });
});

describe('kỳ tổng kết, trước mùa, chỉ số mùa', () => {
  it('kỳ tổng kết tháng: ngày 26 đến ngày 5', () => {
    expect(['2026-11-26', '2026-11-30', '2026-12-05'].map(isMonthlyReviewPeriod)).toEqual([true, true, true]);
    expect(['2026-11-25', '2026-12-06'].map(isMonthlyReviewPeriod)).toEqual([false, false]);
  });

  it('trước mùa: 28–42 ngày trước ngày 1 của tháng cao điểm', () => {
    expect(isPreSeasonWindow('2026-11-03', '2026-12')).toBe(true);
    expect(isPreSeasonWindow('2026-10-20', '2026-12')).toBe(true);
    expect(isPreSeasonWindow('2026-10-19', '2026-12')).toBe(false);
    expect(isPreSeasonWindow('2026-11-04', '2026-12')).toBe(false);
  });

  it('chỉ số mùa = 220 ÷ trung bình 110 = 2; thiếu 12 tháng thì null', () => {
    const series = [...Array(11).fill(100), 220];
    expect(seasonalIndexOf(220, series)).toBe(2);
    expect(seasonalIndexOf(220, series.slice(1))).toBeNull();
  });

  it('dự báo cùng kỳ: 520 tr × 1,1 = 572 tr', () => {
    expect(sameMonthForecast(520_000_000, 0.1)).toBe(572_000_000);
  });
});

describe('repurchaseGroups (F16)', () => {
  it('thành viên hạng Vàng 2/4 mua lại, khách quầy 1/5, chung 3/9', () => {
    const gold = { tierId: 't1', tierName: 'Vàng', isMember: true };
    const walk = { tierId: null, tierName: null, isMember: false };
    const rows = [
      ...[3, 1, 2, 1].map((frequency) => ({ frequency, ...gold })),
      ...[1, 1, 1, 2, 1].map((frequency) => ({ frequency, ...walk })),
    ];
    const g = repurchaseGroups(rows);
    expect(g.overall).toMatchObject({ customers: 9, repeaters: 3, repurchaseRate: 33.3 });
    expect(g.byMembership.map((x) => [x.key, x.repurchaseRate])).toEqual([['walk_in', 20], ['member', 50]]);
    expect(g.byTier).toEqual([{ key: 't1', name: 'Vàng', customers: 4, repeaters: 2, repurchaseRate: 50 }]);
  });

  it('không có khách thì overall rỗng', () => {
    expect(repurchaseGroups([]).overall).toMatchObject({ customers: 0, repurchaseRate: 0 });
  });
});
