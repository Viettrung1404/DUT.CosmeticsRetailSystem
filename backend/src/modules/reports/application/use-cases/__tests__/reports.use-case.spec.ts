import { ForbiddenException } from '@nestjs/common';
import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { IReportRepository } from '../../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../../services/report-scope.service';
import { ExportReportUseCase } from '../export-report.use-case';
import { GetBreakEvenUseCase } from '../get-break-even.use-case';
import { GetBundleReportUseCase } from '../get-bundle-report.use-case';
import { explainDailyTarget, formatTimeToClose, GetDashboardUseCase } from '../get-dashboard.use-case';
import { GetForecastUseCase } from '../get-forecast.use-case';
import { GetHrReportUseCase } from '../get-hr-report.use-case';
import { GetRevenueReportUseCase } from '../get-revenue-report.use-case';
import { GetProductReportUseCase } from '../get-product-report.use-case';
import { GetRfmReportUseCase } from '../get-rfm-report.use-case';
import { GetStaffKpiUseCase } from '../get-staff-kpi.use-case';
import { GetTrendsUseCase } from '../get-trends.use-case';
import { IReportFileRenderer } from '../../ports/report-file-renderer.port';
import { RfmService } from '../../services/rfm.service';

const makeRepo = (): jest.Mocked<IReportRepository> => ({
  revenueSeries: jest.fn().mockResolvedValue([]),
  orderOutcomes: jest.fn().mockResolvedValue([]),
  revenueByChannel: jest.fn().mockResolvedValue([]),
  productSales: jest.fn().mockResolvedValue([]),
  bundleSales: jest.fn().mockResolvedValue([]),
  slowMovers: jest.fn().mockResolvedValue([]),
  staffPerformance: jest.fn().mockResolvedValue([]),
  customerActivity: jest.fn().mockResolvedValue([]),
  lowStockCount: jest.fn().mockResolvedValue(0),
  newCustomers: jest.fn().mockResolvedValue(0),
  pendingOrders: jest.fn().mockResolvedValue(0),
  alertCounts: jest.fn().mockResolvedValue({
    pendingOver24h: 0,
    pendingUnder24h: 0,
    transfersToProcess: 0,
    transfersToReceive: 0,
    purchaseOrdersAwaiting: 0,
    posSessionsOpen: 0,
    posSessionsStale: 0,
  }),
  categoryRevenue: jest.fn().mockResolvedValue([]),
  categorySeries: jest.fn().mockResolvedValue([]),
  salesHeatmap: jest.fn().mockResolvedValue([]),
  listStores: jest.fn().mockResolvedValue([]),
  reportConfig: jest.fn().mockResolvedValue(null),
  stockRows: jest.fn().mockResolvedValue([]),
  displayedCounts: jest.fn().mockResolvedValue(new Map()),
  chainSalesByVariant: jest.fn().mockResolvedValue(new Map()),
  transferLeadTimeDays: jest.fn().mockResolvedValue(null),
  supplierLeadTimes: jest.fn().mockResolvedValue([]),
  incomingQuantities: jest.fn().mockResolvedValue([]),
  warehouseOnHand: jest.fn().mockResolvedValue(new Map()),
  requestedQuantities: jest.fn().mockResolvedValue([]),
  roleNameOf: jest.fn().mockResolvedValue(null),
  dutyCounts: jest.fn(),
  latePurchaseOrders: jest.fn().mockResolvedValue([]),
  productsOnPromotion: jest.fn().mockResolvedValue(new Set()),
  pendingByStore: jest.fn().mockResolvedValue([]),
  lastReceiptSuppliers: jest.fn().mockResolvedValue(new Map()),
  deadStockRows: jest.fn().mockResolvedValue([]),
  clearancePromotions: jest.fn().mockResolvedValue([]),
  clearanceSales: jest.fn().mockResolvedValue([]),
  expiringBatches: jest.fn().mockResolvedValue([]),
  supplierReceipts: jest.fn().mockResolvedValue([]),
  supplierPaidTotals: jest.fn().mockResolvedValue([]),
  payrollSummary: jest.fn().mockResolvedValue({ activeEmployees: 0, monthlySalary: 0, pendingCommission: 0 }),
  coPurchase: jest.fn().mockResolvedValue({ totalOrders: 0, productOrders: [], pairs: [] }),
  customerGroups: jest.fn().mockResolvedValue([]),
  hrSummary: jest.fn().mockResolvedValue({ byStatus: [], byDepartment: [], byStore: [], attendance: [] }),
});

