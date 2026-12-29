import { addDays, toVnDay } from '@modules/reports/application/utils/report-calculations';
import { daysBetween, SUPPLIER_TERM_DAYS } from '@modules/reports/application/utils/stock-calculations';
import { isOccasion, nearestSamples, PERCENT_STEPS, PromotionSample, trainForecaster } from './promotion-forecast';

// Các mức dưới đây là giả định, chỉnh tại đây
const NORMAL_DAYS = 28;
const NORMAL_LOOKBACK_DAYS = 120;
const MIN_NORMAL_DAYS = 7;
const WAREHOUSE_COVER_DAYS = 56;
const TRIP_CUTOFF_HOUR = 9;
// Kho nhận hàng rồi còn chờ hết một vòng chuyến tuần mới tới đủ các cửa hàng
const DISTRIBUTE_DAYS = 8;
const MAX_ITEMS = 15;

export interface PlanGroup {
  id: string;
  name: string;
  leafIds: string[];
}
export interface PlanStore {
  id: string;
  name: string;
  isWarehouse: boolean;
  // Thứ xuất chuyến hàng tuần (1 = thứ Hai … 7 = Chủ nhật); null khi chưa có lịch sử
  tripWeekday: number | null;
}
export interface DailySale {
  day: string;
  groupId: string;
  storeId: string;
  units: number;
  gross: number;
  cost: number;
}
export interface PlanPromotion {
  id: string;
  planId: string | null;
  name: string;
  percent: number;
  startDay: string;
  endDay: string;
  categories: string[] | null;
  products: string[] | null;
  isActive: boolean;
}
export interface VariantStock {
  storeId: string;
  groupId: string;
  variantId: string;
  sku: string;
  productName: string;
  // Số bán 90 ngày và 28 ngày gần nhất tại nơi đó
  sold: number;
  sold28: number;
  onHand: number;
  // Đang về hoặc đã xin, tới trước khi đợt kết thúc
  incomingInTime: number;
  incomingAll: number;
  soonExpiry: number;
}
export interface PlanFacts {
  groups: PlanGroup[];
  stores: PlanStore[];
  sales: DailySale[];
  promotions: PlanPromotion[];
  stock: VariantStock[];
  leadDays: Map<string, number>;
}
export interface GroupChoice {
  categoryId: string;
  percent: number;
  multiplier?: number;
  orderQty?: number;
  stores?: { storeId: string; askQty: number }[];
}
export interface PastPromotion {
  name: string;
  percent: number;
  startDay: string;
  days: number;
  multiplier: number;
}
// Thử từng mức giảm để Admin so
export interface PercentOption {
  percent: number;
  multiplier: number;
  units: number;
  profit: number;
}
export interface PlanItem {
  sku: string;
  name: string;
  have: number;
  need: number;
}
export interface StorePlan {
  storeId: string;
  storeName: string;
  perDay: number;
  askQty: number;
  suggestedQty: number;
  // THEM: đợt còn xa, xin cao hơn mức thường; BU: đợt sát ngày, bù đúng mã còn thiếu
  mode: 'THEM' | 'BU';
  tripDay: string | null;
  arriveDay: string | null;
  // Tới nơi khi đợt đã bắt đầu
  late: boolean;
  // Hàng đang có và đang về đủ mấy ngày bán theo tốc độ trong đợt
  coverSaleDays: number | null;
  items: PlanItem[];
}
export interface GroupPlan {
  categoryId: string;
  name: string;
  percent: number;
  multiplier: number;
  multiplierLow: number;
  multiplierHigh: number;
  multiplierSource: 'KHONG_GIAM' | 'MODEL' | 'DOT_TRUOC' | 'ADMIN' | 'CHUA_CO';
  // Số đợt đã học và sai số khi thử lại trên các đợt gần đây
  occasion: boolean;
  learned: number;
  errorPercent: number | null;
  options: PercentOption[];
  past: PastPromotion[];
  marginPercent: number;
  // null: giảm mức này thì bán bằng hoặc dưới giá vốn
  breakEvenMultiplier: number | null;
  perDay: number;
  expectedUnits: number;
  normalUnits: number;
  extraUnits: number;
  profit: number;
  normalProfit: number;
  onHand: number;
  soonExpiry: number;
  warehouse: {
    orderQty: number;
    suggestedQty: number;
    orderBy: string | null;
    canOrder: boolean;
    leadDays: number | null;
    onHand: number;
    shortItems: PlanItem[];
  };
  accountant: { amount: number; dueDay: string | null };
  stores: StorePlan[];
  overlaps: string[];
}

