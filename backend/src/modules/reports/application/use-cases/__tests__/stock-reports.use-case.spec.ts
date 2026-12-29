import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { IReportRepository, StockRow } from '../../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../../services/report-scope.service';
import { StockAnalysisService } from '../../services/stock-analysis.service';
import { GetAbcReportUseCase } from '../get-abc-report.use-case';
import { GetCashOutflowUseCase } from '../get-cash-outflow.use-case';
import { GetClearanceUseCase, parseClearanceIds } from '../get-clearance.use-case';
import { GetCoPurchaseUseCase } from '../get-co-purchase.use-case';
import { GetDeadStockUseCase } from '../get-dead-stock.use-case';
import { GetInventoryCapitalUseCase } from '../get-inventory-capital.use-case';
import { GetReorderPointsUseCase } from '../get-reorder-points.use-case';
import { GetRepurchaseUseCase } from '../get-repurchase.use-case';
import { GetSeasonalForecastUseCase } from '../get-seasonal-forecast.use-case';
import { GetStockCoverageUseCase } from '../get-stock-coverage.use-case';

const NOW = new Date('2026-11-20T05:00:00Z'); // 20/11/2026 giờ VN
const ALL = { type: 'ALL', storeIds: [], employeeId: null };
const STORE = { type: 'STORE', storeIds: ['s1'], employeeId: 'e1' };

const stockRow = (over: Partial<StockRow> = {}): StockRow => ({
  storeId: 's1',
  storeCode: 'CH01',
  storeName: 'Cửa hàng 1',
  storeType: 'STORE',
  productId: 'p1',
  productVariantId: 'v1',
  sku: 'SON-X-01',
  productName: 'Son X',
  categoryId: 'c1',
  categoryName: 'Trang điểm',
  costPrice: 240_000,
  onHand: 6,
  soldQty: 84,
  soldRevenue: 29_820_000,
  supplierId: 'sup1',
  ...over,
});

const build = (scope: unknown, repoOver: Partial<IReportRepository> = {}, permissions: string[] = []) => {
  const repo = {
    stockRows: jest.fn().mockResolvedValue([stockRow()]),
    chainSalesByVariant: jest.fn().mockResolvedValue(new Map()),
    transferLeadTimeDays: jest.fn().mockResolvedValue(null),
    supplierLeadTimes: jest.fn().mockResolvedValue([]),
    incomingQuantities: jest.fn().mockResolvedValue([]),
    requestedQuantities: jest.fn().mockResolvedValue([]),
    warehouseOnHand: jest.fn().mockResolvedValue(new Map()),
    lastReceiptSuppliers: jest.fn().mockResolvedValue(new Map()),
    deadStockRows: jest.fn().mockResolvedValue([]),
    expiringBatches: jest.fn().mockResolvedValue([]),
    supplierReceipts: jest.fn().mockResolvedValue([]),
    supplierPaidTotals: jest.fn().mockResolvedValue([]),
    payrollSummary: jest.fn().mockResolvedValue({ activeEmployees: 0, monthlySalary: 0, pendingCommission: 0 }),
    coPurchase: jest.fn().mockResolvedValue({ totalOrders: 0, productOrders: [], pairs: [] }),
    customerGroups: jest.fn().mockResolvedValue([]),
    reportConfig: jest.fn().mockResolvedValue(null),
    revenueSeries: jest.fn().mockResolvedValue([]),
    categoryRevenue: jest.fn().mockResolvedValue([]),
    listStores: jest.fn().mockResolvedValue([]),
    ...repoOver,
  } as unknown as jest.Mocked<IReportRepository>;
  const scopeService = new ReportScopeService({ execute: jest.fn().mockResolvedValue(scope) } as unknown as GetUserDataScopeUseCase);
  const analysis = new StockAnalysisService(repo, scopeService);
  const getPermissions = { execute: jest.fn().mockResolvedValue(permissions) } as unknown as GetUserEffectivePermissionsUseCase;
  return { repo, scopeService, analysis, getPermissions };
};

const WH = { storeType: 'WAREHOUSE', storeCode: 'WH-HN', storeName: 'Kho tổng' };

