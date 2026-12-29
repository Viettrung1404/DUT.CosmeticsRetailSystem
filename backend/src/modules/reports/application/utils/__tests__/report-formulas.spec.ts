import {
  averageOrderValueOf,
  breakEvenRevenue,
  compareByKey,
  hourBandsOf,
  buildMeta,
  computeBreakEven,
  daysInMonthOf,
  FORMULAS,
  grossProfitOf,
  incrementalGrossProfit,
  promotionRoiOf,
  recoveryRateOf,
  splitRevenueChange,
} from '../report-calculations';
import { explainRevenueChange, formatMoney, formatPercent } from '../report-explanations';

describe('Sổ công thức F1–F16', () => {
  it('đủ 16 công thức, mã khớp khóa', () => {
    expect(Object.keys(FORMULAS)).toHaveLength(16);
    Object.entries(FORMULAS).forEach(([key, f]) => expect(f.code).toBe(key));
  });

  it('F3: 2 son × 355k − 71k giảm = 639k, giá vốn 480k → lãi 159k, biên ≈ 24,9%', () => {
    const r = grossProfitOf(639_000, 480_000);
    expect(r.grossProfit).toBe(159_000);
    expect(r.grossMargin).toBeCloseTo(0.2488, 4);
  });

  it('F3: chưa có doanh thu thì biên 0', () => {
    expect(grossProfitOf(0, 0).grossMargin).toBe(0);
  });

  it('F4: 62 tr ÷ 80 đơn ≈ 775k', () => {
    expect(averageOrderValueOf(62_000_000, 80)).toBe(775_000);
    expect(averageOrderValueOf(100, 0)).toBe(0);
  });

  it('F5: hai phần cộng đúng bằng tổng chênh', () => {
    const current = { orders: 90, netRevenue: 62_100_000 };
    const previous = { orders: 100, netRevenue: 70_000_000 };
    const s = splitRevenueChange(current, previous);
    // 700k × (−10) = −7 tr; (690k − 700k) × 90 = −0,9 tr
    expect(s.byOrders).toBe(-7_000_000);
    expect(s.byAverageOrderValue).toBe(-900_000);
    expect(s.byOrders + s.byAverageOrderValue).toBe(s.totalChange);
  });

  it('F5: kỳ so không có đơn thì toàn bộ chênh nằm ở phần số đơn + GTTB mới, vẫn cộng đúng', () => {
    const s = splitRevenueChange({ orders: 5, netRevenue: 500 }, { orders: 0, netRevenue: 0 });
    expect(s.byOrders + s.byAverageOrderValue).toBe(s.totalChange);
  });

  it('F6: 75,5 tr ÷ (37% − 2%) ≈ 216 tr', () => {
    expect(breakEvenRevenue(75_500_000, 0.37, 0.02)).toBe(215_714_286);
  });

  it('F6: biên không đủ bù hoa hồng thì không có điểm hòa vốn', () => {
    expect(breakEvenRevenue(75_500_000, 0.02, 0.02)).toBeNull();
    expect(breakEvenRevenue(75_500_000, 0.01, 0.02)).toBeNull();
  });

  it('F6 + tiến độ: 20/30 ngày bán 120 tr → dự kiến 180 tr ≈ 83% hòa vốn', () => {
    const r = computeBreakEven({
      netRevenue: 120_000_000,
      marginRatio: 0.37,
      fixedCost: 75_500_000,
      commissionRate: 0.02,
      daysElapsed: 20,
      daysInMonth: 30,
      target: 250_000_000,
    });
    expect(r.projectedRevenue).toBe(180_000_000);
    expect(r.projectedPercentOfBreakEven).toBe(83.4);
    expect(r.achievedPercent).toBe(55.6);
    expect(r.requiredPerRemainingDay).toBe(Math.round((215_714_286 - 120_000_000) / 10));
    expect(r.targetAchievedPercent).toBe(48);
    expect(r.targetRequiredPerRemainingDay).toBe(13_000_000);
  });

  it('tiến độ: hết tháng thì không còn "cần bán mỗi ngày"; vượt hòa vốn thì cần 0', () => {
    const over = computeBreakEven({
      netRevenue: 300_000_000, marginRatio: 0.37, fixedCost: 75_500_000, commissionRate: 0.02, daysElapsed: 10, daysInMonth: 30,
    });
    expect(over.requiredPerRemainingDay).toBe(0);
    expect(over.remainingToBreakEven).toBe(0);
    const done = computeBreakEven({
      netRevenue: 100_000_000, marginRatio: 0.37, fixedCost: 75_500_000, commissionRate: 0.02, daysElapsed: 30, daysInMonth: 30,
    });
    expect(done.requiredPerRemainingDay).toBeNull();
  });

  it('F13 + F14: lãi 48 tr so 40 tr = +8 tr, tiền giảm 10 tr → ROI 0,8 (lỗ)', () => {
    const incremental = incrementalGrossProfit(48_000_000, 40_000_000);
    expect(incremental).toBe(8_000_000);
    expect(promotionRoiOf(incremental, 10_000_000)).toBe(0.8);
  });

  it('F14: không có tiền giảm thì ROI null', () => {
    expect(promotionRoiOf(8_000_000, 0)).toBeNull();
  });

  it('F15: thu 9 tr trên 12 tr giá vốn = 0,75; giá vốn 0 thì null', () => {
    expect(recoveryRateOf(9_000_000, 12_000_000)).toBe(0.75);
    expect(recoveryRateOf(13_200_000, 12_000_000)).toBe(1.1);
    expect(recoveryRateOf(5_000_000, 0)).toBeNull();
  });

  it('daysInMonthOf xử lý tháng 2 năm nhuận', () => {
    expect(daysInMonthOf('2028-02')).toBe(29);
    expect(daysInMonthOf('2026-11')).toBe(30);
  });

  it('buildMeta chỉ có comparedTo khi truyền', () => {
    expect(buildMeta('thong_tin', ['F1'])).toEqual({ layer: 'thong_tin', formulas: ['F1'], assumptions: [] });
    expect(buildMeta('tri_thuc', ['F5'], [], 'kỳ trước').comparedTo).toBe('kỳ trước');
  });
});

