import { formatMoney } from './report-explanations';
import { CoPurchasePair, RepurchaseGroup, SLOW_MOVER_MIN_UNITS, StockStatus, Urgency } from './stock-calculations';

const vn = (v: number, digits = 1) =>
  (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits).replace(/\.0+$/, '').replace('.', ',');

export interface CoverageLine {
  productName: string;
  storeCode: string;
  dailyRate: number;
  onHand: number;
  daysOfCover: number | null;
  leadTimeDays: number;
  shortageQty: number;
  status: StockStatus;
  storeType?: string;
}

export const explainCoverage = (lines: CoverageLine[], windowDays: number): string => {
  const selling = lines.filter((l) => l.dailyRate > 0 || l.status === 'HET_HANG' || l.status === 'SAP_THIEU');
  if (!selling.length) return `Chưa có mã nào bán được trong ${windowDays} ngày qua nên chưa tính được tốc độ bán.`;
  const short = selling.filter((l) => l.status === 'HET_HANG' || l.status === 'SAP_THIEU');
  const excess = selling.filter((l) => l.status === 'THUA').length;
  const head = short.length
    ? `${short.length} mã sẽ thiếu hàng trước khi hàng về`
    : 'Chưa có mã nào dự kiến thiếu hàng trước khi hàng về';
  const slow = lines.filter((l) => l.status === 'BAN_CHAM').length;
  const slowNote = slow ? `, ${slow} mã bán chậm (dưới ${SLOW_MOVER_MIN_UNITS} đơn vị/28 ngày) được tách riêng, không tính là thiếu hàng` : '';
  const tail = `${excess ? `, ${excess} mã tồn đủ bán trên 90 ngày` : ''}${slowNote}`;
  const top = [...short].sort((a, b) => b.shortageQty - a.shortageQty || b.dailyRate - a.dailyRate)[0];
  if (!top) return `${head}${tail}.`;
  const stock =
    top.onHand <= 0 ? 'đã hết hàng' : `tồn ${top.onHand} đủ ${vn(top.daysOfCover ?? 0)} ngày`;
  const need =
    top.storeType && top.storeType !== 'WAREHOUSE'
      ? `cần xin ít nhất ${top.shortageQty} cho tới chuyến sau`
      : `hàng về sau ${vn(top.leadTimeDays)} ngày → thiếu khoảng ${top.shortageQty}`;
  return `${head}${tail}. Nặng nhất: ${top.productName} ở ${top.storeCode} bán ${vn(top.dailyRate, 2)}/ngày, ${stock}, ${need}.`;
};

export interface ReorderLine {
  productName: string;
  storeCode: string;
  dailyRate: number;
  onHand: number;
  leadTimeDays: number;
  reorderPoint: number;
  belowReorderPoint: boolean;
  belowReorderBy: number;
  slowMover?: boolean;
}

export const explainReorder = (lines: ReorderLine[], slowReached = 0): string => {
  if (!lines.length) return 'Chưa có mã nào bán được trong kỳ nên chưa tính được điểm đặt lại.';
  const reached = lines.filter((l) => l.belowReorderPoint);
  const slowNote = slowReached
    ? ` Ngoài ra ${slowReached} mã bán chậm (dưới ${SLOW_MOVER_MIN_UNITS} đơn vị/28 ngày) cũng tồn thấp nhưng được tách riêng, không tính là chạm điểm.`
    : '';
  if (!reached.length) return `Chưa mã nào chạm điểm đặt lại (đã xét ${lines.length} mã đang bán).${slowNote}`;
  const top = [...reached].sort((a, b) => b.belowReorderBy - a.belowReorderBy || b.dailyRate - a.dailyRate)[0];
  return (
    `${reached.length}/${lines.length} mã đã chạm điểm đặt lại. Nặng nhất: ${top.productName} ở ${top.storeCode}: ` +
    `điểm đặt lại ${top.reorderPoint} (bán ${vn(top.dailyRate, 2)}/ngày × ${vn(top.leadTimeDays)} ngày chờ hàng + 3 ngày tồn an toàn), tồn ${top.onHand} thấp hơn ${top.belowReorderBy}.${slowNote}`
  );
};

export interface AbcSummary {
  code: string;
  windowDays: number;
  aItems: number;
  aShare: number;
  cItems: number;
  cShare: number;
}

export const explainAbc = (stores: AbcSummary[]): string => {
  const parts = stores
    .filter((s) => s.aItems + s.cItems > 0)
    .slice(0, 3)
    .map(
      (s) =>
        `${s.code}: ${s.aItems} mã nhóm A tạo ${vn(s.aShare)}% doanh thu ${s.windowDays} ngày; ${s.cItems} mã nhóm C chỉ ${vn(s.cShare)}%`,
    );
  return parts.length ? `${parts.join('. ')}.` : 'Chưa có doanh thu trong kỳ để phân nhóm ABC.';
};

export const explainCapital = (
  store: { code: string; capital: number; capitalDays: number | null; netRevenue: number; recoveredCost: number; grossProfit: number },
): string => {
  const days = store.capitalDays === null ? 'chưa bán gì nên chưa so được với giá vốn bán ra' : `bằng ${vn(store.capitalDays)} ngày giá vốn bán ra`;
  return (
    `${store.code}: ${formatMoney(store.capital)} vốn nằm trong tồn, ${days}; kỳ này bán thu ${formatMoney(store.netRevenue)} ` +
    `(đã thu hồi ${formatMoney(store.recoveredCost)} vốn), lãi gộp ${formatMoney(store.grossProfit)}.`
  );
};