describe('R5 GetStockCoverageUseCase', () => {
  it('kho tổng: xuất 84/28 ngày = 3/ngày, tồn 6 đủ 2 ngày, chờ NCC 7 (G2), thiếu 15, basis transfers_out', async () => {
    const { repo, analysis } = build(ALL, { stockRows: jest.fn().mockResolvedValue([stockRow(WH)]) });
    const r = await new GetStockCoverageUseCase(analysis).execute('u', {}, NOW);
    expect(r.asOf).toBe('2026-11-19');
    expect(r.items[0]).toMatchObject({
      sku: 'SON-X-01', soldInWindow: 84, dailyRate: 3, onHand: 6, daysOfCover: 2,
      leadTimeDays: 7, leadTimeSource: 'G2', shortageQty: 15, status: 'SAP_THIEU', basis: 'transfers_out',
    });
    expect(r.summary.sapThieu).toBe(1);
    expect(r.explanation).toContain('thiếu khoảng 15');
    expect(r.meta).toMatchObject({ layer: 'tri_thuc', formulas: ['F7', 'F8', 'F9', 'F10'], assumptions: ['G2', 'G16'] });
    const [, from, to] = repo.stockRows.mock.calls[0];
    expect(from).toEqual(new Date('2026-10-22T17:00:00Z'));
    expect(to).toEqual(new Date('2026-11-19T17:00:00Z'));
  });

  it('cửa hàng: tính theo chuyến tuần (bán 3/ngày, giữ 84, ngưỡng 24); hàng đang về và phiếu đang mở được trừ', async () => {
    const a = build(ALL);
    const r = await new GetStockCoverageUseCase(a.analysis).execute('u', {}, NOW);
    expect(r.items[0]).toMatchObject({ basis: 'sales', leadTimeDays: 2, shortageQty: 78, status: 'SAP_THIEU' });
    expect(r.items[0].advice).toBe('Theo tốc độ bán hiện tại, cần xin ít nhất 78 cái để không hết hàng trước chuyến sau.');
    const open = [{ storeId: 's1', productVariantId: 'v1', quantity: 10 }];
    const b = build(ALL, { incomingQuantities: jest.fn().mockResolvedValue(open), requestedQuantities: jest.fn().mockResolvedValue(open) });
    const r2 = await new GetStockCoverageUseCase(b.analysis).execute('u', {}, NOW);
    expect(r2.items[0]).toMatchObject({ status: 'ON_DINH', shortageQty: 0, advice: 'Dự kiến đủ bán đến 28/11.' });
  });

  it('kho tổng: tốc độ xuất = phiếu chuyển 56 + đơn online 28; chưa có phiếu chuyển thì không cộng trùng đơn online vào số toàn chuỗi', async () => {
    const a = build(ALL, { stockRows: jest.fn().mockResolvedValue([stockRow({ ...WH, soldQty: 56, onlineQty: 28 })]) });
    const r = await new GetStockCoverageUseCase(a.analysis).execute('u', {}, NOW);
    expect(r.items[0]).toMatchObject({ soldInWindow: 84, dailyRate: 3, basis: 'transfers_out', advice: null });
    const b = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([stockRow({ ...WH, soldQty: 0, onlineQty: 28 })]),
      chainSalesByVariant: jest.fn().mockResolvedValue(new Map([['v1', 84]])),
    });
    const r2 = await new GetStockCoverageUseCase(b.analysis).execute('u', {}, NOW);
    expect(r2.items[0]).toMatchObject({ soldInWindow: 84, dailyRate: 3 });
  });

  it('kho tổng chưa có phiếu chuyển: lấy tổng bán toàn chuỗi 84 làm tốc độ xuất, ghi G13, basis sales', async () => {
    const t = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([stockRow({ ...WH, soldQty: 0 })]),
      chainSalesByVariant: jest.fn().mockResolvedValue(new Map([['v1', 84]])),
    });
    const r = await new GetStockCoverageUseCase(t.analysis).execute('u', {}, NOW);
    expect(r.items[0]).toMatchObject({ dailyRate: 3, shortageQty: 15, basis: 'sales' });
    expect(r.meta.assumptions).toEqual(['G2', 'G13', 'G16']);
  });

  it('có lịch sử NCC chờ 4 ngày → thiếu (4 − 2) × 3 = 6, không còn giả định G2', async () => {
    const { analysis } = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([stockRow(WH)]),
      supplierLeadTimes: jest.fn().mockResolvedValue([{ supplierId: 'sup1', supplierName: 'NCC', avgDays: 4, samples: 5 }]),
    });
    const r = await new GetStockCoverageUseCase(analysis).execute('u', {}, NOW);
    expect(r.items[0]).toMatchObject({ leadTimeDays: 4, leadTimeSource: 'lich_su', shortageQty: 6 });
    expect(r.meta.assumptions).toEqual(['G16']);
  });

  it('lọc theo trạng thái và xếp hết hàng lên đầu', async () => {
    const { analysis } = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([
        stockRow({ ...WH, sku: 'B', onHand: 400 }),
        stockRow({ ...WH, sku: 'A', onHand: 0 }),
        stockRow({ ...WH, sku: 'C', onHand: 60 }),
      ]),
    });
    const all = await new GetStockCoverageUseCase(analysis).execute('u', {}, NOW);
    expect(all.items.map((i) => i.sku)).toEqual(['A', 'B', 'C']);
    const only = await new GetStockCoverageUseCase(analysis).execute('u', { status: 'THUA' }, NOW);
    expect(only.items.map((i) => i.sku)).toEqual(['B']);
  });

  it('mã bán dưới 3 đơn vị/28 ngày hết hàng → BAN_CHAM, không tính hết hàng / sắp thiếu, có đếm riêng và nêu trong câu giải thích', async () => {
    const { analysis } = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([
        stockRow({ ...WH, sku: 'NHANH', onHand: 0, soldQty: 84 }),
        stockRow({ ...WH, sku: 'CHAM1', onHand: 0, soldQty: 1 }),
        stockRow({ ...WH, sku: 'CHAM2', onHand: 0, soldQty: 2 }),
        stockRow({ ...WH, sku: 'DU3', onHand: 0, soldQty: 3 }),
      ]),
    });
    const r = await new GetStockCoverageUseCase(analysis).execute('u', {}, NOW);
    const status = Object.fromEntries(r.items.map((i) => [i.sku, i.status]));
    expect(status).toEqual({ NHANH: 'HET_HANG', DU3: 'HET_HANG', CHAM1: 'BAN_CHAM', CHAM2: 'BAN_CHAM' });
    expect(r.summary).toMatchObject({ hetHang: 2, sapThieu: 0, banCham: 2 });
    expect(r.explanation).toContain('2 mã bán chậm (dưới 3 đơn vị/28 ngày) được tách riêng');
    expect(r.meta.assumptions).toContain('G16');
    expect(r.items.at(-1)?.status).toBe('BAN_CHAM');
  });

  it('cửa sổ 56 ngày: ngưỡng quy theo 3/28 → bán 5 là bán chậm, bán 6 thì không', async () => {
    const { analysis } = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([stockRow({ ...WH, sku: 'A', onHand: 0, soldQty: 5 }), stockRow({ ...WH, sku: 'B', onHand: 0, soldQty: 6 })]),
    });
    const r = await new GetStockCoverageUseCase(analysis).execute('u', { windowDays: 56 }, NOW);
    expect(Object.fromEntries(r.items.map((i) => [i.sku, i.status]))).toEqual({ A: 'BAN_CHAM', B: 'HET_HANG' });
  });

  it('người phạm vi STORE chỉ truy vấn cửa hàng được gán', async () => {
    const { repo, analysis } = build(STORE);
    await new GetStockCoverageUseCase(analysis).execute('u', {}, NOW);
    expect(repo.stockRows.mock.calls[0][0]).toEqual(['s1']);
  });
});

