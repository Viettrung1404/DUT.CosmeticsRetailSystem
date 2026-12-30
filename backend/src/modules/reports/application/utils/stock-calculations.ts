import { addDays, addMonths, DAY_MS, percent } from './report-calculations';

export const STOCK_WINDOW_DAYS = 28;
// G2: NCC chưa có lịch sử giao hàng
export const DEFAULT_LEAD_TIME_DAYS = 7;
// G10: tồn an toàn
export const SAFETY_STOCK_DAYS = 3;
export const EXCESS_COVER_DAYS = 90;
// G16: mã bán dưới 3 đơn vị trong 28 ngày là bán chậm, không báo động hết hàng / sắp thiếu / chạm điểm đặt lại
export const SLOW_MOVER_MIN_UNITS = 3;
// BR-04: cận date khi hạn dùng còn dưới 3 tháng
export const NEAR_EXPIRY_DAYS = 90;
export const URGENT_EXPIRY_DAYS = 30;
// Sắp cận date: còn từ NEAR_EXPIRY_DAYS tới mốc này, vẫn bán mọi kênh
export const SOON_EXPIRY_DAYS = 180;
// Cửa hàng được bù hàng mỗi tuần một chuyến: giữ 4 tuần bán, ngưỡng xin = 7 ngày giữa hai chuyến + 1 ngày vận chuyển
export const STORE_COVER_DAYS = 28;
export const STORE_REPLENISH_DAYS = 8;
export const STORE_SALES_WINDOW_DAYS = 90;
export const STORE_MIN_LEVELS = [
  { soldFrom: 9, keep: 6 },
  { soldFrom: 3, keep: 4 },
  { soldFrom: 1, keep: 3 },
];
// Mã bày ở cửa hàng chỉ còn từ mức này trở xuống thì không báo lâu không bán
export const DEAD_STOCK_IGNORE_ON_HAND = 3;
export const DEAD_STOCK_DAYS = 30;
export const DEAD_STOCK_URGENT_DAYS = 90;
// G1: hạn trả NCC = ngày nhận + N ngày
export const SUPPLIER_TERM_DAYS = 30;
// G4: ABC 80 / 15 / 5
export const ABC_A_SHARE = 0.8;
export const ABC_AB_SHARE = 0.95;
// G6 mặc định
export const DEFAULT_SEASONAL_GROWTH = 0.1;
export const PEAK_SEASON_INDEX = 1.3;
export const MIN_ORDERS_FOR_PAIRS = 200;
// Dưới mức này coi như hai món được mua độc lập, không đáng ghép combo
export const MIN_PAIR_LIFT = 2;
export const MIN_PAIR_ORDERS_FOR_PROPOSAL = 5;

const EPS = 1e-9;
const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;
const ceilSafe = (v: number) => Math.ceil(v - EPS) || 0;

// F7
export const dailyRateOf = (sold: number, windowDays: number): number => (windowDays > 0 ? sold / windowDays : 0);

// F8: null khi không có tốc độ bán
export const daysOfCoverOf = (onHand: number, rate: number): number | null => (rate > 0 ? onHand / rate : null);

// F9
export type LeadSource = 'lich_su' | 'G2' | 'G14';

// G14: thời gian chuyển kho tổng → cửa hàng khi chưa đo được
export const DEFAULT_TRANSFER_LEAD_DAYS = 2;

export const leadTimeOf = (
  avgDays: number | null,
  fallback: { days: number; source: 'G2' | 'G14' } = { days: DEFAULT_LEAD_TIME_DAYS, source: 'G2' },
): { days: number; source: LeadSource } =>
  avgDays !== null && avgDays >= 0 ? { days: round(avgDays, 1), source: 'lich_su' } : fallback;

// F10: làm tròn lên số đơn vị
export const shortageOf = (leadDays: number, cover: number | null, rate: number): number =>
  cover === null ? 0 : Math.max(0, ceilSafe(Math.max(0, leadDays - cover) * rate));

// F11
export const reorderPointOf = (rate: number, leadDays: number): number =>
  ceilSafe(rate * leadDays + rate * SAFETY_STOCK_DAYS);

export type StockStatus = 'HET_HANG' | 'SAP_THIEU' | 'BAN_CHAM' | 'THUA' | 'KHONG_BAN' | 'ON_DINH';

// Quy về cùng thang 28 ngày để so với ngưỡng G16 dù windowDays khác
export const isSlowMover = (soldQty: number, windowDays: number): boolean =>
  soldQty > 0 && windowDays > 0 && soldQty * STOCK_WINDOW_DAYS < SLOW_MOVER_MIN_UNITS * windowDays;

