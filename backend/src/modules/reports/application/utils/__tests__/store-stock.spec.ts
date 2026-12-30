import { storeAdviceOf, storeMinStockOf, storeStockOf } from '../stock-calculations';

const of = (over: Partial<Parameters<typeof storeStockOf>[0]>) =>
  storeStockOf({ onHand: 0, coming: 0, soldQty: 0, windowDays: 28, soldQty90: 0, ...over });

describe('tồn cửa hàng theo chuyến tuần', () => {
  it.each([[0, 0], [1, 3], [2, 3], [3, 4], [8, 4], [9, 6], [40, 6]])('bán %i cái trong 90 ngày → giữ tối thiểu %i', (sold, keep) => {
    expect(storeMinStockOf(sold)).toBe(keep);
  });

  it('không bán trong 90 ngày thì không bày, không báo', () => {
    expect(of({})).toMatchObject({ status: 'ON_DINH', shortageQty: 0, awaiting: false });
    expect(of({ onHand: 1 })).toMatchObject({ status: 'KHONG_BAN', shortageQty: 0 });
  });

  it.each([
    [1, 3, 2],
    [3, 4, 2],
    [9, 6, 3],
  ])('bán %i trong 90 ngày: còn dưới nửa mức %i mới báo, ngưỡng %i', (sold, keep, trigger) => {
    expect(of({ onHand: trigger, soldQty90: sold })).toMatchObject({ shortageQty: 0 });
    expect(of({ onHand: trigger - 1, soldQty90: sold })).toMatchObject({ status: 'SAP_THIEU', shortageQty: keep - (trigger - 1) });
  });

  it('mã bán nhanh: ngưỡng là 8 ngày bán, giữ 28 ngày bán', () => {
    // 56 cái / 28 ngày = 2 cái/ngày → ngưỡng 16, giữ 56
    expect(of({ onHand: 16, soldQty: 56, soldQty90: 150 })).toMatchObject({ status: 'ON_DINH', shortageQty: 0 });
    expect(of({ onHand: 15, soldQty: 56, soldQty90: 150 })).toMatchObject({ status: 'SAP_THIEU', shortageQty: 41 });
    expect(of({ onHand: 10, coming: 5, soldQty: 56, soldQty90: 150 })).toMatchObject({ status: 'SAP_THIEU', shortageQty: 41 });
  });

  it('hàng đang về đủ thì thôi báo, ghi là đang xử lý; còn 0 mà chưa có gì là hết hàng', () => {
    expect(of({ onHand: 0, coming: 6, soldQty: 6, soldQty90: 18 })).toMatchObject({ status: 'ON_DINH', shortageQty: 0, awaiting: true });
    expect(of({ soldQty: 6, soldQty90: 18 })).toMatchObject({ status: 'HET_HANG', shortageQty: 6 });
    expect(of({ soldQty90: 2 })).toMatchObject({ status: 'HET_HANG', shortageQty: 3 });
  });

  it('câu gợi ý', () => {
    const base = { coming: 0, soldQty: 28, windowDays: 28, dailyRate: 1, today: '2026-12-28' };
    expect(storeAdviceOf({ ...base, status: 'HET_HANG', shortageQty: 6, onHand: 0 })).toBe(
      'Theo tốc độ bán hiện tại, cần xin ít nhất 6 cái để không hết hàng trước chuyến sau.',
    );
    expect(storeAdviceOf({ ...base, status: 'ON_DINH', shortageQty: 0, onHand: 28 })).toBe('Dự kiến đủ bán đến 25/01.');
    expect(storeAdviceOf({ ...base, status: 'KHONG_BAN', shortageQty: 0, onHand: 4, soldQty: 0 })).toBeNull();
  });
});