describe('R6 GetReorderPointsUseCase', () => {
  it('điểm đặt lại 3 × 7 + 3 × 3 = 30, tồn 6 thấp hơn 24; không có trường số lượng nhập', async () => {
    const { repo, analysis } = build(ALL, { stockRows: jest.fn().mockResolvedValue([stockRow(WH)]) });
    const r = await new GetReorderPointsUseCase(analysis, repo).execute('u', {}, NOW);
    expect(r.reachedCount).toBe(1);
    expect(r.items[0]).toMatchObject({ reorderPoint: 30, belowReorderPoint: true, belowReorderBy: 24, shortageQty: 15 });
    expect(Object.keys(r.items[0])).not.toContain('suggestedQty');
    expect(r.explanation).toContain('điểm đặt lại 30');
    expect(r.meta.formulas).toContain('F11');
  });

  it('mã bán chậm tồn thấp không tính là chạm điểm đặt lại, đếm riêng và xếp cuối', async () => {
    const { repo, analysis } = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([
        stockRow({ sku: 'NHANH', onHand: 0, soldQty: 84 }),
        stockRow({ sku: 'CHAM', onHand: 0, soldQty: 1 }),
      ]),
    });
    const r = await new GetReorderPointsUseCase(analysis, repo).execute('u', {}, NOW);
    expect(r.reachedCount).toBe(1);
    expect(r.slowMoverCount).toBe(1);
    expect(r.items.map((i) => [i.sku, i.slowMover, i.belowReorderPoint])).toEqual([
      ['NHANH', false, true],
      ['CHAM', true, false],
    ]);
    expect(r.explanation).toContain('1 mã bán chậm (dưới 3 đơn vị/28 ngày)');
    expect(r.meta.assumptions).toContain('G16');
    const only = await new GetReorderPointsUseCase(analysis, repo).execute('u', { onlyReached: true }, NOW);
    expect(only.items.map((i) => i.sku)).toEqual(['NHANH']);
  });
});

