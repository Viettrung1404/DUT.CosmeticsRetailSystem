import { explainCoverage, explainReorder } from '../stock-explanations';

describe('câu giải thích mã nặng nhất', () => {
  const line = (productName: string, dailyRate: number) => ({
    productName,
    storeCode: 'STORE-01',
    dailyRate,
    onHand: 0,
    daysOfCover: 0,
    leadTimeDays: 1,
    shortageQty: 1,
    status: 'HET_HANG' as const,
    reorderPoint: 1,
    belowReorderPoint: true,
    belowReorderBy: 1,
  });

  it('thiếu bằng nhau thì chọn mã bán nhanh hơn (hết hàng)', () => {
    expect(explainCoverage([line('Chậm', 0.04), line('Nhanh', 0.25)], 28)).toContain('Nặng nhất: Nhanh');
  });

  it('thiếu bằng nhau thì chọn mã bán nhanh hơn (điểm đặt lại)', () => {
    expect(explainReorder([line('Chậm', 0.04), line('Nhanh', 0.25)])).toContain('Nặng nhất: Nhanh');
  });
});