const round = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;
const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((s, x) => s + of(x), 0);
// Món vừa bán nhanh lên thì lấy theo 28 ngày, để không báo đủ trong khi sắp hết
const rateOf = (groupPerDay: number, sold: number, groupSold: number, sold28: number) =>
  Math.max(groupSold > 0 ? (groupPerDay * sold) / groupSold : 0, sold28 / NORMAL_DAYS);
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
const inside = (day: string, from: string, to: string) => day >= from && day <= to;

// Chương trình phủ nhóm hàng: áp toàn bộ, hoặc áp từ nửa số danh mục con; chỉ vài sản phẩm lẻ thì không tính
export const coversGroup = (p: Pick<PlanPromotion, 'categories' | 'products'>, group: PlanGroup): boolean => {
  if (p.products?.length) return false;
  if (!p.categories?.length) return true;
  const own = new Set([group.id, ...group.leafIds]);
  const hit = p.categories.filter((c) => own.has(c)).length;
  return p.categories.includes(group.id) || (hit > 0 && hit * 2 >= group.leafIds.length);
};

// Những ngày bán bình thường gần nhất trước một mốc: bỏ ngày nhóm hàng đang giảm giá
export const normalDaysBefore = (before: string, covering: PlanPromotion[], take = NORMAL_DAYS, lookback = NORMAL_LOOKBACK_DAYS): string[] => {
  const out: string[] = [];
  for (let i = 1; i <= lookback && out.length < take; i++) {
    const day = addDays(before, -i);
    if (!covering.some((p) => inside(day, p.startDay, p.endDay))) out.push(day);
  }
  return out;
};

export const breakEvenMultiplierOf = (margin: number, percent: number): number | null => {
  const left = margin - percent / 100;
  return left > 1e-9 && margin > 0 ? margin / left : null;
};

const unitsByDayOf = (sales: DailySale[]): Map<string, number> => {
  const units = new Map<string, number>();
  sales.forEach((s) => units.set(s.day, (units.get(s.day) ?? 0) + s.units));
  return units;
};

// Các đợt đã qua của nhóm: bán mỗi ngày trong đợt gấp mấy lần ngày thường trong 28 ngày liền trước
export const samplesOf = (group: PlanGroup, promotions: PlanPromotion[], unitsByDay: Map<string, number>, today: string): PromotionSample[] => {
  const covering = promotions.filter((p) => coversGroup(p, group));
  // Trước ngày đầu có dữ liệu thì không phải là bán 0
  const firstDay = [...unitsByDay.keys()].reduce((min, d) => (d < min ? d : min), today);
  return covering
    .filter((p) => p.endDay < today && p.percent > 0)
    .flatMap((p) => {
      const normal = normalDaysBefore(p.startDay, covering, NORMAL_DAYS, NORMAL_DAYS).filter((d) => d >= firstDay);
      const base = sum(normal, (d) => unitsByDay.get(d) ?? 0) / (normal.length || 1);
      if (normal.length < MIN_NORMAL_DAYS || base <= 0) return [];
      const days = daysBetween(p.startDay, p.endDay) + 1;
      let units = 0;
      for (let i = 0; i < days; i++) units += unitsByDay.get(addDays(p.startDay, i)) ?? 0;
      return [{ groupId: group.id, name: p.name, percent: p.percent, startDay: p.startDay, endDay: p.endDay, days, normalUnits: base * days, multiplier: units / days / base, occasion: isOccasion(p.startDay, days) }];
    });
};

const allSamples = (facts: PlanFacts, today: string): PromotionSample[] =>
  facts.groups.flatMap((g) => samplesOf(g, facts.promotions, unitsByDayOf(facts.sales.filter((s) => s.groupId === g.id)), today));

// Chuyến cuối tới kịp trước đợt; không có thì chuyến đầu tới trong đợt
export const tripFor = (weekday: number | null, now: Date, startDay: string, endDay: string): string | null => {
  if (!weekday) return null;
  const today = toVnDay(now);
  const vnHour = (now.getUTCHours() + 7) % 24;
  const trips: string[] = [];
  for (let day = vnHour < TRIP_CUTOFF_HOUR ? today : addDays(today, 1); addDays(day, 1) <= endDay; day = addDays(day, 1)) {
    if (weekdayOf(day) === weekday) trips.push(day);
  }
  const before = trips.filter((d) => addDays(d, 1) <= startDay);
  return before.length ? before[before.length - 1] : (trips[0] ?? null);
};