const scopeOf = (scope: unknown) =>
  new ReportScopeService({ execute: jest.fn().mockResolvedValue(scope) } as unknown as GetUserDataScopeUseCase);

const permissionsFor = (permissions: string[]) =>
  ({ execute: jest.fn().mockResolvedValue(permissions) }) as unknown as GetUserEffectivePermissionsUseCase;
const allPermissions = permissionsFor(['REPORT_REVENUE', 'REPORT_VIEW_BASIC']);

const STORE_SCOPE = { type: 'STORE', storeIds: ['s1'], employeeId: 'e1' };

describe('ReportScopeService', () => {
  it('phạm vi ALL không giới hạn cửa hàng', async () => {
    const f = await scopeOf({ type: 'ALL', storeIds: [], employeeId: null }).filter('u', {});
    expect(f.storeIds).toBeUndefined();
  });

  it('phạm vi STORE chỉ thấy cửa hàng được gán', async () => {
    const f = await scopeOf(STORE_SCOPE).filter('u', {});
    expect(f.storeIds).toEqual(['s1']);
  });

  it('cửa hàng ngoài phạm vi → 403', async () => {
    await expect(scopeOf(STORE_SCOPE).filter('u', { storeId: 's2' })).rejects.toThrow(ForbiddenException);
  });

  it('phạm vi SELF bị ép về đơn của chính nhân viên, bỏ qua employeeId gửi lên', async () => {
    const f = await scopeOf({ type: 'SELF', storeIds: ['s1'], employeeId: 'e1' }).filter('u', { employeeId: 'khac' });
    expect(f.employeeId).toBe('e1');
  });

  it('SELF không có hồ sơ nhân viên thì không thấy dữ liệu nào', async () => {
    const f = await scopeOf({ type: 'SELF', storeIds: [], employeeId: null }).filter('u', {});
    expect(f.storeIds).toEqual([]);
  });
});

