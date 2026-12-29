import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { IReportRepository, StoreRow } from '../../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../../services/report-scope.service';
import { GetBreakEvenUseCase, parseReportConfig } from '../get-break-even.use-case';

const NOW = new Date('2026-11-20T05:00:00Z'); // 20/11/2026 giờ VN
const store = (id: string, code: string, over: Partial<StoreRow> = {}): StoreRow => ({
  id, code, name: `Cửa hàng ${code}`, type: 'STORE', isActive: true, ...over,
});
const sales = (revenue: number, cost: number) => [
  { period: '2026-11', orders: 10, revenue, discount: 0, shipping: 0, cost, returns: 0, returnedCost: 0 },
];

const build = (config: unknown, stores: StoreRow[], series: (storeId: string, from: Date) => ReturnType<typeof sales>) => {
  const repo = {
    reportConfig: jest.fn().mockResolvedValue(config),
    listStores: jest.fn().mockResolvedValue(stores),
    revenueSeries: jest.fn(async (f) => series(f.storeIds![0], f.from)),
  } as unknown as jest.Mocked<IReportRepository>;
  const getScope = {
    execute: jest.fn().mockResolvedValue({ type: 'ALL', storeIds: [], employeeId: null }),
  } as unknown as GetUserDataScopeUseCase;
  return { repo, useCase: new GetBreakEvenUseCase(repo, new ReportScopeService(getScope)) };
};

describe('parseReportConfig', () => {
  it('thiếu cấu hình thì dùng mặc định G5', () => {
    expect(parseReportConfig(null)).toMatchObject({
      fixedCostPerStoreMonthly: 75_500_000,
      commissionRate: 0.02,
      fixedCostSource: 'mac_dinh',
      commissionSource: 'mac_dinh',
    });
  });

  it('bỏ qua giá trị sai kiểu, giữ giá trị hợp lệ', () => {
    const c = parseReportConfig({
      fixedCostPerStoreMonthly: '100',
      commissionRate: 0.05,
      monthlyTargets: { '2026-11': { CH01: 300_000_000, CH02: 'x' }, '2026-12': 5 },
    });
    expect(c.fixedCostSource).toBe('mac_dinh');
    expect(c.commissionRate).toBe(0.05);
    expect(c.commissionSource).toBe('settings');
    expect(c.monthlyTargets).toEqual({ '2026-11': { CH01: 300_000_000 } });
  });
});

