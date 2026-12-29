import { daysBetween } from '@modules/reports/application/utils/stock-calculations';

const NEIGHBOURS = 3;
// Đợt cách 180 ngày chỉ còn nặng một nửa, để bắt kịp khi khách đổi thói quen
const HALF_LIFE_DAYS = 180;
// Đợt bán ít thì tỷ lệ dao động mạnh nên nhẹ cân hơn
const SMALL_SALE_UNITS = 15;
const MIN_SAMPLES = 6;
const MIN_CHECKS = 6;
const RECENT_CHECKS = 20;
const COVERAGE = 0.8;
// Hai cách thường sát nhau; chỉ bỏ model khi nó thua rõ, tránh đổi qua đổi lại vì may rủi
const CLEARLY_WORSE = 1.1;
const GRID_FROM = 5;
const GRID_TO = 50;
export const PERCENT_STEPS = [10, 15, 20, 25, 30];

// Một đợt đã qua của một nhóm hàng
export interface PromotionSample {
  groupId: string;
  name: string;
  percent: number;
  startDay: string;
  endDay: string;
  days: number;
  // Số bán của ngày thường trước đợt, nhân số ngày của đợt
  normalUnits: number;
  multiplier: number;
  // Phần lớn số ngày rơi vào dịp lễ, tức khách mua nhiều kể cả khi không giảm giá
  occasion: boolean;
}
export interface Forecast {
  multiplier: number;
  low: number;
  high: number;
  method: 'MODEL' | 'DOT_TRUOC';
}
export interface Forecaster {
  // Số đợt đã học và sai số khi dự đoán lại các đợt đó mà chưa cho xem kết quả
  learned: number;
  errorPercent: number | null;
  predict(groupId: string, percent: number, occasion: boolean): Forecast | null;
}
type Target = Pick<PromotionSample, 'groupId' | 'percent' | 'startDay' | 'occasion'>;