export const stockStatusOf = (
  onHand: number,
  rate: number,
  cover: number | null,
  shortage: number,
  slowMover = false,
): StockStatus => {
  if (rate <= 0) return 'KHONG_BAN';
  if (onHand <= 0) return slowMover ? 'BAN_CHAM' : 'HET_HANG';
  if (shortage > 0) return slowMover ? 'BAN_CHAM' : 'SAP_THIEU';
  if (cover !== null && cover > EXCESS_COVER_DAYS) return 'THUA';
  return 'ON_DINH';
};

export interface StockInput {
  onHand: number;
  soldQty: number;
  windowDays: number;
  leadAvgDays: number | null;
  leadFallback?: { days: number; source: 'G2' | 'G14' };
}

export const coverageOf = (i: StockInput) => {
  const rate = dailyRateOf(i.soldQty, i.windowDays);
  const cover = daysOfCoverOf(i.onHand, rate);
  const lead = leadTimeOf(i.leadAvgDays, i.leadFallback);
  const shortage = shortageOf(lead.days, cover, rate);
  const reorderPoint = reorderPointOf(rate, lead.days);
  const slowMover = isSlowMover(i.soldQty, i.windowDays);
  const reached = rate > 0 && i.onHand <= reorderPoint;
  return {
    dailyRate: round(rate, 2),
    daysOfCover: cover === null ? null : round(cover, 1),
    leadTimeDays: lead.days,
    leadTimeSource: lead.source,
    shortageQty: shortage,
    reorderPoint,
    slowMover,
    belowReorderPoint: reached && !slowMover,
    belowReorderBy: reached && !slowMover ? reorderPoint - i.onHand : 0,
    status: stockStatusOf(i.onHand, rate, cover, shortage, slowMover),
  };
};

export const storeMinStockOf = (sold90: number): number => STORE_MIN_LEVELS.find((l) => sold90 >= l.soldFrom)?.keep ?? 0;

export interface StoreStockInput {
  onHand: number;
  // Hàng đang về và phiếu xin đang mở
  coming: number;
  soldQty: number;
  windowDays: number;
  soldQty90: number;
}

export const storeStockOf = (i: StoreStockInput) => {
  const rate = dailyRateOf(i.soldQty, i.windowDays);
  const min = storeMinStockOf(i.soldQty90);
  const target = Math.max(ceilSafe(rate * STORE_COVER_DAYS), min);
  const trigger = Math.max(rate * STORE_REPLENISH_DAYS, Math.ceil(min / 2));
  const requestQty = min > 0 ? Math.max(0, target - i.onHand - i.coming) : 0;
  const short = min > 0 && i.onHand + i.coming < trigger - EPS;
  const cover = daysOfCoverOf(i.onHand, rate);
  const status: StockStatus = short
    ? i.onHand <= 0 ? 'HET_HANG' : 'SAP_THIEU'
    : rate <= 0
      ? i.onHand > 0 ? 'KHONG_BAN' : 'ON_DINH'
      : cover !== null && cover > EXCESS_COVER_DAYS ? 'THUA' : 'ON_DINH';
  return {
    status,
    shortageQty: short ? requestQty : 0,
    // Đang thiếu trên kệ nhưng hàng đã xin hoặc đang về đủ
    awaiting: min > 0 && !short && i.onHand < trigger - EPS,
  };
};

// Câu gợi ý cho cửa hàng; chỉ là chữ, không điền sẵn số
export const storeAdviceOf = (i: {
  status: StockStatus;
  shortageQty: number;
  onHand: number;
  coming: number;
  dailyRate: number;
  soldQty: number;
  windowDays: number;
  today: string;
}): string | null => {
  if (i.status === 'HET_HANG' || i.status === 'SAP_THIEU') {
    return `Theo tốc độ bán hiện tại, cần xin ít nhất ${i.shortageQty} cái để không hết hàng trước chuyến sau.`;
  }
  const rate = dailyRateOf(i.soldQty, i.windowDays);
  if (rate <= 0 || i.onHand + i.coming <= 0) return null;
  const days = Math.floor((i.onHand + i.coming) / rate + EPS);
  const until = addDays(i.today, days);
  const date = `${until.slice(8, 10)}/${until.slice(5, 7)}${days >= 365 ? `/${until.slice(0, 4)}` : ''}`;
  return `Dự kiến đủ bán đến ${date}.`;
};

export type AbcClass = 'A' | 'B' | 'C';