describe('Câu giải thích', () => {
  it('định dạng tiền và phần trăm', () => {
    expect(formatMoney(10_500_000)).toBe('10,5 tr');
    expect(formatMoney(-2_000_000)).toBe('−2 tr');
    expect(formatMoney(355_000)).toBe('355.000đ');
    expect(formatPercent(-12)).toBe('−12%');
    expect(formatPercent(null)).toBe('không xác định');
  });

  it('nêu nguyên nhân chính là số đơn khi phần số đơn lớn hơn', () => {
    const current = { orders: 86, netRevenue: 61_900_000 };
    const previous = { orders: 100, netRevenue: 70_000_000 };
    const text = explainRevenueChange(current, previous, splitRevenueChange(current, previous));
    expect(text).toContain('do số đơn (−14%)');
    expect(text).toContain('−11,6%');
  });

  it('kỳ so không có doanh thu thì báo chưa tính được', () => {
    const text = explainRevenueChange(
      { orders: 1, netRevenue: 10 },
      { orders: 0, netRevenue: 0 },
      splitRevenueChange({ orders: 1, netRevenue: 10 }, { orders: 0, netRevenue: 0 }),
    );
    expect(text).toContain('chưa tính được');
  });
});

describe('So sánh theo khóa và khung giờ', () => {
  it('khóa chỉ có ở một kỳ coi kỳ kia bằng 0, xếp theo mức lệch', () => {
    const r = compareByKey(
      [{ key: 'a', name: 'A', amount: 50 }, { key: 'b', name: 'B', amount: 10 }],
      [{ key: 'a', name: 'A', amount: 100 }, { key: 'c', name: 'C', amount: 5 }],
    );
    expect(r.map((x) => x.key)).toEqual(['a', 'b', 'c']);
    expect(r[0]).toMatchObject({ change: -50, changePercent: -50 });
    expect(r[1]).toMatchObject({ previousAmount: 0, changePercent: null });
    expect(r[2]).toMatchObject({ amount: 0, change: -5 });
  });

  it('gộp giờ thành khung 2 tiếng', () => {
    const bands = hourBandsOf([{ hour: 18, revenue: 10 }, { hour: 19, revenue: 5 }, { hour: 9, revenue: 1 }]);
    expect(bands).toEqual([
      { key: '8', name: '8–10h', amount: 1 },
      { key: '18', name: '18–20h', amount: 15 },
    ]);
  });
});