describe('use case báo cáo', () => {
  it('doanh thu truyền đúng bộ lọc và nhóm theo tuần', async () => {
    const repo = makeRepo();
    repo.revenueSeries.mockResolvedValue([
      { period: '2026-11-02', orders: 1, revenue: 100, discount: 0, shipping: 0, cost: 50, returns: 0, returnedCost: 0 },
    ]);
    const uc = new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions);
    const result = await uc.execute('u', { from: '2026-11-01', to: '2026-11-07', period: 'week' });
    expect(repo.revenueSeries.mock.calls[0][0].storeIds).toEqual(['s1']);
    expect(repo.revenueSeries.mock.calls[0][1]).toBe('day');
    expect(result.rows[0].period).toBe('2026-11-02');
    expect(result.totals.grossProfit).toBe(50);
  });

  it('doanh thu theo quý kèm giá trị đơn, tỷ lệ hủy và danh mục', async () => {
    const repo = makeRepo();
    repo.revenueSeries.mockResolvedValue([
      { period: '2026-01', orders: 2, revenue: 300, discount: 0, shipping: 0, cost: 100, returns: 0, returnedCost: 0 },
      { period: '2026-02', orders: 1, revenue: 300, discount: 0, shipping: 0, cost: 100, returns: 0, returnedCost: 0 },
    ]);
    repo.orderOutcomes.mockResolvedValue([
      { period: '2026-01', placed: 4, cancelled: 1 },
      { period: '2026-04', placed: 1, cancelled: 1 },
    ]);
    repo.categoryRevenue.mockResolvedValue([
      { categoryId: 'c1', categoryName: 'Son', quantity: 3, revenue: 450 },
      { categoryId: 'c2', categoryName: 'Kem', quantity: 1, revenue: 150 },
    ]);
    const uc = new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions);
    const result = await uc.execute('u', { from: '2026-01-01', to: '2026-06-30', period: 'quarter' });
    expect(repo.revenueSeries.mock.calls[0][1]).toBe('month');
    expect(result.rows.map((r) => r.period)).toEqual(['2026-Q1', '2026-Q2']);
    expect(result.rows[0]).toMatchObject({ orders: 3, averageOrderValue: 200, placedOrders: 4, cancelRate: 25 });
    expect(result.rows[1]).toMatchObject({ orders: 0, cancelledOrders: 1, cancelRate: 100 });
    expect(result.totals).toMatchObject({ placedOrders: 5, cancelledOrders: 2, cancelRate: 40 });
    expect(result.categories[0].percent).toBe(75);
  });

  it('so sánh kỳ liền trước tính phần trăm thay đổi', async () => {
    const repo = makeRepo();
    const row = (revenue: number) => ({
      period: '2026-10-01', orders: 1, revenue, discount: 0, shipping: 0, cost: 0, returns: 0, returnedCost: 0,
    });
    repo.revenueSeries.mockResolvedValueOnce([row(150)]).mockResolvedValueOnce([row(100)]);
    const uc = new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions);
    const result = await uc.execute('u', { from: '2026-10-11', to: '2026-10-20', compare: 'previous' });
    expect('comparison' in result && result.comparison).toMatchObject({
      from: '2026-10-01',
      to: '2026-10-10',
      change: { netRevenue: 50 },
    });
  });

  it('bán chậm tính mốc 30 ngày', async () => {
    const repo = makeRepo();
    const uc = new GetProductReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions);
    const result = await uc.execute('u', {});
    expect(result.slowMoverDays).toBe(30);
    const since = repo.slowMovers.mock.calls[0][1];
    expect(Math.round((Date.now() - since.getTime()) / 86400000)).toBe(30);
  });

  it('dự báo: 12 tháng lịch sử + SMA 3 tháng', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-10T03:00:00Z'));
    try {
      const repo = makeRepo();
      repo.revenueSeries.mockResolvedValue(
        ['2026-08', '2026-09', '2026-10'].map((period, i) => ({
          period,
          orders: 1,
          revenue: (i + 1) * 100,
          discount: 0,
          shipping: 0,
          cost: 0,
          returns: 0,
          returnedCost: 0,
        })),
      );
      const result = await new GetForecastUseCase(repo, scopeOf(STORE_SCOPE)).execute('u', { months: 2 });
      expect(result.history).toHaveLength(12);
      expect(result.history[0].period).toBe('2025-11');
      expect(result.history[11]).toEqual({ period: '2026-10', revenue: 300 });
      expect(result.forecast).toMatchObject([
        { period: '2026-11', revenue: 200 },
        { period: '2026-12', revenue: 233.33 },
      ]);
      expect(result.forecast[0].lower).toBeLessThan(200);
      expect(result.forecast[0].upper).toBeGreaterThan(200);
    } finally {
      jest.useRealTimers();
    }
  });

  it('RFM giới hạn số khách liệt kê nhưng đếm đủ tổng', async () => {
    const repo = makeRepo();
    repo.customerActivity.mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => ({
        customerId: `c${i}`,
        fullName: null,
        lastPurchaseAt: new Date(Date.now() - i * 86400000),
        frequency: i + 1,
        monetary: (i + 1) * 100,
      })),
    );
    const rfm = new RfmService(repo, scopeOf(STORE_SCOPE));
    const result = await new GetRfmReportUseCase(rfm).execute('u', { limit: 2 });
    expect(result.totalCustomers).toBe(5);
    expect(result.customers).toHaveLength(2);
    expect(result.customers[0].monetary).toBe(500);
    expect(result.explanation).toContain('5 khách');
    expect(result.meta.layer).toBe('tri_thuc');
  });
});