// Số ngày bán thường tương đương từ một ngày tới trước ngày kia; ngày trong đợt nhân hệ số
export const saleWeightedDays = (from: string, until: string, startDay: string, endDay: string, multiplier: number): number => {
  let days = 0;
  for (let day = from; day < until; day = addDays(day, 1)) days += inside(day, startDay, endDay) ? multiplier : 1;
  return days;
};

export const planGroup = (
  group: PlanGroup,
  choice: Omit<GroupChoice, 'categoryId'>,
  facts: PlanFacts,
  range: { startDay: string; endDay: string },
  now: Date,
): GroupPlan => {
  const { startDay, endDay } = range;
  const today = toVnDay(now);
  const length = daysBetween(startDay, endDay) + 1;
  const { percent } = choice;
  const covering = facts.promotions.filter((p) => coversGroup(p, group));
  const sales = facts.sales.filter((s) => s.groupId === group.id);

  const normal = new Set(normalDaysBefore(today, covering));
  const usual = sales.filter((s) => normal.has(s.day));
  const units = sum(usual, (s) => s.units);
  const perDay = units / (normal.size || 1);
  const price = units > 0 ? sum(usual, (s) => s.gross) / units : 0;
  const cost = units > 0 ? sum(usual, (s) => s.cost) / units : 0;
  const margin = price > 0 ? (price - cost) / price : 0;

  const samples = allSamples(facts, today);
  const occasion = isOccasion(startDay, length);
  const forecaster = trainForecaster(samples, today);
  const forecast = percent > 0 ? forecaster.predict(group.id, percent, occasion) : null;
  const past: PastPromotion[] = nearestSamples(samples, { groupId: group.id, percent, occasion }).map((s) => ({
    name: s.name,
    percent: s.percent,
    startDay: s.startDay,
    days: s.days,
    multiplier: round(s.multiplier, 2),
  }));
  const source = percent === 0 ? 'KHONG_GIAM' : choice.multiplier ? 'ADMIN' : (forecast?.method ?? 'CHUA_CO');
  const multiplier = source === 'ADMIN' ? (choice.multiplier as number) : forecast ? round(forecast.multiplier) : 1;
  const guessed = source === 'MODEL' || source === 'DOT_TRUOC' ? forecast : null;
  const profitOf = (times: number, off: number) => Math.round(perDay * length * times * (price * (1 - off / 100) - cost));
  const options = PERCENT_STEPS.flatMap((off) => {
    const f = forecaster.predict(group.id, off, occasion);
    if (!f || perDay === 0) return [];
    const times = round(f.multiplier);
    return [{ percent: off, multiplier: times, units: Math.round(perDay * length * times), profit: profitOf(times, off) }];
  });

  const extraUnits = Math.max(0, Math.round(perDay * length * (multiplier - 1)));
  const expectedUnits = Math.round(perDay * length * multiplier);
  const stock = facts.stock.filter((s) => s.groupId === group.id);
  const warehouseIds = new Set(facts.stores.filter((s) => s.isWarehouse).map((s) => s.id));
  const inWarehouse = stock.filter((s) => warehouseIds.has(s.storeId));

  const lead = facts.leadDays.get(group.id) ?? null;
  const orderBy = lead === null ? null : addDays(startDay, -(Math.ceil(lead) + DISTRIBUTE_DAYS));
  const canOrder = orderBy !== null && orderBy >= today;
  const spare = Math.max(0, sum(inWarehouse, (s) => s.onHand + s.incomingAll) - perDay * WAREHOUSE_COVER_DAYS);
  const suggestedOrder = canOrder && percent > 0 ? Math.ceil(Math.max(0, extraUnits - spare) / 10) * 10 : 0;
  const orderQty = canOrder ? (choice.orderQty ?? suggestedOrder) : 0;

  const chain = new Map<string, { sku: string; name: string; sold: number; sold28: number; have: number }>();
  stock.forEach((s) => {
    const v = chain.get(s.variantId) ?? { sku: s.sku, name: s.productName, sold: 0, sold28: 0, have: 0 };
    chain.set(s.variantId, { ...v, sold: v.sold + s.sold, sold28: v.sold28 + s.sold28, have: v.have + s.onHand + s.incomingInTime });
  });
  const chainSold = sum([...chain.values()], (v) => v.sold);
  const chainDays = saleWeightedDays(addDays(today, 1), addDays(endDay, 1), startDay, endDay, multiplier);
  const shortItems = percent === 0 || chainSold === 0
    ? []
    : [...chain.values()]
        .map((v) => ({ sku: v.sku, name: v.name, have: v.have, need: Math.round(rateOf(perDay, v.sold, chainSold, v.sold28) * chainDays) }))
        .filter((v) => v.need >= 2 && v.have < v.need)
        .sort((a, b) => b.need - b.have - (a.need - a.have))
        .slice(0, MAX_ITEMS);

  const stores: StorePlan[] = facts.stores
    .filter((s) => !s.isWarehouse)
    .map((store) => {
      const storePerDay = sum(usual.filter((s) => s.storeId === store.id), (s) => s.units) / (normal.size || 1);
      const tripDay = tripFor(store.tripWeekday, now, startDay, endDay);
      const arriveDay = tripDay && addDays(tripDay, 1);
      const mode = tripDay && daysBetween(today, tripDay) > 7 ? 'THEM' : 'BU';
      let suggestedQty = 0;
      let items: PlanItem[] = [];
      const own = stock.filter((s) => s.storeId === store.id);
      if (percent > 0) {
        if (mode === 'THEM') {
          suggestedQty = Math.round(storePerDay * length * (multiplier - 1));
        } else {
          const sold = sum(own, (s) => s.sold);
          // Đủ bán tới khi chuyến kế tiếp tới nơi; hết chuyến thì xét tới hết đợt
          const until = tripDay ? addDays(tripDay, 8) : addDays(endDay, 1);
          const days = saleWeightedDays(addDays(today, 1), until, startDay, endDay, multiplier);
          items = own
            .map((s) => ({ sku: s.sku, name: s.productName, have: s.onHand + s.incomingInTime, need: Math.round(rateOf(storePerDay, s.sold, sold, s.sold28) * days) }))
            .filter((s) => s.need > s.have)
            .sort((a, b) => b.need - b.have - (a.need - a.have));
          suggestedQty = tripDay ? sum(items, (i) => i.need - i.have) : 0;
        }
      }
      const edited = choice.stores?.find((s) => s.storeId === store.id)?.askQty;
      return {
        storeId: store.id,
        storeName: store.name,
        perDay: round(storePerDay),
        askQty: tripDay ? (edited ?? suggestedQty) : 0,
        suggestedQty,
        mode,
        tripDay,
        arriveDay,
        late: arriveDay !== null && arriveDay > startDay,
        coverSaleDays: storePerDay > 0 ? Math.floor(sum(own, (s) => s.onHand + s.incomingInTime) / (storePerDay * multiplier)) : null,
        items: items.slice(0, MAX_ITEMS),
      };
    });

  return {
    categoryId: group.id,
    name: group.name,
    percent,
    multiplier,
    multiplierLow: guessed ? round(guessed.low) : multiplier,
    multiplierHigh: guessed ? round(guessed.high) : multiplier,
    multiplierSource: source,
    occasion,
    learned: forecaster.learned,
    errorPercent: forecaster.errorPercent,
    options,
    past: percent > 0 ? past : [],
    marginPercent: round(margin * 100),
    breakEvenMultiplier: percent === 0 ? 1 : ((b) => (b === null ? null : round(b)))(breakEvenMultiplierOf(margin, percent)),
    perDay: round(perDay),
    expectedUnits,
    normalUnits: Math.round(perDay * length),
    extraUnits,
    profit: profitOf(multiplier, percent),
    normalProfit: profitOf(1, 0),
    onHand: sum(stock, (s) => s.onHand),
    soonExpiry: sum(stock, (s) => s.soonExpiry),
    warehouse: { orderQty, suggestedQty: suggestedOrder, orderBy, canOrder, leadDays: lead === null ? null : Math.ceil(lead), onHand: sum(inWarehouse, (s) => s.onHand), shortItems },
    accountant: {
      amount: Math.round(orderQty * cost),
      dueDay: orderQty > 0 && orderBy ? addDays(orderBy, Math.ceil(lead as number) + SUPPLIER_TERM_DAYS) : null,
    },
    stores,
    overlaps: percent > 0 ? covering.filter((p) => p.isActive && p.startDay <= endDay && p.endDay >= startDay).map((p) => p.name) : [],
  };
};