export const explainDeadStock = (input: {
  deadCount: number;
  deadDays: number;
  tiedCapital: number | null;
  urgentBatches: number;
  expiredBatches: number;
  nearBatches: number;
  topBatch: { productName: string; daysToExpiry: number; daysToSellOut: number | null; storeCode: string } | null;
}): string => {
  const parts: string[] = [];
  parts.push(
    input.deadCount
      ? `${input.deadCount} mã còn tồn mà ${input.deadDays} ngày không bán${input.tiedCapital !== null ? `, kẹt ${formatMoney(input.tiedCapital)}` : ''}`
      : `Không có mã nào còn tồn mà ${input.deadDays} ngày không bán`,
  );
  parts.push(
    input.nearBatches + input.expiredBatches
      ? `${input.nearBatches} lô cận date (dưới 3 tháng), ${input.expiredBatches} lô đã hết hạn, trong đó ${input.urgentBatches} lô gấp`
      : 'không có lô cận date',
  );
  const b = input.topBatch;
  const sell = b
    ? b.daysToSellOut === null
      ? 'không có tốc độ bán nên không bán hết kịp'
      : `bán hết cần ${vn(b.daysToSellOut)} ngày`
    : '';
  return `${parts.join('; ')}.${b ? ` Gấp nhất: ${b.productName} ở ${b.storeCode} còn ${b.daysToExpiry} ngày hạn, ${sell}.` : ''}`;
};

export const URGENCY_LABEL: Record<Urgency, string> = { HET_HAN: 'Đã hết hạn', GAP: 'Gấp', CHU_Y: 'Cần chú ý' };

export const explainCashOutflow = (input: {
  horizonDays: number;
  total: number;
  supplier: { balance: number; overdue: number; dueInHorizon: number } | null;
  salary: number;
  commission: number;
}): string => {
  const parts: string[] = [];
  if (input.supplier) {
    const s = input.supplier;
    parts.push(
      `nợ NCC ${formatMoney(s.overdue + s.dueInHorizon)} đến hạn` + (s.overdue ? ` (quá hạn ${formatMoney(s.overdue)})` : '') + ` trên tổng nợ ${formatMoney(s.balance)}`,
    );
  }
  parts.push(`lương cố định ${formatMoney(input.salary)}`, `hoa hồng chưa chi ${formatMoney(input.commission)}`);
  return `${input.horizonDays} ngày tới phải chi khoảng ${formatMoney(input.total)}: ${parts.join(', ')}.`;
};

export const explainCoPurchase = (pairs: CoPurchasePair[], totalOrders: number, windowDays: number): string => {
  if (!totalOrders) return `Chưa có đơn trong ${windowDays} ngày qua để tìm cặp mua cùng.`;
  const top = pairs[0];
  if (!top) return `Chưa có cặp sản phẩm nào đủ số đơn mua cùng trong ${totalOrders} đơn của ${windowDays} ngày qua.`;
  return `${top.aName} + ${top.bName}: ${top.orders} đơn mua cùng, cao gấp ${vn(top.lift)} lần so với khi hai món được mua độc lập (lift) trong ${totalOrders} đơn của ${windowDays} ngày qua.`;
};

export const explainRepurchase = (
  overall: RepurchaseGroup,
  membership: RepurchaseGroup[],
  tiers: RepurchaseGroup[],
): string => {
  if (!overall.customers) return 'Chưa có khách nào mua trong 12 tháng qua.';
  const member = membership.find((g) => g.key === 'member');
  const walkIn = membership.find((g) => g.key === 'walk_in');
  const parts = [`${vn(overall.repurchaseRate)}% khách mua lại (≥ 2 đơn trong 12 tháng)`];
  if (member && walkIn) parts.push(`thành viên ${vn(member.repurchaseRate)}%, khách quầy ${vn(walkIn.repurchaseRate)}%`);
  const ranked = [...tiers].filter((t) => t.customers > 0).sort((a, b) => b.repurchaseRate - a.repurchaseRate);
  if (ranked.length >= 2) parts.push(`hạng cao nhất ${ranked[0].name} ${vn(ranked[0].repurchaseRate)}%, thấp nhất ${ranked[ranked.length - 1].name} ${vn(ranked[ranked.length - 1].repurchaseRate)}%`);
  return `${parts.join('; ')}.`;
};

export const explainSeasonal = (input: {
  month: string;
  lastYearMonth: string;
  lastYearRevenue: number;
  index: number | null;
  forecast: number | null;
  growth: number;
}): string => {
  if (!input.lastYearRevenue) return `Chưa có doanh thu tháng ${input.lastYearMonth} (cùng kỳ năm trước) nên chưa dự báo được tháng ${input.month}.`;
  const mult = input.index === null ? '' : ` (gấp ${vn(input.index)} lần trung bình tháng)`;
  const need = input.index === null ? ' Chưa đủ 12 tháng dữ liệu để biết đây có phải tháng cao điểm.' : '';
  return `Tháng ${input.lastYearMonth} doanh thu ${formatMoney(input.lastYearRevenue)}${mult} → dự báo tháng ${input.month} khoảng ${formatMoney(input.forecast ?? 0)} (tăng ${vn(input.growth * 100)}% so với cùng kỳ).${need}`;
};

export const explainSegments = (
  total: number,
  segments: { label: string; customers: number; monetary: number }[],
): string => {
  if (!total) return 'Chưa có khách mua trong 12 tháng qua để phân nhóm.';
  const biggest = [...segments].sort((a, b) => b.customers - a.customers)[0];
  const risk = segments.find((s) => s.label === 'Có nguy cơ rời bỏ');
  const tail = risk && risk.customers ? `; ${risk.customers} khách có nguy cơ rời bỏ còn chi ${formatMoney(risk.monetary)}` : '';
  return `${total} khách có mua trong 12 tháng; nhóm đông nhất là ${biggest.label} (${biggest.customers} khách)${tail}.`;
};