describe('R7 GetAbcReportUseCase', () => {
  it('doanh thu 500/300/100/60/40 trong một cửa hàng → A 2 mã 80%, B 2 mã 15%, C 1 mã 5%; mã không bán đếm riêng', async () => {
    const rows = [500, 300, 100, 60, 40, 0].map((rev, i) => stockRow({ productVariantId: `v${i}`, sku: `SKU${i}`, soldQty: rev ? 1 : 0, soldRevenue: rev, onHand: 1 }));
    const { analysis, getPermissions } = build(ALL, { stockRows: jest.fn().mockResolvedValue([...rows, stockRow({ ...WH, sku: 'KHO', soldRevenue: 0 })]) }, ['REPORT_VIEW_BASIC']);
    const r = await new GetAbcReportUseCase(analysis, getPermissions).execute('u', {}, NOW);
    expect(r.stores).toHaveLength(1);
    const store = r.stores[0];
    expect(store.totalRevenue).toBe(1000);
    expect(store.noSaleItems).toBe(1);
    expect(store.classes.A).toEqual({ items: 2, revenue: 800, sharePercent: 80 });
    expect(store.classes.B).toEqual({ items: 2, revenue: 160, sharePercent: 16 });
    expect(store.classes.C).toEqual({ items: 1, revenue: 40, sharePercent: 4 });
    expect(r.explanation).toContain('CH01: 2 mã nhóm A tạo 80% doanh thu 28 ngày');
  });
});

describe('R8 GetInventoryCapitalUseCase', () => {
  it('vốn trong tồn 6 × 240.000, kỳ bán thu 100 tr giá vốn 60 tr → lãi gộp 40 tr', async () => {
    const { repo, scopeService } = build(ALL, {
      listStores: jest.fn().mockResolvedValue([{ id: 's1', code: 'CH01', name: 'Cửa hàng 1', type: 'STORE', isActive: true }]),
      revenueSeries: jest.fn().mockResolvedValue([
        { period: '2026-11', orders: 10, revenue: 100_000_000, discount: 0, shipping: 0, cost: 60_000_000, returns: 0, returnedCost: 0 },
      ]),
    });
    const r = await new GetInventoryCapitalUseCase(repo, scopeService).execute('u', { from: '2026-11-01', to: '2026-11-20' }, NOW);
    expect(r.stores[0]).toMatchObject({
      capitalInStock: 1_440_000, netRevenue: 100_000_000, recoveredCost: 60_000_000, grossProfit: 40_000_000,
    });
    expect(r.days).toBe(20);
    expect(r.stores[0].capitalDays).toBe(0.5);
    expect(r.meta.formulas).toEqual(['F1', 'F2', 'F3', 'F12']);
  });
});

describe('R9 GetDeadStockUseCase', () => {
  const dead = {
    storeId: 's1', storeCode: 'CH01', storeName: 'Cửa hàng 1', productVariantId: 'v9', sku: 'KEM-9', productName: 'Kem 9',
    onHand: 10, costPrice: 200_000, lastSoldAt: new Date('2026-08-20T05:00:00Z'),
  };
  const batch = {
    batchId: 'b1', batchNumber: 'L01', storeId: 's1', storeCode: 'CH01', storeName: 'Cửa hàng 1', productVariantId: 'v1',
    sku: 'SON-X-01', productName: 'Son X', quantity: 30, expiryDay: '2026-12-10', costPrice: 240_000,
  };
  const make = (permissions: string[]) => {
    const t = build(ALL, {
      deadStockRows: jest.fn().mockResolvedValue([dead]),
      expiringBatches: jest.fn().mockResolvedValue([batch]),
    }, permissions);
    return new GetDeadStockUseCase(t.repo, t.scopeService, t.analysis, t.getPermissions);
  };

  it('không có REPORT_REVENUE: thấy mức gấp nhưng không có vốn kẹt', async () => {
    const r = await make([]).execute('u', {}, NOW);
    expect(r.deadStock[0]).toMatchObject({ sku: 'KEM-9', daysSinceSale: 92, urgency: 'GAP' });
    expect(r.deadStock[0]).not.toHaveProperty('tiedCapital');
    expect(r.batches[0]).not.toHaveProperty('tiedCapital');
    expect(r.summary).not.toHaveProperty('tiedCapitalDeadStock');
    expect(r.explanation).not.toContain('kẹt');
    expect(r.meta.formulas).toEqual(['F7']);
  });

  it('có REPORT_REVENUE: vốn kẹt 10 × 200.000 = 2 tr; lô còn 20 ngày, bán 3/ngày cần 10 ngày vẫn GAP vì dưới 30 ngày', async () => {
    const r = await make(['REPORT_REVENUE']).execute('u', {}, NOW);
    expect((r.deadStock[0] as { tiedCapital?: number }).tiedCapital).toBe(2_000_000);
    expect(r.batches[0]).toMatchObject({ daysToExpiry: 20, dailyRate: 3, daysToSellOut: 10, urgency: 'GAP', status: 'CAN_DATE', tiedCapital: 7_200_000 });
    expect(r.summary.tiedCapitalDeadStock).toBe(2_000_000);
    expect(r.explanation).toContain('kẹt 2 tr');
  });
});