// Phần lũy kế trước món < 80% → A, < 95% → B, còn lại C; món doanh thu 0 luôn là C
export const classifyAbc = <T extends { revenue: number }>(
  items: T[],
): (T & { abcClass: AbcClass; sharePercent: number; cumulativePercent: number })[] => {
  const sorted = [...items].sort((a, b) => b.revenue - a.revenue);
  const total = sorted.reduce((s, i) => s + Math.max(0, i.revenue), 0);
  let before = 0;
  return sorted.map((item) => {
    const revenue = Math.max(0, item.revenue);
    const share = total > 0 ? before / total : 1;
    const abcClass: AbcClass = revenue <= 0 ? 'C' : share < ABC_A_SHARE ? 'A' : share < ABC_AB_SHARE ? 'B' : 'C';
    before += revenue;
    return {
      ...item,
      abcClass,
      sharePercent: total > 0 ? percent(revenue, total) : 0,
      cumulativePercent: total > 0 ? percent(before, total) : 0,
    };
  });
};

// F12
export const inventoryCapitalOf = (items: { quantity: number; costPrice: number }[]): number =>
  Math.round(items.reduce((s, i) => s + i.quantity * i.costPrice, 0));

// Vốn trong tồn bằng bao nhiêu ngày giá vốn bán ra; null khi kỳ chưa bán gì
export const capitalDaysOf = (capital: number, costOfGoodsSold: number, days: number): number | null =>
  costOfGoodsSold > 0 && days > 0 ? round(capital / (costOfGoodsSold / days), 1) : null;

export type Urgency = 'HET_HAN' | 'GAP' | 'CHU_Y';

export const batchUrgencyOf = (daysToExpiry: number, quantity: number, dailyRate: number): Urgency => {
  if (daysToExpiry <= 0) return 'HET_HAN';
  const daysToSellOut = dailyRate > 0 ? quantity / dailyRate : null;
  if (daysToExpiry <= URGENT_EXPIRY_DAYS || daysToSellOut === null || daysToSellOut > daysToExpiry) return 'GAP';
  return 'CHU_Y';
};

export const deadStockUrgencyOf = (daysSinceSale: number | null): Urgency =>
  daysSinceSale === null || daysSinceSale >= DEAD_STOCK_URGENT_DAYS ? 'GAP' : 'CHU_Y';

// Số ngày lịch giữa hai ngày YYYY-MM-DD
export const daysBetween = (fromDay: string, toDay: string): number =>
  Math.round((new Date(`${toDay}T00:00:00Z`).getTime() - new Date(`${fromDay}T00:00:00Z`).getTime()) / DAY_MS);

export interface ReceiptInput {
  supplierId: string;
  supplierName: string;
  receivedDay: string;
  amount: number;
}

export interface SupplierDebt {
  supplierId: string;
  supplierName: string;
  balance: number;
  overdue: number;
  dueInHorizon: number;
  dueLater: number;
  nextDueDay: string | null;
}

// Tiền đã trả bù cho phiếu nhận cũ trước (G1: hạn = ngày nhận + termDays); phiếu còn nợ xếp theo hạn so với asOf
export const allocateSupplierDebt = (
  receipts: ReceiptInput[],
  paid: Map<string, number>,
  asOfDay: string,
  horizonDays: number,
  termDays = SUPPLIER_TERM_DAYS,
): SupplierDebt[] => {
  const horizonDay = addDays(asOfDay, horizonDays);
  const bySupplier = new Map<string, ReceiptInput[]>();
  for (const r of receipts) bySupplier.set(r.supplierId, [...(bySupplier.get(r.supplierId) ?? []), r]);
  const result: SupplierDebt[] = [];
  for (const [supplierId, list] of bySupplier) {
    let credit = paid.get(supplierId) ?? 0;
    const debt: SupplierDebt = {
      supplierId,
      supplierName: list[0].supplierName,
      balance: 0,
      overdue: 0,
      dueInHorizon: 0,
      dueLater: 0,
      nextDueDay: null,
    };
    for (const r of [...list].sort((a, b) => a.receivedDay.localeCompare(b.receivedDay))) {
      const covered = Math.min(r.amount, credit);
      credit -= covered;
      const open = round(r.amount - covered);
      if (open <= 0) continue;
      const due = addDays(r.receivedDay, termDays);
      debt.balance += open;
      if (due < asOfDay) debt.overdue += open;
      else if (due <= horizonDay) debt.dueInHorizon += open;
      else debt.dueLater += open;
      if (debt.nextDueDay === null || due < debt.nextDueDay) debt.nextDueDay = due;
    }
    if (debt.balance > 0) {
      result.push({
        ...debt,
        balance: round(debt.balance),
        overdue: round(debt.overdue),
        dueInHorizon: round(debt.dueInHorizon),
        dueLater: round(debt.dueLater),
      });
    }
  }
  return result.sort((a, b) => b.overdue - a.overdue || b.balance - a.balance || a.supplierName.localeCompare(b.supplierName));
};

