import {
  accountantLines,
  breakEvenMultiplierOf,
  coversGroup,
  normalDaysBefore,
  PlanFacts,
  planGroup,
  PlanPromotion,
  saleWeightedDays,
  samplesOf,
  storeLine,
  tripFor,
  warehouseLine,
} from '../promotion-plan';
import { nearest } from '../promotion-forecast';
import { addDays } from '@modules/reports/application/utils/report-calculations';

const GROUP = { id: 'g', name: 'Trang điểm', leafIds: ['a', 'b', 'c', 'd'] };
const promo = (over: Partial<PlanPromotion> = {}): PlanPromotion => ({
  id: 'p', planId: null, name: 'Đợt cũ', percent: 15, startDay: '2026-12-10', endDay: '2026-12-13', categories: ['a', 'b', 'c', 'd'], products: null, isActive: true, ...over,
});
// 16:00 thứ Hai 28/12/2026 giờ Việt Nam
const NOW = new Date('2026-12-28T09:00:00Z');

// Ngày thường bán 10 cái (cửa hàng s1: 6, s2: 4), giá 100, vốn 60; trong đợt 12/12 bán gấp đôi
const facts = (over: Partial<PlanFacts> = {}): PlanFacts => {
  const sales: PlanFacts['sales'] = [];
  for (let i = 1; i <= 120; i++) {
    const day = addDays('2026-12-28', -i);
    const k = day >= '2026-12-10' && day <= '2026-12-13' ? 2 : 1;
    sales.push({ day, groupId: 'g', storeId: 's1', units: 6 * k, gross: 600 * k, cost: 360 * k });
    sales.push({ day, groupId: 'g', storeId: 's2', units: 4 * k, gross: 400 * k, cost: 240 * k });
  }
  const row = (storeId: string, onHand: number, sold: number, more = {}) => ({
    storeId, groupId: 'g', variantId: 'v1', sku: 'V1', productName: 'Son', sold, sold28: 0, onHand, incomingAll: 0, incomingInTime: 0, soonExpiry: 0, ...more,
  });
  return {
    groups: [GROUP],
    stores: [
      { id: 's1', name: 'Cầu Giấy', isWarehouse: false, tripWeekday: 2 },
      { id: 's2', name: 'Hai Bà Trưng', isWarehouse: false, tripWeekday: 1 },
      { id: 'w', name: 'Kho Tổng', isWarehouse: true, tripWeekday: null },
    ],
    sales,
    promotions: [promo()],
    stock: [row('s1', 20, 540), row('s2', 500, 360), row('w', 300, 0)],
    leadDays: new Map([['g', 13]]),
    ...over,
  };
};
const URGENT = { startDay: '2026-12-30', endDay: '2026-12-31' };
const plan = (choice: object, range = URGENT, over: Partial<PlanFacts> = {}) => planGroup(GROUP, { percent: 15, ...choice }, facts(over), range, NOW);