const WEEKDAYS = ['', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy', 'Chủ nhật'];
const vi = (v: number) => v.toLocaleString('vi-VN');
const dm = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

// Mỗi dòng việc gồm ba phần: làm gì, để làm gì, vì sao ra số đó
export interface BriefLine {
  key: string;
  action: string;
  purpose?: string;
  reason?: string;
  // Số phải chuẩn bị; 0 là không phải làm gì
  target: number;
  progress?: number;
  items?: PlanItem[];
}

const whyMultiplier = (g: GroupPlan): string => {
  if (g.multiplierSource === 'ADMIN') return `Admin dự kiến bán gấp ${vi(g.multiplier)} lần ngày thường`;
  if (g.multiplierSource === 'DOT_TRUOC') return `${g.past.length} đợt giảm gần mức này nhất bán gấp trung bình ${vi(g.multiplier)} lần ngày thường`;
  if (g.multiplierSource === 'MODEL') return `hệ thống học từ ${g.learned} lần giảm giá trước, dự đoán bán gấp ${vi(g.multiplier)} lần ngày thường`;
  return 'chưa có đợt nào trước đây để so';
};

export const warehouseLine = (g: GroupPlan): BriefLine => {
  const w = g.warehouse;
  const short = w.shortItems.length ? ` ${w.shortItems.length} mã có thể hết giữa đợt.` : '';
  if (!w.canOrder) {
    return {
      key: g.categoryId,
      target: 0,
      action: `${g.name}: không kịp đặt thêm nhà cung cấp, dùng hàng có sẵn.${short}`,
      reason:
        w.orderBy === null
          ? 'Chưa có lịch sử giao hàng nên chưa tính được hạn đặt.'
          : `Nhà cung cấp giao mất ${w.leadDays} ngày, thêm ${DISTRIBUTE_DAYS} ngày để chuyển tới các cửa hàng, nên hạn đặt là ${dm(w.orderBy)}.`,
      items: w.shortItems,
    };
  }
  if (w.orderQty === 0) {
    return { key: g.categoryId, target: 0, action: `${g.name}: không cần đặt thêm.${short}`, reason: `Kho còn ${vi(w.onHand)} cái, đủ cho cả phần bán thêm trong đợt.`, items: w.shortItems };
  }
  return {
    key: g.categoryId,
    target: w.orderQty,
    action: `${g.name}: đặt thêm ${vi(w.orderQty)} cái, chậm nhất ${dm(w.orderBy as string)}.`,
    purpose: 'Hàng về kịp để chuyển tới các cửa hàng trước đợt.',
    reason: `Ngày thường cả chuỗi bán ${vi(g.perDay)} cái; ${whyMultiplier(g)}, tức thêm khoảng ${vi(g.extraUnits)} cái.`,
    items: w.shortItems,
  };
};

export const storeLine = (g: GroupPlan, s: StorePlan): BriefLine => {
  const key = `${g.categoryId}|${s.storeId}`;
  if (!s.tripDay || !s.arriveDay) {
    const cover = s.coverSaleDays === null ? '' : `; hàng đang có đủ khoảng ${vi(s.coverSaleDays)} ngày bán như trong đợt`;
    const short = s.items.length ? ` ${s.items.length} mã có thể hết giữa đợt.` : '';
    return { key, target: 0, action: `${g.name}: không còn chuyến hàng nào tới kịp${cover}.${short}`, items: s.items };
  }
  const trip = `chuyến ${WEEKDAYS[weekdayOf(s.tripDay)]} ${dm(s.tripDay)}, tới cửa hàng sáng ${dm(s.arriveDay)}${s.late ? ' (sau khi đợt đã bắt đầu)' : ''}`;
  if (s.askQty === 0) return { key, target: 0, action: `${g.name}: hàng đang có đủ cho đợt, không cần xin thêm.` };
  return {
    key,
    target: s.askQty,
    action: s.mode === 'THEM' ? `${g.name}: xin nhiều hơn mức thường ${vi(s.askQty)} cái trong ${trip}.` : `${g.name}: xin thêm ${vi(s.askQty)} cái trong ${trip}.`,
    purpose: 'Không hết hàng trong đợt.',
    reason: `Ngày thường cửa hàng bán ${vi(s.perDay)} cái; ${whyMultiplier(g)}.${s.mode === 'BU' ? ' Tính đủ bán tới khi chuyến tuần sau tới nơi.' : ''}`,
    items: s.items,
  };
};

export const accountantLines = (groups: GroupPlan[], money: (v: number) => string): BriefLine[] => {
  const buying = groups.filter((g) => g.accountant.amount > 0);
  if (!buying.length) return [{ key: 'none', target: 0, action: 'Đợt này không có đơn mua mới.' }];
  return buying.map((g) => ({
    key: g.categoryId,
    target: g.warehouse.orderQty,
    action: `${g.name}: đơn mua tăng thêm khoảng ${money(g.accountant.amount)}, tới hạn trả khoảng ${dm(g.accountant.dueDay as string)}.`,
    purpose: 'Duyệt đơn trong ngày để hàng về kịp, và chuẩn bị tiền trả.',
    reason: `${vi(g.warehouse.orderQty)} cái theo giá vốn bình quân; hạn trả tính ${SUPPLIER_TERM_DAYS} ngày sau khi nhận hàng.`,
  }));
};