export interface PairInput {
  aId: string;
  aName: string;
  bId: string;
  bName: string;
  orders: number;
}

export interface CoPurchasePair {
  aId: string;
  aName: string;
  bId: string;
  bName: string;
  orders: number;
  support: number;
  confidenceAtoB: number;
  confidenceBtoA: number;
  lift: number;
}

// support = đơn có cả hai ÷ tổng đơn; lift = support ÷ (support A × support B); chỉ giữ cặp đạt MIN_PAIR_LIFT và đủ số đơn
export const buildCoPurchasePairs = (
  pairs: PairInput[],
  productOrders: Map<string, number>,
  totalOrders: number,
  minOrders: number,
): CoPurchasePair[] =>
  pairs
    .filter((p) => p.orders >= minOrders)
    .map((p) => {
      const a = productOrders.get(p.aId) ?? 0;
      const b = productOrders.get(p.bId) ?? 0;
      return {
        ...p,
        support: totalOrders ? round(p.orders / totalOrders, 4) : 0,
        confidenceAtoB: a ? round(p.orders / a, 4) : 0,
        confidenceBtoA: b ? round(p.orders / b, 4) : 0,
        lift: a && b ? round((p.orders * totalOrders) / (a * b), 2) : 0,
      };
    })
    .filter((p) => p.lift >= MIN_PAIR_LIFT)
    .sort((x, y) => y.orders - x.orders || y.lift - x.lift || x.aName.localeCompare(y.aName));

// Kỳ tổng kết tháng (giả định G15): từ ngày 26 đến ngày 5 tháng sau
export const isMonthlyReviewPeriod = (day: string): boolean => {
  const d = Number(day.slice(8, 10));
  return d >= 26 || d <= 5;
};

// 4–6 tuần trước đầu tháng cao điểm
export const isPreSeasonWindow = (asOfDay: string, month: string): boolean => {
  const days = daysBetween(asOfDay, `${month}-01`);
  return days >= 28 && days <= 42;
};

// Chỉ số mùa = doanh thu tháng ÷ trung bình các tháng có doanh thu; cần đủ 12 tháng
export const seasonalIndexOf = (monthRevenue: number, series: number[]): number | null => {
  const active = series.filter((v) => v > 0);
  if (active.length < 12) return null;
  const avg = active.reduce((s, v) => s + v, 0) / active.length;
  return avg > 0 ? round(monthRevenue / avg, 2) : null;
};

// G6: doanh thu cùng tháng năm trước × (1 + tăng trưởng)
export const sameMonthForecast = (lastYearRevenue: number, growth: number): number => Math.round(lastYearRevenue * (1 + growth));

export const lastYearMonthOf = (month: string): string => addMonths(month, -12);

export interface CustomerGroupInput {
  frequency: number;
  tierId: string | null;
  tierName: string | null;
  isMember: boolean;
}

export interface RepurchaseGroup {
  key: string;
  name: string;
  customers: number;
  repeaters: number;
  repurchaseRate: number;
}

// F16: khách có ≥ 2 đơn ÷ khách có ≥ 1 đơn
export const repurchaseRateOf = (repeaters: number, customers: number): number => percent(repeaters, customers);

const groupBy = (rows: CustomerGroupInput[], keyOf: (r: CustomerGroupInput) => { key: string; name: string }): RepurchaseGroup[] => {
  const map = new Map<string, RepurchaseGroup>();
  for (const r of rows) {
    const { key, name } = keyOf(r);
    const cur = map.get(key) ?? { key, name, customers: 0, repeaters: 0, repurchaseRate: 0 };
    cur.customers += 1;
    if (r.frequency >= 2) cur.repeaters += 1;
    map.set(key, cur);
  }
  return [...map.values()]
    .map((g) => ({ ...g, repurchaseRate: repurchaseRateOf(g.repeaters, g.customers) }))
    .sort((a, b) => b.customers - a.customers || a.name.localeCompare(b.name));
};

export const repurchaseGroups = (rows: CustomerGroupInput[]) => ({
  overall: groupBy(rows, () => ({ key: 'all', name: 'Tất cả khách có mua' }))[0] ?? {
    key: 'all',
    name: 'Tất cả khách có mua',
    customers: 0,
    repeaters: 0,
    repurchaseRate: 0,
  },
  byMembership: groupBy(rows, (r) => (r.isMember ? { key: 'member', name: 'Thành viên' } : { key: 'walk_in', name: 'Khách quầy' })),
  byTier: groupBy(rows.filter((r) => r.isMember), (r) => ({ key: r.tierId ?? 'none', name: r.tierName ?? 'Chưa có hạng' })),
});