describe('đợt khuyến mãi: căn cứ', () => {
  it('phủ nhóm khi áp toàn bộ hoặc từ nửa số danh mục con; vài sản phẩm lẻ thì không', () => {
    expect(coversGroup({ categories: null, products: null }, GROUP)).toBe(true);
    expect(coversGroup({ categories: ['a', 'b'], products: null }, GROUP)).toBe(true);
    expect(coversGroup({ categories: ['a'], products: null }, GROUP)).toBe(false);
    expect(coversGroup({ categories: ['x'], products: null }, GROUP)).toBe(false);
    expect(coversGroup({ categories: null, products: ['sp1'] }, GROUP)).toBe(false);
  });

  it('ngày thường bỏ qua ngày đang giảm giá', () => {
    const days = normalDaysBefore('2026-12-15', [promo()], 3);
    expect(days).toEqual(['2026-12-14', '2026-12-09', '2026-12-08']);
  });

  it('giảm 15% trên lãi 40% phải bán gấp 1,6 lần; giảm bằng lãi thì không hòa được', () => {
    expect(breakEvenMultiplierOf(0.4, 15)).toBeCloseTo(1.6);
    expect(breakEvenMultiplierOf(0.3, 30)).toBeNull();
  });

  it('hệ số đợt cũ = bán mỗi ngày trong đợt / ngày thường trước đó; đợt chưa xong không tính', () => {
    const units = new Map(facts().sales.reduce((m, s) => m.set(s.day, (m.get(s.day) ?? 0) + s.units), new Map<string, number>()));
    const past = samplesOf(GROUP, [promo(), promo({ name: 'Đang chạy', startDay: '2026-12-27', endDay: '2026-12-29' })], units, '2026-12-28');
    expect(past).toEqual([{ groupId: 'g', name: 'Đợt cũ', percent: 15, startDay: '2026-12-10', endDay: '2026-12-13', days: 4, normalUnits: 40, multiplier: 2, occasion: true }]);
  });

  it('đợt đầu tiên không coi những ngày chưa có dữ liệu là bán 0', () => {
    const units = new Map(facts().sales.filter((s) => s.day >= '2026-12-01').reduce((m, s) => m.set(s.day, (m.get(s.day) ?? 0) + s.units), new Map<string, number>()));
    expect(samplesOf(GROUP, [promo()], units, '2026-12-28')[0].multiplier).toBe(2);
  });

  it('lấy ba đợt có mức giảm gần nhất, bằng nhau thì ưu tiên đợt mới', () => {
    const p = (percent: number, startDay: string) => ({ name: startDay, percent, startDay, days: 3, multiplier: 1 });
    expect(nearest([p(30, '2026-01-01'), p(10, '2025-01-01'), p(20, '2026-03-01'), p(15, '2025-05-01')], 15).map((x) => x.name)).toEqual(['2025-05-01', '2026-03-01', '2025-01-01']);
  });
});

describe('đợt khuyến mãi: chuyến hàng', () => {
  it('chiều thứ Hai: chuyến thứ Hai đã đi, thứ Ba kịp trước đợt, thứ Tư tới giữa đợt', () => {
    expect(tripFor(1, NOW, '2026-12-30', '2026-12-31')).toBeNull();
    expect(tripFor(2, NOW, '2026-12-30', '2026-12-31')).toBe('2026-12-29');
    expect(tripFor(3, NOW, '2026-12-30', '2026-12-31')).toBe('2026-12-30');
  });

  it('đợt còn xa thì lấy chuyến cuối cùng tới trước đợt', () => {
    expect(tripFor(1, NOW, '2027-01-29', '2027-02-05')).toBe('2027-01-25');
  });

  it('ngày trong đợt nhân hệ số, ngày ngoài đợt tính một', () => {
    expect(saleWeightedDays('2026-12-29', '2027-01-02', '2026-12-30', '2026-12-31', 2)).toBe(6);
  });
});