describe('ExportReportUseCase', () => {
  const permissionsOf = (permissions: string[]) =>
    ({ execute: jest.fn().mockResolvedValue(permissions) }) as unknown as GetUserEffectivePermissionsUseCase;

  const build = (permissions: string[]) => {
    const repo = makeRepo();
    const renderer: IReportFileRenderer = { render: jest.fn().mockResolvedValue(Buffer.from('FILE')) };
    repo.staffPerformance.mockResolvedValue([
      { employeeId: 'e1', employeeCode: 'NV001', fullName: 'Nguyễn, Văn "A"', orders: 2, revenue: 200, returns: 50, commission: 4 },
    ]);
    const scope = scopeOf(STORE_SCOPE);
    const rfm = new RfmService(repo, scope);
    const uc = new ExportReportUseCase(
      permissionsOf(permissions),
      new GetRevenueReportUseCase(repo, scope, allPermissions),
      new GetProductReportUseCase(repo, scope, allPermissions),
      new GetStaffKpiUseCase(repo, scope),
      new GetRfmReportUseCase(rfm),
      new GetTrendsUseCase(repo, scope, allPermissions),
      new GetForecastUseCase(repo, scope),
      new GetHrReportUseCase(repo, scope, permissionsOf(permissions)),
      renderer,
    );
    return { uc, renderer };
  };

  it('xuất KPI nhân viên ra CSV có BOM và escape đúng', async () => {
    const { uc } = build(['REPORT_EXPORT', 'REPORT_STAFF_PERF']);
    const { body, filename, contentType } = await uc.execute('u', { type: 'staff-kpi', format: 'csv' });
    const csv = body as string;
    expect(filename).toMatch(/^bao-cao-staff-kpi-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(contentType).toContain('text/csv');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('NV001,"Nguyễn, Văn ""A""",2,200,50,150,100,4');
  });

  it('mặc định xuất Excel, đưa bảng cho bộ dựng file', async () => {
    const { uc, renderer } = build(['REPORT_EXPORT', 'REPORT_STAFF_PERF']);
    const { filename, contentType } = await uc.execute('u', { type: 'staff-kpi' });
    expect(filename).toMatch(/\.xlsx$/);
    expect(contentType).toContain('spreadsheetml');
    const [document, format] = (renderer.render as jest.Mock).mock.calls[0];
    expect(format).toBe('xlsx');
    expect(document.tables[0].rows[0][0]).toBe('NV001');
  });

  it.each([
    ['trends', 'REPORT_FORECAST'],
    ['forecast', 'REPORT_FORECAST'],
    ['hr', 'EMPLOYEE_VIEW'],
  ] as const)('xuất %s ra PDF cần quyền %s', async (type, permission) => {
    const allowed = build(['REPORT_EXPORT', permission]);
    const { filename } = await allowed.uc.execute('u', { type, format: 'pdf' });
    expect(filename.endsWith('.pdf')).toBe(true);
    await expect(build(['REPORT_EXPORT']).uc.execute('u', { type })).rejects.toThrow(ForbiddenException);
  });

  it('thiếu quyền xem loại báo cáo thì không xuất được', async () => {
    const { uc } = build(['REPORT_EXPORT']);
    await expect(uc.execute('u', { type: 'revenue' })).rejects.toThrow(ForbiddenException);
  });
});

describe('R2 doanh thu: tách lệch F5, meta và giải thích', () => {
  const rowOf = (orders: number, revenue: number, cost = 0) => ({
    period: '2026-10-01', orders, revenue, discount: 0, shipping: 0, cost, returns: 0, returnedCost: 0,
  });

  it('không so sánh thì meta tầng thông tin, không có breakdown', async () => {
    const repo = makeRepo();
    repo.revenueSeries.mockResolvedValue([rowOf(2, 200, 120)]);
    const result = await new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions).execute('u', {});
    expect(result.meta).toEqual({ layer: 'thong_tin', formulas: ['F1', 'F2', 'F3', 'F4'], assumptions: [] });
    expect(result.totals.grossMargin).toBe(0.4);
    expect('comparison' in result).toBe(false);
  });

  it('so sánh: hai phần cộng đúng bằng tổng chênh và nêu nguyên nhân chính', async () => {
    const repo = makeRepo();
    repo.revenueSeries
      .mockResolvedValueOnce([rowOf(86, 61_900_000)])
      .mockResolvedValueOnce([rowOf(100, 70_000_000)]);
    const result = await new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions).execute('u', {
      from: '2026-10-11',
      to: '2026-10-20',
      compare: 'previous',
    });
    if (!('comparison' in result)) throw new Error('thiếu comparison');
    const { breakdown, explanation } = result.comparison;
    expect(breakdown.byOrders).toBe(-9_800_000);
    expect(breakdown.byOrders + breakdown.byAverageOrderValue).toBeCloseTo(breakdown.totalChange, 0);
    expect(breakdown.ordersChange).toBe(-14);
    expect(explanation).toContain('do số đơn (−14%)');
    expect(result.meta).toMatchObject({ layer: 'tri_thuc', formulas: expect.arrayContaining(['F5']) });
    expect(result.meta.comparedTo).toBe('khoảng liền trước cùng độ dài');
  });
});