describe('R10 GetCashOutflowUseCase', () => {
  const repoOver = () => ({
    payrollSummary: jest.fn().mockResolvedValue({ activeEmployees: 3, monthlySalary: 30_000_000, pendingCommission: 2_000_000 }),
    supplierReceipts: jest.fn().mockResolvedValue([
      { supplierId: 's1', supplierName: 'NCC 1', receivedDay: '2026-09-15', amount: 100_000_000 },
      { supplierId: 's1', supplierName: 'NCC 1', receivedDay: '2026-11-10', amount: 50_000_000 },
    ]),
    supplierPaidTotals: jest.fn().mockResolvedValue([{ supplierId: 's1', amount: 60_000_000 }]),
  });

  it('toàn chuỗi: nợ 90 tr (quá hạn 40 tr từ phiếu 15/9, 50 tr đến hạn 10/12) + lương 30 tr + hoa hồng 2 tr = 122 tr', async () => {
    const { repo, scopeService } = build(ALL, repoOver());
    const r = await new GetCashOutflowUseCase(repo, scopeService).execute('u', {}, NOW);
    expect(r.supplierDebt).toMatchObject({ balance: 90_000_000, overdue: 40_000_000, dueInHorizon: 50_000_000, dueLater: 0 });
    expect(r.totalOutflow).toBe(122_000_000);
    expect(r.meta.assumptions).toEqual(['G1', 'G3', expect.stringContaining('30/30')]);
  });

  it('phạm vi theo cửa hàng: không thấy công nợ NCC của cả chuỗi', async () => {
    const { repo, scopeService } = build(STORE, repoOver());
    const r = await new GetCashOutflowUseCase(repo, scopeService).execute('u', {}, NOW);
    expect(r.supplierDebt).toBeNull();
    expect(r.totalOutflow).toBe(32_000_000);
    expect(repo.supplierReceipts).not.toHaveBeenCalled();
  });
});

describe('R13 GetCoPurchaseUseCase', () => {
  const data = (total: number) => ({
    totalOrders: total,
    productOrders: [{ productId: 'a', orders: 100 }, { productId: 'b', orders: 50 }],
    pairs: [{ aId: 'a', aName: 'Kem chống nắng', bId: 'b', bName: 'Tẩy trang', orders: 30 }],
  });
  const run = async (total: number, asOf: string) => {
    const { repo, scopeService } = build(ALL, { coPurchase: jest.fn().mockResolvedValue(data(total)) });
    return new GetCoPurchaseUseCase(repo, scopeService).execute('u', { asOf }, NOW);
  };

  it('đủ dữ liệu + kỳ tổng kết: đề xuất giảm % món B, loại PERCENTAGE, không combo', async () => {
    const r = await run(1000, '2026-11-27');
    expect(r.pairs[0]).toMatchObject({ lift: 6, support: 0.03 });
    expect(r.proposalStatus).toBe('CO_DE_XUAT');
    expect(r.proposals[0].createWith).toMatchObject({ promotionType: 'PERCENTAGE', scope: 'product', productId: 'b' });
    expect(r.meta.layer).toBe('de_xuat');
  });

  it('ngoài kỳ tổng kết: có cặp nhưng không đề xuất', async () => {
    const r = await run(1000, '2026-11-15');
    expect(r.pairs).toHaveLength(1);
    expect(r.proposalStatus).toBe('NGOAI_KY_TONG_KET');
    expect(r.proposals).toEqual([]);
    expect(r.meta.layer).toBe('tri_thuc');
  });

  it('dưới 200 đơn: chưa đủ dữ liệu để đề xuất', async () => {
    const r = await run(100, '2026-11-27');
    expect(r.proposalStatus).toBe('CHUA_DU_DU_LIEU');
    expect(r.proposals).toEqual([]);
  });
});