describe('đợt khuyến mãi: phần từng vai trò', () => {
  it('đợt sát ngày: kho không kịp đặt, cửa hàng bù đúng mã thiếu, kế toán không có đơn mới', () => {
    const g = plan({});
    expect(g).toMatchObject({ multiplier: 2, multiplierSource: 'DOT_TRUOC', perDay: 10, expectedUnits: 40, extraUnits: 20, breakEvenMultiplier: 1.6 });
    expect(g.profit).toBe(1000);
    expect(g.normalProfit).toBe(800);
    expect(g.warehouse).toMatchObject({ canOrder: false, orderQty: 0 });
    expect(warehouseLine(g).action).toContain('không kịp đặt thêm nhà cung cấp');
    // Cầu Giấy đủ bán từ 29/12 tới hết 5/1: 6 ngày thường + 2 ngày sale nhân đôi = 10 ngày × 6 cái, trừ 20 đang có
    const cg = g.stores[0];
    expect(cg).toMatchObject({ mode: 'BU', tripDay: '2026-12-29', arriveDay: '2026-12-30', askQty: 40 });
    expect(storeLine(g, cg).action).toBe('Trang điểm: xin thêm 40 cái trong chuyến thứ Ba 29/12, tới cửa hàng sáng 30/12.');
    expect(storeLine(g, g.stores[1]).action).toBe('Trang điểm: không còn chuyến hàng nào tới kịp; hàng đang có đủ khoảng 62 ngày bán như trong đợt.');
    expect(accountantLines([g], String)).toEqual([{ key: 'none', target: 0, action: 'Đợt này không có đơn mua mới.' }]);
  });

  it('món vừa bán nhanh lên thì tính theo 28 ngày gần nhất; hàng tới sau ngày đầu thì nói rõ', () => {
    const base = facts();
    const stock = base.stock.map((s) => (s.storeId === 's1' ? { ...s, sold28: 280 } : s));
    // 10 cái mỗi ngày × 10 ngày quy đổi, trừ 20 đang có
    expect(plan({}, URGENT, { stock }).stores[0].askQty).toBe(80);
    const stores = base.stores.map((s) => (s.id === 's1' ? { ...s, tripWeekday: 3 } : s));
    const g = plan({}, URGENT, { stores });
    expect(storeLine(g, g.stores[0]).action).toContain('sáng 31/12 (sau khi đợt đã bắt đầu)');
  });

  it('đợt còn xa: kho đặt thêm có hạn, cửa hàng xin cao hơn mức thường, kế toán biết tiền và hạn trả', () => {
    const g = plan({}, { startDay: '2027-01-29', endDay: '2027-02-01' });
    expect(g.extraUnits).toBe(40);
    // Hạn đặt = 29/1 trừ 13 ngày giao và 8 ngày chuyển hàng
    expect(g.warehouse).toMatchObject({ canOrder: true, orderBy: '2027-01-08', orderQty: 40 });
    expect(g.stores[0]).toMatchObject({ mode: 'THEM', askQty: 24, tripDay: '2027-01-26' });
    expect(g.accountant).toEqual({ amount: 2400, dueDay: '2027-02-20' });
  });

  it('kho đang dư hơn hai tháng bán thì bớt số đặt thêm', () => {
    const stock = facts().stock.map((s) => (s.storeId === 'w' ? { ...s, onHand: 590 } : s));
    expect(plan({}, { startDay: '2027-01-29', endDay: '2027-02-01' }, { stock }).warehouse.orderQty).toBe(10);
  });

  it('số Admin sửa được giữ nguyên, kể cả hệ số bán', () => {
    const g = plan({ multiplier: 1.5, orderQty: 75, stores: [{ storeId: 's1', askQty: 5 }] }, { startDay: '2027-01-29', endDay: '2027-02-01' });
    expect(g).toMatchObject({ multiplier: 1.5, multiplierSource: 'ADMIN', extraUnits: 20 });
    expect(g.warehouse.orderQty).toBe(75);
    expect(g.stores[0].askQty).toBe(5);
    expect(g.accountant.amount).toBe(4500);
  });

  it('nhóm không giảm thì không ai phải làm gì; chưa có đợt cũ thì không tự đoán', () => {
    const none = plan({ percent: 0 });
    expect(none).toMatchObject({ multiplier: 1, extraUnits: 0, breakEvenMultiplier: 1 });
    expect(none.stores.every((s) => s.askQty === 0)).toBe(true);
    expect(plan({}, URGENT, { promotions: [] })).toMatchObject({ multiplier: 1, multiplierSource: 'CHUA_CO' });
  });

  it('báo chương trình đang bật trùng ngày cùng nhóm', () => {
    const busy = promo({ name: 'Trùng', startDay: '2026-12-31', endDay: '2027-01-03' });
    expect(plan({}, URGENT, { promotions: [promo(), busy] }).overlaps).toEqual(['Trùng']);
    expect(plan({}, URGENT, { promotions: [promo(), { ...busy, isActive: false }] }).overlaps).toEqual([]);
  });
});