describe('R1 tổng quan: hôm qua trọn ngày + hôm nay tới giờ hiện tại', () => {
  const rowOf = (day: string, orders: number, revenue: number) => ({
    period: day, orders, revenue, discount: 0, shipping: 0, cost: 0, returns: 0, returnedCost: 0,
  });
  const dayStart = (n: number) => new Date(Date.UTC(2026, 10, 25 - n, -7)).getTime();

  afterEach(() => jest.useRealTimers());

  const build = (viewerPermissions: string[] = ['REPORT_VIEW_BASIC', 'REPORT_REVENUE']) => {
    const repo = makeRepo();
    const getScope = { execute: jest.fn().mockResolvedValue(STORE_SCOPE) } as unknown as GetUserDataScopeUseCase;
    const breakEven = {
      execute: jest.fn().mockResolvedValue({
        daysInMonth: 30,
        total: { breakEvenRevenue: 900_000, target: 1_500_000 },
        meta: { assumptions: ['G5'] },
      }),
    } as unknown as GetBreakEvenUseCase;
    const permissions = {
      execute: jest.fn().mockResolvedValue(viewerPermissions),
    } as unknown as GetUserEffectivePermissionsUseCase;
    const uc = new GetDashboardUseCase(
      repo,
      new ReportScopeService(getScope),
      getScope,
      breakEven,
      permissions,
      { coverage: jest.fn().mockResolvedValue({ items: [] }) } as never,
      { execute: jest.fn().mockResolvedValue({ summary: { urgentBatches: 0 } }) } as never,
      { execute: jest.fn().mockResolvedValue({ supplierDebt: null }) } as never,
    );
    repo.revenueSeries.mockImplementation(async (f) => {
      const from = f.from.getTime();
      if (from === dayStart(0)) return [rowOf('2026-11-25', 12, 1_500)];
      if (from === dayStart(7)) return [rowOf('2026-11-18', 10, 1_000)];
      if (from === dayStart(14)) return [rowOf('2026-11-11', 20, 3_000)];
      if (from === dayStart(1)) return [rowOf('2026-11-24', 8, 2_000)];
      if (from === dayStart(8)) return [rowOf('2026-11-17', 16, 1_600)];
      if (from === dayStart(15)) return [rowOf('2026-11-10', 4, 2_400)];
      // trọn ngày của 4 cùng thứ Tư trước hôm nay: 18/11, 11/11 (trùng khóa với mốc cùng khung giờ), 4/11, 28/10
      return [];
    });
    repo.orderOutcomes.mockResolvedValue([{ period: '2026-11-25', placed: 15, cancelled: 3 }]);
    repo.newCustomers.mockResolvedValue(4);
    return { repo, uc, breakEven };
  };

  it('topProducts chỉ có giá vốn với người có REPORT_REVENUE', async () => {
    const row = { productId: 'p1', productVariantId: 'v1', sku: 'A', productName: 'A', quantity: 1, revenue: 9, cost: 4 };
    for (const [permissions, visible] of [[['REPORT_VIEW_BASIC'], false], [['REPORT_VIEW_BASIC', 'REPORT_REVENUE'], true]] as const) {
      const { uc, repo } = build([...permissions]);
      repo.productSales.mockResolvedValue([row]);
      const r = await uc.execute('u', new Date('2026-11-25T05:00:00Z'));
      expect('cost' in r.topProducts[0]).toBe(visible);
    }
  });

  it('15:30: chưa phải số liệu cuối, hôm qua trọn ngày, hôm nay tới 15:30, mốc đạt = hòa vốn ngày', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-25T08:30:00Z')); // 15:30 giờ VN, thứ Tư
    const { repo, uc, breakEven } = build();

    const result = await uc.execute('u');

    expect(result.reportingDay).toEqual({
      closingTime: '20:30',
      isFinal: false,
      minutesToClose: 300,
      notice: 'Chưa phải số liệu cuối cùng — còn 5 giờ 0 phút nữa (20:30) mới có thống kê đầy đủ của hôm nay.',
    });
    // hôm qua 24/11 trọn ngày; so cùng thứ (17/11, 10/11) cũng trọn ngày
    expect(result.previousDay).toMatchObject({ date: '2026-11-24', revenue: 2_000, orders: 8, placedOrders: 12, cancelledOrders: 3, newCustomers: 4 });
    expect(result.previousDay.comparison).toMatchObject({
      cutoffTime: '24:00',
      sameWeekdayLastWeek: { date: '2026-11-17', revenue: 1_600, orders: 16 },
      averageOfLast4SameWeekdays: { revenue: 1_000, orders: 5 },
      change: { revenueVsLastWeek: 25, ordersVsLastWeek: -50, revenueVsAverage: 100, ordersVsAverage: 60 },
    });
    const fullDay = repo.revenueSeries.mock.calls.find((c) => c[0].from.getTime() === dayStart(8));
    expect(fullDay![0].to.getTime()).toBe(dayStart(7));

    // hôm nay tới 15:30, mốc so cùng khung giờ như trước
    expect(result.date).toBe('2026-11-25');
    expect(result.today).toMatchObject({ revenue: 1_500, orders: 12, placedOrders: 12, newCustomers: 4, isFinal: false });
    expect(result.comparison.cutoffTime).toBe('15:30');
    expect(result.comparison.sameWeekdayLastWeek).toMatchObject({ date: '2026-11-18', revenue: 1_000 });
    expect(result.comparison.averageOfLast4SameWeekdays).toMatchObject({ revenue: 1_000, orders: 7.5 });
    expect(result.comparison.change).toMatchObject({ revenueVsLastWeek: 50, ordersVsLastWeek: 20 });
    const partial = repo.revenueSeries.mock.calls.find((c) => c[0].from.getTime() === dayStart(7));
    expect(partial![0].to.getTime()).toBe(Date.UTC(2026, 10, 18, 8, 30));

    // hòa vốn ngày = 900.000 / 30 = 30.000; chỉ tiêu ngày = 1.500.000 / 30 = 50.000
    // mức thứ Tư bình thường = TB 4 tuần trước trọn ngày = (1.000 + 3.000) / 4 = 1.000
    expect(result.today.target).toEqual({
      dailyBreakEven: 30_000,
      achievedPercent: 5,
      remainingToBreakEven: 28_500,
      usualDayRevenue: 1_000,
      remainingToUsual: 0,
      usualDayLabel: 'thứ Tư',
      dailyTarget: 50_000,
      remainingToTarget: 48_500,
      explanation: 'Đã vượt mức thứ Tư bình thường 500đ; còn 28.500đ nữa là hòa vốn ngày.',
    });
    expect(breakEven.execute).toHaveBeenCalledWith('u', { month: '2026-11' }, expect.any(Date));
    expect(repo.newCustomers.mock.calls[0][2]).toEqual(['s1']);
    expect(result.meta).toMatchObject({ layer: 'thong_tin', assumptions: ['G12', 'G5'] });
  });

  it('21:30: số liệu hôm nay là cuối cùng, không còn thông báo', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-25T14:30:00Z')); // 21:30 giờ VN
    const { repo, uc } = build();

    const result = await uc.execute('u');

    expect(result.reportingDay).toEqual({ closingTime: '20:30', isFinal: true, minutesToClose: 0, notice: null });
    expect(result.today.isFinal).toBe(true);
    expect(result.comparison.cutoffTime).toBe('21:30');
    const partial = repo.revenueSeries.mock.calls.find((c) => c[0].from.getTime() === dayStart(7));
    expect(partial![0].to.getTime()).toBe(Date.UTC(2026, 10, 18, 14, 30));
    expect(result.previousDay.date).toBe('2026-11-24');
  });

  it('không có chỉ tiêu tháng thì không trả dailyTarget; không có hòa vốn thì mốc là null', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-25T08:30:00Z'));
    const { uc, breakEven } = build();
    (breakEven.execute as jest.Mock).mockResolvedValue({
      daysInMonth: 30,
      total: { breakEvenRevenue: null, target: null },
      meta: { assumptions: [] },
    });
    const { today } = await uc.execute('u');
    expect(today.target).toMatchObject({ dailyBreakEven: null, achievedPercent: null, remainingToBreakEven: null });
    expect(today.target).not.toHaveProperty('dailyTarget');
  });

  it('người không có REPORT_REVENUE (quản lý cửa hàng): bỏ hẳn 3 trường hòa vốn, vẫn có mức thường và chỉ tiêu', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-25T08:30:00Z'));
    const { uc } = build(['REPORT_VIEW_BASIC']);
    const { today } = await uc.execute('u');
    expect(today.target).not.toHaveProperty('dailyBreakEven');
    expect(today.target).not.toHaveProperty('achievedPercent');
    expect(today.target).not.toHaveProperty('remainingToBreakEven');
    expect(today.target).toMatchObject({ usualDayRevenue: 1_000, dailyTarget: 50_000, remainingToTarget: 48_500 });
    expect(today.target.explanation).toBe('Đã vượt mức thứ Tư bình thường 500đ.');
  });

  it('chưa tới mức thường: nói còn bao nhiêu nữa thì bằng mức thứ Tư bình thường', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-25T08:30:00Z'));
    const { uc, repo } = build();
    const original = repo.revenueSeries.getMockImplementation()!;
    repo.revenueSeries.mockImplementation(async (f) =>
      f.from.getTime() === dayStart(0) ? [rowOf('2026-11-25', 12, 400)] : original(f, 'day'),
    );
    const { today } = await uc.execute('u');
    expect(today.target).toMatchObject({ remainingToUsual: 600 });
    expect(today.target.explanation).toBe('Còn 600đ nữa thì bằng mức thứ Tư bình thường; còn 29.600đ nữa là hòa vốn ngày.');
  });

  it('tên thứ tiếng Việt và câu giải thích dùng đơn vị triệu', () => {
    expect(explainDailyTarget(1_200_000, 2_300_000, 'thứ Sáu', null)).toBe('Còn 1,1 tr nữa thì bằng mức thứ Sáu bình thường.');
    expect(explainDailyTarget(3_400_000, 2_300_000, 'thứ Sáu', 0)).toBe('Đã vượt mức thứ Sáu bình thường 1,1 tr; đã đạt hòa vốn ngày.');
    expect(explainDailyTarget(0, 0, 'Chủ nhật', 500)).toBe('Chưa có số liệu Chủ nhật các tuần trước để so; còn 500đ nữa là hòa vốn ngày.');
  });

  it('thời gian còn lại tới 20:30 ghi theo giờ và phút', () => {
    expect(formatTimeToClose(300)).toBe('5 giờ 0 phút');
    expect(formatTimeToClose(90)).toBe('1 giờ 30 phút');
    expect(formatTimeToClose(45)).toBe('45 phút');
    expect(formatTimeToClose(0)).toBe('0 phút');
  });

  it('20:00: còn dưới 1 giờ thì chỉ ghi phút', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-25T13:00:00Z')); // 20:00 giờ VN
    const { uc } = build();
    const { reportingDay } = await uc.execute('u');
    expect(reportingDay.notice).toContain('còn 30 phút nữa (20:30)');
  });
});