describe('R14 GetSeasonalForecastUseCase', () => {
  const monthRows = (dec: number) =>
    Array.from({ length: 12 }, (_, i) => ({
      period: `2025-${String(i + 1).padStart(2, '0')}`,
      orders: 10,
      revenue: i === 11 ? dec : 300_000_000,
      discount: 0, shipping: 0, cost: 0, returns: 0, returnedCost: 0,
    }));
  const run = async (rows: ReturnType<typeof monthRows>, asOf: string) => {
    const { repo, scopeService } = build(ALL, {
      revenueSeries: jest.fn().mockResolvedValue(rows),
      categoryRevenue: jest.fn().mockResolvedValue([
        { categoryId: 'c1', categoryName: 'Chăm sóc da', quantity: 100, revenue: 200_000_000 },
        { categoryId: 'c2', categoryName: 'Trang điểm', quantity: 80, revenue: 150_000_000 },
      ]),
    });
    return new GetSeasonalForecastUseCase(repo, scopeService).execute('u', { month: '2026-12', asOf }, NOW);
  };

  it('12/2025 doanh thu 520 tr gấp 1,6 lần TB → dự báo 572 tr; 28 ngày trước tháng → đề xuất khuyến mãi theo danh mục', async () => {
    const r = await run(monthRows(520_000_000), '2026-11-03');
    expect(r).toMatchObject({ lastYearMonth: '2025-12', lastYearRevenue: 520_000_000, forecastRevenue: 572_000_000, seasonalIndex: 1.63, isPeakMonth: true });
    expect(r.growthSource).toBe('mac_dinh');
    expect(r.proposalStatus).toBe('CO_DE_XUAT');
    expect(r.proposals[0].createWith).toMatchObject({ promotionType: 'PERCENTAGE', scope: 'category', categoryId: 'c1' });
    expect(r.meta.assumptions).toEqual(['G6']);
  });

  it('quá kỳ 4–6 tuần trước mùa thì không đề xuất và ghi chú nói đã quá', async () => {
    const r = await run(monthRows(520_000_000), '2026-11-20');
    expect(r.proposalStatus).toBe('NGOAI_KY_TRUOC_MUA');
    expect(r.proposals).toEqual([]);
    expect(r.proposalNote).toContain('Đã quá');
  });

  it('còn hơn 6 tuần trước mùa thì ghi chú nói chưa tới kỳ', async () => {
    const r = await run(monthRows(520_000_000), '2026-10-01');
    expect(r.proposalStatus).toBe('NGOAI_KY_TRUOC_MUA');
    expect(r.proposalNote).toContain('Chưa trong kỳ');
  });

  it('thiếu dữ liệu cùng kỳ → chưa đủ dữ liệu để đề xuất', async () => {
    const r = await run([], '2026-11-03');
    expect(r.proposalStatus).toBe('CHUA_DU_DU_LIEU');
    expect(r.forecastRevenue).toBeNull();
    expect(r.explanation).toContain('chưa dự báo được');
  });
});

describe('R15 GetRepurchaseUseCase', () => {
  it('thành viên 50%, khách quầy 20% trong câu giải thích', async () => {
    const gold = { tierId: 't1', tierName: 'Vàng', isMember: true };
    const walk = { tierId: null, tierName: null, isMember: false };
    const rows = [
      ...[3, 1, 2, 1].map((frequency, i) => ({ customerId: `m${i}`, frequency, ...gold })),
      ...[1, 1, 1, 2, 1].map((frequency, i) => ({ customerId: `w${i}`, frequency, ...walk })),
    ];
    const { repo, scopeService } = build(ALL, { customerGroups: jest.fn().mockResolvedValue(rows) });
    const r = await new GetRepurchaseUseCase(repo, scopeService).execute('u', {}, NOW);
    expect(r.overall.repurchaseRate).toBe(33.3);
    expect(r.explanation).toContain('thành viên 50%, khách quầy 20%');
    expect(r.meta).toMatchObject({ layer: 'tri_thuc', formulas: ['F16'] });
  });
});