describe('GetBreakEvenUseCase', () => {
  it('CH02 bán 120 tr sau 20/30 ngày, biên 37%, mặc định G5 → hòa vốn ≈ 215,7 tr, cuối tháng ≈ 83,4%', async () => {
    const { useCase } = build(null, [store('s2', 'CH02')], () => sales(120_000_000, 75_600_000));
    const result = await useCase.execute('u', { month: '2026-11' }, NOW);
    expect(result).toMatchObject({ daysInMonth: 30, daysElapsed: 20, daysRemaining: 10 });
    expect(result.stores[0]).toMatchObject({
      code: 'CH02',
      netRevenue: 120_000_000,
      grossMargin: 0.37,
      breakEvenRevenue: 215_714_286,
      achievedPercent: 55.6,
      projectedRevenue: 180_000_000,
      projectedPercentOfBreakEven: 83.4,
      marginSource: 'thang_nay',
    });
    expect(result.stores[0].explanation).toContain('CH02 đã bán 120 tr / hòa vốn 215,7 tr sau 20/30 ngày');
    expect(result.stores[0].explanation).toContain('83,4% hòa vốn');
    expect(result.meta).toEqual({ layer: 'tri_thuc', formulas: ['F1', 'F2', 'F3', 'F6'], assumptions: ['G5'] });
    expect('cost' in result.stores[0]).toBe(false);
  });

  it('có cấu hình và chỉ tiêu thì không ghi giả định G5, tính % đạt chỉ tiêu theo mã cửa hàng', async () => {
    const config = {
      fixedCostPerStoreMonthly: 50_000_000,
      commissionRate: 0.03,
      monthlyTargets: { '2026-11': { CH01: 240_000_000 } },
    };
    const { useCase } = build(config, [store('s1', 'CH01')], () => sales(120_000_000, 75_600_000));
    const result = await useCase.execute('u', { month: '2026-11' }, NOW);
    expect(result.meta.assumptions).toEqual([]);
    expect(result.stores[0]).toMatchObject({
      breakEvenRevenue: Math.round(50_000_000 / 0.34),
      target: 240_000_000,
      targetAchievedPercent: 50,
      targetRequiredPerRemainingDay: 12_000_000,
    });
  });

  it('bỏ kho tổng và cửa hàng ngừng hoạt động, tổng cộng đúng', async () => {
    const stores = [
      store('s1', 'CH01'),
      store('s2', 'CH02'),
      store('w', 'WH', { type: 'WAREHOUSE' }),
      store('x', 'OLD', { isActive: false }),
    ];
    const { useCase } = build(null, stores, () => sales(100_000_000, 60_000_000));
    const result = await useCase.execute('u', { month: '2026-11' }, NOW);
    expect(result.stores.map((s) => s.code)).toEqual(['CH01', 'CH02']);
    expect(result.total).toMatchObject({ storeCount: 2, netRevenue: 200_000_000, fixedCost: 151_000_000, grossMargin: 0.4 });
    expect(result.total.breakEvenRevenue).toBe(2 * 198_684_211);
  });

  it('chưa bán gì trong tháng thì lấy biên gộp tháng trước', async () => {
    const { useCase } = build(null, [store('s1', 'CH01')], (_id, from) =>
      from.getTime() === new Date('2026-09-30T17:00:00Z').getTime() ? sales(100_000_000, 70_000_000) : [],
    );
    const result = await useCase.execute('u', { month: '2026-11' }, NOW);
    expect(result.stores[0]).toMatchObject({ netRevenue: 0, grossMargin: 0.3, marginSource: 'thang_truoc' });
  });

  it('không có dữ liệu nào thì không tính được hòa vốn và nói rõ lý do', async () => {
    const { useCase } = build(null, [store('s1', 'CH01')], () => []);
    const result = await useCase.execute('u', { month: '2026-11' }, NOW);
    expect(result.stores[0].breakEvenRevenue).toBeNull();
    expect(result.stores[0].explanation).toContain('chưa có doanh thu');
  });

  it('cửa hàng chưa mở không làm mất mốc hòa vốn toàn chuỗi', async () => {
    const { useCase } = build(null, [store('s1', 'CH01'), store('s2', 'CH02')], (id) =>
      id === 's1' ? sales(100_000_000, 60_000_000) : [],
    );
    const result = await useCase.execute('u', { month: '2026-11' }, NOW);
    expect(result.stores[1].breakEvenRevenue).toBeNull();
    expect(result.total).toMatchObject({ storeCount: 1, fixedCost: 75_500_000, breakEvenRevenue: 198_684_211 });
  });

  it('tháng đã qua tính trọn tháng; tháng tương lai không có doanh thu', async () => {
    const past = build(null, [store('s1', 'CH01')], () => sales(300_000_000, 180_000_000));
    const r1 = await past.useCase.execute('u', { month: '2026-10' }, NOW);
    expect(r1).toMatchObject({ daysElapsed: 31, daysRemaining: 0 });
    expect(r1.stores[0].requiredPerRemainingDay).toBeNull();
    expect(r1.stores[0].explanation).toContain('cả tháng đạt');

    const future = build(null, [store('s1', 'CH01')], () => []);
    const r2 = await future.useCase.execute('u', { month: '2027-01' }, NOW);
    expect(r2.daysElapsed).toBe(0);
    expect(r2.stores[0].netRevenue).toBe(0);
  });
});