describe('R4 xu hướng: so sánh danh mục và khung giờ', () => {
  const cat = (id: string, name: string, revenue: number) => ({ categoryId: id, categoryName: name, quantity: 1, revenue });
  const cell = (hour: number, revenue: number) => ({ weekday: 0, hour, orders: 1, revenue });

  it('không so sánh thì không có comparison, meta tầng thông tin', async () => {
    const result = await new GetTrendsUseCase(makeRepo(), scopeOf(STORE_SCOPE), allPermissions).execute('u', {});
    expect('comparison' in result).toBe(false);
    expect(result.meta.layer).toBe('thong_tin');
  });

  it('chỉ ra danh mục và khung giờ gây lệch', async () => {
    const repo = makeRepo();
    repo.categoryRevenue
      .mockResolvedValueOnce([cat('c1', 'Chăm sóc da', 75), cat('c2', 'Trang điểm', 100)])
      .mockResolvedValueOnce([cat('c1', 'Chăm sóc da', 100), cat('c2', 'Trang điểm', 100)]);
    repo.salesHeatmap
      .mockResolvedValueOnce([cell(18, 30), cell(19, 20), cell(10, 125)])
      .mockResolvedValueOnce([cell(18, 50), cell(19, 50), cell(10, 100)]);
    const result = await new GetTrendsUseCase(repo, scopeOf(STORE_SCOPE), allPermissions).execute('u', {
      from: '2026-11-11',
      to: '2026-11-20',
      compare: 'previous',
    });
    if (!('comparison' in result) || !result.comparison) throw new Error('thiếu comparison');
    const { comparison } = result;
    expect(comparison.from).toBe('2026-11-01');
    expect(comparison.categories[0]).toMatchObject({ categoryName: 'Chăm sóc da', change: -25, changePercent: -25 });
    expect(comparison.hourBands.find((b) => b.band === '18–20h')).toMatchObject({ revenue: 50, previousRevenue: 100, changePercent: -50 });
    expect(comparison.explanation).toContain('giảm 12,5%');
    expect(comparison.explanation).toContain('danh mục Chăm sóc da (−25%, chiếm 100% mức giảm)');
    expect(comparison.explanation).toContain('khung 18–20h');
    expect(result.meta).toMatchObject({ layer: 'tri_thuc' });
    // kỳ trước được tải bằng đúng khoảng so sánh
    expect(repo.categoryRevenue.mock.calls[1][0].from).toEqual(new Date('2026-10-31T17:00:00Z'));
  });
});

