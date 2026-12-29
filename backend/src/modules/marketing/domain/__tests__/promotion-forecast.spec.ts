import { addDays } from '@modules/reports/application/utils/report-calculations';
import { isOccasion, isOccasionDay, PromotionSample, trainForecaster } from '../promotion-forecast';

// Mỗi tháng một đợt 3 ngày, ngày thường bán 100 cái
const sample = (month: number, percent: number, multiplier: number, groupId = 'g'): PromotionSample => {
  const startDay = addDays('2025-01-01', month * 30);
  return { groupId, name: startDay, percent, startDay, endDay: addDays(startDay, 2), days: 3, normalUnits: 300, multiplier, occasion: false };
};
const PERCENTS = [10, 20, 30, 15, 25, 10, 30, 20, 15, 25, 20, 10];
const truth = (percent: number) => 1 + percent / 10;
// Số thật luôn dao động: đợt chẵn cao hơn 25%, đợt lẻ thấp hơn 25%
const history = PERCENTS.map((p, i) => sample(i, p, truth(p) * (i % 2 ? 0.75 : 1.25)));
const TODAY = '2026-02-01';

describe('model dự đoán đợt khuyến mãi', () => {
  it('học được giảm sâu hơn thì bán nhiều hơn', () => {
    const f = trainForecaster(history, TODAY);
    const at = (p: number) => f.predict('g', p, false)?.multiplier as number;
    expect(f.learned).toBe(12);
    expect(f.predict('g', 20, false)?.method).toBe('MODEL');
    expect(at(10)).toBeLessThan(at(20));
    expect(at(20)).toBeLessThan(at(30));
    expect(Math.abs(at(20) - 3)).toBeLessThan(0.5);
  });

  it('dữ liệu lộn xộn cũng không đoán giảm sâu hơn lại bán ít hơn', () => {
    const f = trainForecaster(PERCENTS.map((p, i) => sample(i, p, (p === 15 ? 3 : 2) * (i % 2 ? 0.75 : 1.25))), TODAY);
    expect(f.predict('g', 20, false)?.method).toBe('MODEL');
    const all = Array.from({ length: 41 }, (_, i) => 5 + i).map((p) => f.predict('g', p, false)?.multiplier as number);
    expect([...all].sort((a, b) => a - b)).toEqual(all);
  });

  it('không dùng đợt chưa xong và không nhìn vào tương lai', () => {
    const future = sample(20, 20, 9);
    expect(trainForecaster([...history, future], TODAY).predict('g', 20, false)).toEqual(trainForecaster(history, TODAY).predict('g', 20, false));
  });

  it('đợt mới kết thúc là tự cập nhật; khách đổi thói quen thì số đoán đi theo', () => {
    const before = trainForecaster(history, TODAY).predict('g', 20, false)?.multiplier as number;
    const changed = [12, 13, 14, 15].map((m) => sample(m, 20, 1.4));
    const after = trainForecaster([...history, ...changed], '2026-05-01').predict('g', 20, false)?.multiplier as number;
    expect(after).toBeLessThan(before * 0.75);
  });

  it('nhóm chưa từng giảm giá thì mượn kinh nghiệm nhóm khác; ít đợt quá thì dùng các đợt giống nhất', () => {
    expect(trainForecaster(history, TODAY).predict('moi', 20, false)?.method).toBe('MODEL');
    expect(trainForecaster(history.slice(0, 3), TODAY).predict('g', 20, false)).toMatchObject({ method: 'DOT_TRUOC' });
    expect(trainForecaster(history.slice(0, 3), TODAY).predict('moi', 20, false)).toBeNull();
  });

  it('mức giảm chưa từng có thì giữ ở mức sâu nhất đã thấy', () => {
    const f = trainForecaster(history, TODAY);
    expect(f.predict('moi', 70, false)?.multiplier).toBeCloseTo(f.predict('moi', 30, false)?.multiplier as number);
  });

  it('model thua rõ cách lấy đợt giống nhất thì tự quay về cách đó', () => {
    // Hai nhóm phản ứng ngược hẳn nhau, gộp chung là sai
    const two = PERCENTS.flatMap((p, i) => [sample(i, p, 1.1, 'a'), sample(i, p, 6, 'b')]);
    const f = trainForecaster(two, TODAY);
    expect(f.predict('a', 20, false)).toMatchObject({ method: 'DOT_TRUOC' });
    expect(f.predict('a', 20, false)?.multiplier).toBeCloseTo(1.1);
    expect(f.errorPercent).toBe(0);
  });

  it('tách dịp lễ khỏi mức giảm: cùng giảm 20% thì dịp lễ bán nhiều hơn ngày thường', () => {
    const mixed = PERCENTS.map((p, i) => ({ ...sample(i, p, (i % 2 ? 1.6 : 2.6) * (i % 4 < 2 ? 0.9 : 1.1)), occasion: i % 2 === 0 }));
    const f = trainForecaster(mixed, TODAY);
    expect(f.predict('g', 20, true)?.multiplier as number).toBeGreaterThan((f.predict('g', 20, false)?.multiplier as number) * 1.2);
  });

  it('nhận ra dịp lễ, kể cả Tết âm lịch và Black Friday', () => {
    expect(['2026-12-12', '2026-10-20', '2027-01-30', '2026-11-27', '2026-11-29'].map(isOccasionDay)).toEqual([true, true, true, true, true]);
    expect(['2026-12-30', '2026-06-06', '2027-02-06', '2026-11-26', '2026-11-30'].map(isOccasionDay)).toEqual([false, false, false, false, false]);
    expect(isOccasion('2026-12-25', 2)).toBe(true);
    expect(isOccasion('2026-12-25', 4)).toBe(false);
  });
});