// Ngày mùng 1 Tết theo dương lịch
const TET_DAYS = ['2025-01-29', '2026-02-17', '2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03'];
const TET_LEAD_DAYS = 21;
const OCCASIONS: [string, string][] = [
  ['02-12', '02-14'],
  ['03-05', '03-08'],
  ['10-17', '10-20'],
  ['11-10', '11-12'],
  ['12-10', '12-13'],
  ['12-20', '12-25'],
];
export const isOccasionDay = (day: string): boolean => {
  const md = day.slice(5);
  if (OCCASIONS.some(([from, to]) => md >= from && md <= to)) return true;
  if (TET_DAYS.some((tet) => day < tet && daysBetween(day, tet) <= TET_LEAD_DAYS)) return true;
  // Cuối tuần Black Friday: thứ Sáu cuối tháng 11 tới Chủ nhật
  const lastFriday = Array.from({ length: 7 }, (_, i) => `${day.slice(0, 4)}-11-${30 - i}`).find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 5) as string;
  return day >= lastFriday && daysBetween(lastFriday, day) <= 2;
};
export const isOccasion = (startDay: string, days: number): boolean => {
  const all = Array.from({ length: days }, (_, i) => new Date(Date.parse(`${startDay}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
  return all.filter(isOccasionDay).length * 2 >= days;
};

const weigh = <T>(list: T[], value: (x: T) => number, weight: (x: T) => number) => {
  const total = list.reduce((s, x) => s + weight(x), 0);
  return total > 0 ? list.reduce((s, x) => s + value(x) * weight(x), 0) / total : 0;
};
const sizeWeight = (s: PromotionSample) => s.normalUnits / (s.normalUnits + SMALL_SALE_UNITS);

export const nearest = <T extends { percent: number; startDay: string }>(past: T[], percent: number): T[] =>
  [...past]
    .sort((a, b) => Math.abs(a.percent - percent) - Math.abs(b.percent - percent) || b.startDay.localeCompare(a.startDay))
    .slice(0, NEIGHBOURS);

const ownPast = (past: PromotionSample[], target: Pick<Target, 'groupId' | 'occasion'>): PromotionSample[] => {
  const own = past.filter((s) => s.groupId === target.groupId);
  const alike = own.filter((s) => s.occasion === target.occasion);
  return alike.length ? alike : own;
};
// Các đợt giống nhất của chính nhóm hàng: cùng là dịp lễ hoặc cùng là ngày thường, rồi tới mức giảm gần nhất
export const nearestSamples = (past: PromotionSample[], target: Pick<Target, 'groupId' | 'percent' | 'occasion'>): PromotionSample[] => nearest(ownPast(past, target), target.percent);

// K-NN: trung bình các đợt giống nhất
const byNeighbours = (past: PromotionSample[], target: Target): number | null => {
  const near = nearestSamples(past, target);
  return near.length ? weigh(near, (s) => s.multiplier, () => 1) : null;
};

// Hồi quy trên mọi nhóm hàng: log(số lần) theo mức giảm và có rơi vào dịp lễ không
const byRegression = (past: PromotionSample[], target: Target): number => {
  const weight = (s: PromotionSample) => sizeWeight(s) * 0.5 ** (daysBetween(s.startDay, target.startDay) / HALF_LIFE_DAYS);
  // Ngoài khoảng mức giảm từng có thì giữ ở mép, không đoán xa hơn
  const seen = past.map((s) => s.percent);
  const percent = Math.min(Math.max(target.percent, Math.min(...seen)), Math.max(...seen));
  const depth = (s: { percent: number }) => s.percent / 20;
  const festive = (s: { occasion: boolean }) => (s.occasion ? 1 : 0);
  const y = (s: PromotionSample) => Math.log(s.multiplier);
  const mean = (f: (s: PromotionSample) => number) => weigh(past, f, weight);
  const [meanD, meanF, meanY] = [mean(depth), mean(festive), mean(y)];
  const cross = (f: (s: PromotionSample) => number, g: (s: PromotionSample) => number) => past.reduce((t, s) => t + weight(s) * f(s) * g(s), 0);
  const d = (s: PromotionSample) => depth(s) - meanD;
  const o = (s: PromotionSample) => festive(s) - meanF;
  const r = (s: PromotionSample) => y(s) - meanY;
  const [dd, oo, mixed, dy, oy] = [cross(d, d) + 1, cross(o, o) + 1, cross(d, o), cross(d, r), cross(o, r)];
  const det = dd * oo - mixed * mixed;
  // Giảm sâu hơn hay trúng dịp lễ đều không được làm bán ít đi
  const byDepth = Math.max(0, (dy * oo - oy * mixed) / det);
  const byOccasion = Math.max(0, (oy * dd - dy * mixed) / det);
  return Math.exp(meanY + byDepth * (depth({ percent }) - meanD) + byOccasion * (festive(target) - meanF));
};

const raw = (past: PromotionSample[], target: Target): number => {
  const regression = byRegression(past, target);
  const neighbours = byNeighbours(past, target);
  return neighbours === null ? regression : Math.sqrt(neighbours * regression);
};

// Giảm sâu hơn thì không bán ít hơn: xét mọi mức từ 5% tới 50%, mức nào đoán ngược thì lấy trung bình với các mức kề nó
const combined = (past: PromotionSample[], target: Target): number => {
  const asked = Math.min(Math.max(Math.round(target.percent), GRID_FROM), GRID_TO);
  const blocks: { percents: number[]; value: number }[] = [];
  for (let percent = GRID_FROM; percent <= GRID_TO; percent++) {
    let block = { percents: [percent], value: Math.log(raw(past, { ...target, percent })) };
    while (blocks.length && blocks[blocks.length - 1].value > block.value) {
      const last = blocks.pop() as (typeof blocks)[number];
      const size = last.percents.length + block.percents.length;
      block = { percents: [...last.percents, ...block.percents], value: (last.value * last.percents.length + block.value * block.percents.length) / size };
    }
    blocks.push(block);
  }
  return Math.exp((blocks.find((b) => b.percents.includes(asked)) as (typeof blocks)[number]).value);
};

const quantile = (values: number[], q: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
};

// Học lại từ toàn bộ các đợt đã xong mỗi lần gọi, nên đợt mới kết thúc là được tính ngay.
// Tự chấm: dự đoán lại từng đợt cũ chỉ bằng dữ liệu trước đợt đó; model thua K-NN thì dùng K-NN.
export const trainForecaster = (samples: PromotionSample[], today: string): Forecaster => {
  const known = samples
    .filter((s) => s.endDay < today && s.multiplier > 0 && s.normalUnits > 0)
    .sort((a, b) => a.startDay.localeCompare(b.startDay));
  const checks = known
    .flatMap((s) => {
      const before = known.filter((p) => p.endDay < s.startDay);
      const neighbours = byNeighbours(before, s);
      if (before.length < MIN_SAMPLES || neighbours === null) return [];
      const off = (guess: number) => Math.abs(Math.log(guess / s.multiplier));
      const model = combined(before, s);
      return [{ sample: s, model, neighbours, modelOff: off(model), neighboursOff: off(neighbours) }];
    });
  const recent = checks.slice(-RECENT_CHECKS);
  const score = (of: (c: (typeof checks)[number]) => number) => weigh(recent, of, (c) => sizeWeight(c.sample));
  const useModel = known.length >= MIN_SAMPLES && (recent.length < MIN_CHECKS || score((c) => c.modelOff) <= score((c) => c.neighboursOff) * CLEARLY_WORSE);
  const spread = checks.length >= MIN_CHECKS ? Math.exp(quantile(checks.map((c) => (useModel ? c.modelOff : c.neighboursOff)), COVERAGE)) : null;
  // Sai số tính theo số cái bán ra, như cách đọc "lệch bao nhiêu phần trăm"
  const actual = recent.reduce((t, c) => t + c.sample.multiplier * c.sample.normalUnits, 0);
  const missed = recent.reduce((t, c) => t + Math.abs((useModel ? c.model : c.neighbours) - c.sample.multiplier) * c.sample.normalUnits, 0);

  return {
    learned: known.length,
    errorPercent: recent.length >= MIN_CHECKS ? Math.round((missed / actual) * 100) : null,
    predict: (groupId, percent, occasion) => {
      const target = { groupId, percent, startDay: today, occasion };
      const near = nearestSamples(known, target).map((s) => s.multiplier);
      // Nhóm chưa từng giảm giá thì mượn kinh nghiệm của các nhóm khác
      const modelled = useModel || (near.length === 0 && known.length >= MIN_SAMPLES);
      const multiplier = modelled ? combined(known, target) : byNeighbours(known, target);
      if (multiplier === null) return null;
      const low = spread ? multiplier / spread : Math.min(multiplier, ...near);
      const high = spread ? multiplier * spread : Math.max(multiplier, ...near);
      return { multiplier, low, high, method: modelled ? 'MODEL' : 'DOT_TRUOC' };
    },
  };
};