describe('ẩn giá vốn và lãi với người không có REPORT_REVENUE', () => {
  const series = [
    { period: '2026-11-02', orders: 2, revenue: 300, discount: 0, shipping: 0, cost: 120, returns: 0, returnedCost: 0 },
  ];
  const noProfit = permissionsFor(['REPORT_VIEW_BASIC']);
  const hasProfitKey = (value: unknown): boolean =>
    JSON.stringify(value).match(/"(cost|grossProfit|grossMargin)"/) !== null;

  it('doanh thu: người có REPORT_REVENUE thấy giá vốn, lãi gộp, biên', async () => {
    const repo = makeRepo();
    repo.revenueSeries.mockResolvedValue(series);
    const r = await new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), allPermissions).execute('u', {
      from: '2026-11-01',
      to: '2026-11-07',
      compare: 'previous',
    });
    expect(r.totals).toMatchObject({ cost: 120, grossProfit: 180 });
    expect(r.meta.formulas).toContain('F3');
  });

  it('doanh thu: người chỉ có REPORT_VIEW_BASIC thấy doanh số, số đơn, giá trị TB nhưng không có trường giá vốn, lãi, biên (cả kỳ so sánh)', async () => {
    const repo = makeRepo();
    repo.revenueSeries.mockResolvedValue(series);
    const r = await new GetRevenueReportUseCase(repo, scopeOf(STORE_SCOPE), noProfit).execute('u', {
      from: '2026-11-01',
      to: '2026-11-07',
      compare: 'previous',
    });
    expect(r.totals).toMatchObject({ orders: 2, netRevenue: 300, averageOrderValue: 150 });
    expect(hasProfitKey(r)).toBe(false);
    expect(r.meta.formulas).not.toContain('F3');
    expect(repo.revenueSeries.mock.calls[0][0].storeIds).toEqual(['s1']);
  });

  it('xu hướng: ẩn lãi gộp từng kỳ, giữ doanh thu', async () => {
    const repo = makeRepo();
    repo.revenueSeries.mockResolvedValue(series);
    const full = await new GetTrendsUseCase(repo, scopeOf(STORE_SCOPE), allPermissions).execute('u', {});
    expect(full.revenueSeries[0]).toMatchObject({ revenue: 300, grossProfit: 180 });
    const hidden = await new GetTrendsUseCase(repo, scopeOf(STORE_SCOPE), noProfit).execute('u', {});
    expect(hidden.revenueSeries[0]).toMatchObject({ revenue: 300, orders: 2 });
    expect(hasProfitKey(hidden)).toBe(false);
    expect(hidden.meta.formulas).not.toContain('F3');
  });
});

