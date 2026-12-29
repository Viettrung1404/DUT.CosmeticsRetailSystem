import { changePercent, KeyedChange, RevenueSplit } from './report-calculations';

const fmtNumber = (v: number, digits = 1) =>
  (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits).replace(/\.0+$/, '').replace('.', ',');

// 1.250.000 → "1,3 tr"; dưới 1 triệu giữ số đồng
export const formatMoney = (value: number): string => {
  const sign = value < 0 ? '−' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}${fmtNumber(abs / 1_000_000)} tr`;
  return `${sign}${Math.round(abs).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}đ`;
};

export const formatPercent = (value: number | null): string =>
  value === null ? 'không xác định' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${fmtNumber(Math.abs(value))}%`;

export const explainRevenueChange = (
  current: { orders: number; netRevenue: number },
  previous: { orders: number; netRevenue: number },
  split: RevenueSplit,
): string => {
  if (!previous.netRevenue) return 'Kỳ so sánh không có doanh thu nên chưa tính được tỷ lệ thay đổi.';
  const revChange = changePercent(current.netRevenue, previous.netRevenue);
  if (split.totalChange === 0) return 'Doanh thu không đổi so với kỳ so sánh.';
  const ordersChange = changePercent(current.orders, previous.orders);
  const aovPrev = previous.orders ? previous.netRevenue / previous.orders : 0;
  const aovCur = current.orders ? current.netRevenue / current.orders : 0;
  const aovChange = changePercent(aovCur, aovPrev);
  const byOrders = Math.abs(split.byOrders) >= Math.abs(split.byAverageOrderValue);
  const main = byOrders
    ? `do số đơn (${formatPercent(ordersChange)}), giá trị TB đơn ${formatPercent(aovChange)}`
    : `do giá trị TB đơn (${formatPercent(aovChange)}), số đơn ${formatPercent(ordersChange)}`;
  return (
    `Doanh thu thuần ${formatPercent(revChange)} so với kỳ so sánh, chủ yếu ${main}. ` +
    `Phần do số đơn ${formatMoney(split.byOrders)}, phần do giá trị TB đơn ${formatMoney(split.byAverageOrderValue)}.`
  );
};

const shareOf = (delta: number, total: number) => Math.round((delta / total) * 100);

// Chỉ ra danh mục và khung giờ đóng góp nhiều nhất vào mức tăng / giảm của doanh thu
export const explainTrendShift = (
  currentTotal: number,
  previousTotal: number,
  categories: KeyedChange[],
  bands: KeyedChange[],
): string => {
  if (!previousTotal) return 'Kỳ so sánh không có doanh thu nên chưa tính được mức thay đổi.';
  const total = currentTotal - previousTotal;
  if (total === 0) return 'Doanh thu không đổi so với kỳ trước.';
  const head = `Doanh thu ${total < 0 ? 'giảm' : 'tăng'} ${fmtNumber(Math.abs(changePercent(currentTotal, previousTotal) ?? 0))}% so với kỳ trước`;
  const sameDirection = (list: KeyedChange[]) => list.filter((c) => Math.sign(c.change) === Math.sign(total)).slice(0, 2);
  const describe = (c: KeyedChange, totalDelta: number, prefix: string) =>
    `${prefix}${c.name} (${formatPercent(c.changePercent)}, chiếm ${shareOf(c.change, totalDelta)}% mức ${total < 0 ? 'giảm' : 'tăng'})`;
  const catTotal = categories.reduce((s, c) => s + c.change, 0);
  const bandTotal = bands.reduce((s, b) => s + b.change, 0);
  const parts = [
    ...(catTotal ? sameDirection(categories).map((c) => describe(c, catTotal, 'danh mục ')) : []),
    ...(bandTotal ? sameDirection(bands).slice(0, 1).map((b) => describe(b, bandTotal, 'khung ')) : []),
  ];
  return parts.length ? `${head}; lệch tập trung ở ${parts.join(' và ')}.` : `${head}.`;
};