describe('R12 GetClearanceUseCase', () => {
  const promo = {
    id: 'p1', name: 'Xả son cận date', type: 'PERCENTAGE', isActive: true,
    startDate: new Date('2026-11-01T00:00:00Z'), endDate: new Date('2026-11-30T00:00:00Z'),
  };
  const sale = {
    productVariantId: 'v1', sku: 'SON-X-01', productName: 'Son X', units: 40,
    netRevenue: 9_000_000, cost: 12_000_000, remainingUnits: 10, remainingCost: 2_000_000,
  };
  const make = (config: unknown, over: Partial<IReportRepository> = {}) => {
    const t = build(ALL, {
      reportConfig: jest.fn().mockResolvedValue(config),
      clearancePromotions: jest.fn().mockResolvedValue([promo]),
      clearanceSales: jest.fn().mockResolvedValue([sale]),
      ...over,
    });
    return { ...t, uc: new GetClearanceUseCase(t.repo, t.scopeService) };
  };

  it('chưa cấu hình thì trả danh sách rỗng kèm lời giải thích, không truy vấn bán hàng', async () => {
    const { uc, repo } = make(null);
    const r = await uc.execute('u', {}, NOW);
    expect(r).toMatchObject({ configured: false, campaigns: [] });
    expect(r.explanation).toContain('Chưa đánh dấu đợt thanh lý nào');
    expect(repo.clearanceSales).not.toHaveBeenCalled();
  });

  it('F15: thu 9 tr trên 12 tr vốn = 75%, lỗ 3 tr vốn, giải phóng 40 sản phẩm; mặc định lấy cả đời đợt', async () => {
    const { uc, repo } = make({ clearancePromotionIds: ['p1'] });
    const r = await uc.execute('u', {}, NOW);
    expect(r.campaigns[0]).toMatchObject({
      promotionId: 'p1', units: 40, netRevenue: 9_000_000, cost: 12_000_000, gapToCost: -3_000_000,
      recoveryRate: 0.75, recoveryPercent: 75, remainingUnits: 10, remainingCost: 2_000_000,
    });
    expect(r.campaigns[0].items[0]).toMatchObject({ sku: 'SON-X-01', recoveryRate: 0.75 });
    expect(r.campaigns[0].explanation).toContain('thu về 9 tr trên 12 tr giá vốn = 75%');
    expect(r.campaigns[0].explanation).toContain('lỗ 3 tr vốn');
    expect(r.campaigns[0].explanation).toContain('giải phóng 40 sản phẩm');
    expect(r.total).toMatchObject({ recoveryPercent: 75, campaignCount: 1 });
    expect(r.meta).toMatchObject({ layer: 'tri_thuc', formulas: ['F1', 'F2', 'F15'] });
    const [id, from, to] = repo.clearanceSales.mock.calls[0];
    expect(id).toBe('p1');
    expect(from).toEqual(promo.startDate);
    expect(to).toEqual(NOW);
  });

  it('id cấu hình không còn khuyến mãi thì báo trong missingPromotionIds; giá vốn 0 thì không tính %', async () => {
    const { uc } = make(
      { clearancePromotionIds: ['p1', 'gone'] },
      { clearanceSales: jest.fn().mockResolvedValue([{ ...sale, cost: 0, netRevenue: 0, units: 0 }]) },
    );
    const r = await uc.execute('u', {}, NOW);
    expect(r.missingPromotionIds).toEqual(['gone']);
    expect(r.campaigns[0].recoveryRate).toBeNull();
  });

  it('parseClearanceIds bỏ giá trị không hợp lệ và trùng', () => {
    expect(parseClearanceIds({ clearancePromotionIds: ['a', ' a ', '', 5, 'b'] })).toEqual(['a', 'b']);
    expect(parseClearanceIds({ clearancePromotionIds: 'a' })).toEqual([]);
    expect(parseClearanceIds(null)).toEqual([]);
  });
});

describe('hàng đang về, tồn kho tổng và nhà cung cấp', () => {
  const supply = () => ({
    incomingQuantities: jest.fn().mockResolvedValue([
      { storeId: 's1', productVariantId: 'v1', quantity: 12 },
      { storeId: 'khac', productVariantId: 'v1', quantity: 99 },
    ]),
    warehouseOnHand: jest.fn().mockResolvedValue(new Map([['v1', 40]])),
    lastReceiptSuppliers: jest.fn().mockResolvedValue(new Map([['v1', { supplierId: 'sup1', supplierName: 'NCC 1' }]])),
  });

  it('quản lý cửa hàng thấy productId, hàng đang về của cửa hàng mình và tồn kho tổng, không có giá vốn', async () => {
    const { analysis, repo } = build(STORE, supply());
    const r = await new GetStockCoverageUseCase(analysis).execute('u', {}, NOW);
    expect(r.items[0]).toMatchObject({ productId: 'p1', incomingQty: 12, warehouseOnHand: 40 });
    expect(r.items[0]).not.toHaveProperty('costPrice');
    expect(repo.incomingQuantities).toHaveBeenCalledWith(['s1']);
  });

  it('điểm đặt lại kèm nhà cung cấp của lần nhận gần nhất, mã chưa nhập lần nào thì null và 0', async () => {
    const { analysis, repo } = build(ALL, {
      ...supply(),
      stockRows: jest.fn().mockResolvedValue([stockRow(), stockRow({ sku: 'MOI', productVariantId: 'v2' })]),
    });
    const r = await new GetReorderPointsUseCase(analysis, repo).execute('u', {}, NOW);
    const by = Object.fromEntries(r.items.map((i) => [i.sku, i]));
    expect(by['SON-X-01']).toMatchObject({ productId: 'p1', incomingQty: 12, warehouseOnHand: 40, supplierId: 'sup1', supplierName: 'NCC 1' });
    expect(by.MOI).toMatchObject({ incomingQty: 0, warehouseOnHand: 0, supplierId: null, supplierName: null });
  });

  it('hàng không bán và lô cận date có productId', async () => {
    const { repo, scopeService, analysis, getPermissions } = build(ALL, {
      deadStockRows: jest.fn().mockResolvedValue([
        { storeId: 's1', storeCode: 'CH01', storeName: 'CH 1', productId: 'p9', productVariantId: 'v9', sku: 'A', productName: 'A', onHand: 4, costPrice: 5, lastSoldAt: null },
      ]),
      expiringBatches: jest.fn().mockResolvedValue([
        { batchId: 'b', batchNumber: 'L1', storeId: 's1', storeCode: 'CH01', storeName: 'CH 1', productId: 'p8', productVariantId: 'v8', sku: 'B', productName: 'B', quantity: 1, expiryDay: '2026-12-01', costPrice: 5 },
      ]),
    });
    const r = await new GetDeadStockUseCase(repo, scopeService, analysis, getPermissions).execute('u', {}, NOW);
    expect(r.deadStock[0]).toMatchObject({ productId: 'p9' });
    expect(r.batches[0]).toMatchObject({ productId: 'p8' });
  });
});