describe('ẩn giá vốn ở sản phẩm, combo và tổng quan', () => {
  const sale = { productId: 'p1', productVariantId: 'v1', sku: 'A', productName: 'A', quantity: 2, revenue: 300, cost: 120 };
  const bundle = { bundleId: 'b1', code: 'CB1', name: 'Combo', bundlesSold: 1, revenue: 300, cost: 120 };
  const noProfit = permissionsFor(['REPORT_VIEW_BASIC']);
  const leaks = (value: unknown) => /"(cost|grossProfit|grossMargin)"/.test(JSON.stringify(value));

  it.each([
    [noProfit, false],
    [allPermissions, true],
  ])('sản phẩm và combo', async (permissions, visible) => {
    const repo = makeRepo();
    repo.productSales.mockResolvedValue([sale]);
    repo.bundleSales.mockResolvedValue([bundle]);
    const products = await new GetProductReportUseCase(repo, scopeOf(STORE_SCOPE), permissions).execute('u', {});
    const bundles = await new GetBundleReportUseCase(repo, scopeOf(STORE_SCOPE), permissions).execute('u', {});
    expect(leaks(products)).toBe(visible);
    expect(leaks({ bundles: bundles.bundles, totals: bundles.totals })).toBe(visible);
    expect('cost' in bundles.meta).toBe(visible);
    expect(products.bestSellers[0]).toMatchObject({ productId: 'p1', revenue: 300 });
  });

  it('file xuất sản phẩm không có cột giá vốn, lãi', async () => {
    const repo = makeRepo();
    repo.productSales.mockResolvedValue([sale]);
    const scope = scopeOf(STORE_SCOPE);
    const uc = new ExportReportUseCase(
      permissionsFor(['REPORT_EXPORT', 'REPORT_VIEW_BASIC']),
      null as never,
      new GetProductReportUseCase(repo, scope, noProfit),
      null as never, null as never, null as never, null as never, null as never,
      { render: jest.fn() },
    );
    const { body } = await uc.execute('u', { type: 'products', format: 'csv' });
    expect(body as string).not.toContain('Giá vốn');
    expect(body as string).toContain('A,A,2,300');
  });
});