describe('ABC với người không có REPORT_VIEW_BASIC', () => {
  it('giữ nhóm và phần trăm, bỏ mọi số tiền doanh thu', async () => {
    const { analysis, getPermissions } = build(STORE, {}, ['INVENTORY_VIEW']);
    const r = await new GetAbcReportUseCase(analysis, getPermissions).execute('u', {}, NOW);
    expect(r.stores[0].items[0]).toMatchObject({ abcClass: 'A', sharePercent: 100 });
    expect(r.stores[0].classes.A).toEqual({ items: 1, sharePercent: 100 });
    expect(JSON.stringify(r)).not.toMatch(/"(revenue|totalRevenue)"/);
    expect(JSON.stringify(r)).not.toContain('29820000');
  });
});

describe('vốn tồn kho tổng và lương theo kỳ', () => {
  it('warehouse.capitalInStock tính riêng, total vẫn chỉ gồm cửa hàng bán lẻ', async () => {
    const { repo, scopeService } = build(ALL, {
      stockRows: jest.fn().mockResolvedValue([stockRow(), stockRow({ ...WH, storeId: 'wh', onHand: 10 })]),
      listStores: jest.fn().mockResolvedValue([
        { id: 's1', code: 'CH01', name: 'Cửa hàng 1', type: 'STORE', isActive: true },
        { id: 'wh', code: 'WH-HN', name: 'Kho tổng', type: 'WAREHOUSE', isActive: true },
      ]),
    });
    const r = await new GetInventoryCapitalUseCase(repo, scopeService).execute('u', {}, NOW);
    expect(r.warehouse).toEqual({ capitalInStock: 2_400_000 });
    expect(r.total.capitalInStock).toBe(1_440_000);
  });

  it.each([
    [7, 7_000_000],
    [90, 90_000_000],
  ])('kỳ %s ngày: lương %s theo tỷ lệ, có ghi giả định', async (horizonDays, salary) => {
    const { repo, scopeService } = build(STORE, {
      payrollSummary: jest.fn().mockResolvedValue({ activeEmployees: 3, monthlySalary: 30_000_000, pendingCommission: 2_000_000 }),
    });
    const r = await new GetCashOutflowUseCase(repo, scopeService).execute('u', { horizonDays }, NOW);
    expect(r.payroll).toMatchObject({ monthlySalary: 30_000_000, salaryInHorizon: salary });
    expect(r.totalOutflow).toBe(salary + 2_000_000);
    expect(r.meta.assumptions.join(' ')).toContain(`${horizonDays}/30`);
  });

  it('hàng chết: còn đúng 3 cái thì không báo; lô 90–180 ngày là sắp cận date, không tính lô gấp', async () => {
    const dead = (sku: string, onHand: number) => ({ storeId: 's1', storeCode: 'CH01', storeName: 'CH 1', productId: 'p', productVariantId: sku, sku, productName: sku, onHand, costPrice: 5, lastSoldAt: null });
    const batch = (batchId: string, expiryDay: string) => ({ batchId, batchNumber: batchId, storeId: 's1', storeCode: 'CH01', storeName: 'CH 1', productId: 'p', productVariantId: batchId, sku: batchId, productName: batchId, quantity: 1, expiryDay, costPrice: 5 });
    const expiringBatches = jest.fn().mockResolvedValue([batch('d89', '2027-02-17'), batch('d90', '2027-02-18'), batch('d180', '2027-05-19')]);
    const { repo, scopeService, analysis, getPermissions } = build(ALL, {
      deadStockRows: jest.fn().mockResolvedValue([dead('BA', 3), dead('BON', 4)]),
      expiringBatches,
    });
    const r = await new GetDeadStockUseCase(repo, scopeService, analysis, getPermissions).execute('u', {}, NOW);
    expect(r.deadStock.map((d) => d.sku)).toEqual(['BON']);
    expect(expiringBatches.mock.calls[0][1]).toBe('2027-05-20');
    expect(r.batches.map((b) => [b.batchId, b.status])).toEqual([['d89', 'CAN_DATE'], ['d90', 'SAP_CAN_DATE'], ['d180', 'SAP_CAN_DATE']]);
    expect(r.summary).toMatchObject({ nearExpiryBatches: 1, soonExpiryBatches: 2, urgentBatches: 1 });
  });
});
