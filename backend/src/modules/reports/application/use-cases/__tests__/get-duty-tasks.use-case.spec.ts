import { dutyOf, ShortageRow, storeShortageState, surplusByPlace } from '../../utils/role-duties';
import { GetDutyTasksUseCase } from '../get-duty-tasks.use-case';

const NOW = new Date('2026-11-27T09:00:00Z');
const STORES = [
  { id: 's1', code: 'A', name: 'Hai Bà Trưng', type: 'STORE', isActive: true },
  { id: 's2', code: 'B', name: 'Cầu Giấy', type: 'STORE', isActive: true },
  { id: 'w', code: 'W', name: 'Kho Tổng', type: 'WAREHOUSE', isActive: true },
];
const row = (over: object = {}) => ({
  storeId: 's1', storeName: 'Hai Bà Trưng', storeType: 'STORE', productId: 'p1', productVariantId: 'v1', sku: 'SKU1', productName: 'Son',
  status: 'SAP_THIEU', soldQty: 20, dailyRate: 0.71, onHand: 1, shortageQty: 3, daysOfCover: 1.4, leadTimeDays: 2, ...over,
});
const lot = (storeId: string, quantity: number, over: object = {}) => ({
  batchId: `${storeId}-l`, storeId, storeName: storeId, productId: 'p9', productVariantId: 'v9', sku: 'SKU9', productName: 'Bảng mắt', quantity, expiryDay: '2027-01-04', ...over,
});
const supply = { incomingQty: 0, requestedQty: 0, warehouseOnHand: 0 };

const run = (role: string | null, over: { rows?: object[]; supply?: object; supplyOf?: unknown; repo?: object } = {}) => {
  const repo = {
    roleNameOf: jest.fn().mockResolvedValue(role),
    dutyCounts: jest.fn().mockResolvedValue({
      pending: 4, pendingLate: 1, expiredBatches: 2, transfersToReceive: 3, transfersToApprove: 5, transfersToShip: 6,
      sessionsToReconcile: 7, sessionsEscalated: 8, purchaseOrdersToApprove: 9,
    }),
    chainSalesByVariant: jest.fn().mockResolvedValue(new Map([['v1', 30], ['v2', 30], ['v3', 30]])),
    latePurchaseOrders: jest.fn().mockResolvedValue([]),
    expiringBatches: jest.fn().mockResolvedValue([]),
    listStores: jest.fn().mockResolvedValue(STORES),
    productsOnPromotion: jest.fn().mockResolvedValue(new Set()),
    pendingByStore: jest.fn().mockResolvedValue([]),
    displayedCounts: jest.fn().mockResolvedValue(new Map()),
    ...over.repo,
  };
  const analysis = {
    coverage: jest.fn().mockResolvedValue({ items: over.rows ?? [], storeIds: ['s1'] }),
    supply: jest.fn().mockResolvedValue(over.supplyOf ?? (() => ({ ...supply, ...over.supply }))),
  };
  const outflow = { execute: jest.fn().mockResolvedValue({ supplierDebt: { overdueSuppliers: 2, overdue: 5_000_000 } }) };
  const uc = new GetDutyTasksUseCase(repo as never, { stores: jest.fn().mockResolvedValue(role === 'warehouse_staff' ? ['w'] : ['s1']) } as never, analysis as never, outflow as never);
  return { repo, result: uc.execute('u', NOW) };
};
const by = (tasks: { code: string; count: number }[]) => Object.fromEntries(tasks.map((t) => [t.code, t.count]));

describe('hàm nhiệm vụ', () => {
  it('đi theo vai trò; vai trò tự tạo hoặc thu ngân không có khối việc', () => {
    expect(dutyOf('admin')).toBe('ADMIN');
    expect(dutyOf('sales_staff')).toBeNull();
    expect(dutyOf('truong_nhom')).toBeNull();
    expect(dutyOf(null)).toBeNull();
  });

  it('mã còn thiếu là việc phải làm; hàng đã xin hoặc đang về đủ thì là đang xử lý', () => {
    expect(storeShortageState({ status: 'SAP_THIEU' })).toBe('TODO');
    expect(storeShortageState({ status: 'HET_HANG' })).toBe('TODO');
    expect(storeShortageState({ status: 'ON_DINH', awaiting: true })).toBe('IN_PROGRESS');
    expect(storeShortageState({ status: 'ON_DINH' })).toBe('NONE');
  });

  it('lô ở kho tổng: đơn online của kho chỉ gánh được phần ngày lô còn trên 90', () => {
    const lots = [{ storeId: 'w', quantity: 100, daysToExpiry: 150 }];
    const online = new Map([['w', 0.5]]);
    expect(surplusByPlace(lots, new Map(), new Set(['w']), online).get('w')).toBe(70);
    expect(surplusByPlace([{ ...lots[0], daysToExpiry: 90 }], new Map(), new Set(['w']), online).get('w')).toBe(100);
  });

  it('phần dư: cửa hàng bán được thì gánh bớt cho kho tổng, lô đã hết hạn không tính', () => {
    const lots = [
      { storeId: 's1', quantity: 2, daysToExpiry: 40 },
      { storeId: 's2', quantity: 7, daysToExpiry: 40 },
      { storeId: 'w', quantity: 11, daysToExpiry: 40 },
      { storeId: 's1', quantity: 5, daysToExpiry: 0 },
    ];
    // Cầu Giấy bán 0,3 × 40 = 12: hết 7 của mình, còn sức bán 5 cho hàng kho tổng
    const left = surplusByPlace(lots, new Map([['s1', 0], ['s2', 0.3], ['w', 0]]), new Set(['w']));
    expect(Object.fromEntries(left)).toEqual({ s1: 2, w: 6 });
  });
});

describe('GetDutyTasksUseCase', () => {
  it('thu ngân: không việc, không truy vấn tồn kho', async () => {
    const { result, repo } = run('sales_staff');
    expect(await result).toEqual({ duty: null, tasks: [], stores: [] });
    expect(repo.dutyCounts).not.toHaveBeenCalled();
  });

  it('quản lý: năm việc của cửa hàng mình, không có việc của kho hay kế toán', async () => {
    const { result } = run('store_manager', { rows: [row()], supply: { warehouseOnHand: 10 } });
    const r = await result;
    expect(by(r.tasks)).toEqual({ PENDING_ORDERS: 4, STORE_SHORTAGE: 1, EXPIRED_BATCHES: 2, TRANSFERS_TO_RECEIVE: 3, SESSIONS_TO_RECONCILE: 7 });
    expect(r.stores).toEqual([]);
  });

  it('NV kho: kho tổng hết mà cửa hàng vẫn bán chạy thì phải đặt thêm; có đơn mua nháp thì là đang xử lý', async () => {
    const rows = [row({ storeId: 'w', storeType: 'WAREHOUSE', onHand: 0, soldQty: 0, status: 'KHONG_BAN' })];
    const repo = { chainSalesByVariant: jest.fn().mockResolvedValue(new Map([['v1', 30]])) };
    const a = await run('warehouse_staff', { rows, repo }).result;
    expect(by(a.tasks)).toEqual({ PENDING_ORDERS: 4, TRANSFERS_TO_APPROVE: 5, TRANSFERS_TO_SHIP: 6, WAREHOUSE_REORDER: 1, PURCHASE_ORDERS_DUE: 0, EXPIRED_BATCHES: 2 });
    const b = await run('warehouse_staff', { rows, repo, supply: { requestedQty: 50 } }).result;
    expect(b.tasks.find((t) => t.code === 'WAREHOUSE_REORDER')).toMatchObject({ count: 0, inProgress: 1 });
  });

  it('kho và Admin cùng thấy mã cửa hàng thiếu mà kho đã hết hẳn; kho lập đơn nháp thì cả hai thôi báo', async () => {
    const rows = [row({ soldQty: 2 })];
    const repo = { chainSalesByVariant: jest.fn().mockResolvedValue(new Map([['v1', 4]])) };
    const count = async (role: string, code: string, supplyOf?: unknown) => {
      const t = (await run(role, { rows, repo, supplyOf }).result).tasks.find((x) => x.code === code);
      return [t?.count, t?.inProgress];
    };
    const atWarehouse = (over: object) => (r: { storeId: string }) => ({ ...supply, ...(r.storeId === 'w' ? over : {}) });
    expect([await count('warehouse_staff', 'WAREHOUSE_REORDER'), await count('admin', 'NO_SOURCE')]).toEqual([[1, 0], [1, 0]]);
    const draft = atWarehouse({ requestedQty: 6 });
    expect([await count('warehouse_staff', 'WAREHOUSE_REORDER', draft), await count('admin', 'NO_SOURCE', draft)]).toEqual([[0, 1], [0, 1]]);
    const coming = atWarehouse({ incomingQty: 6 });
    expect([await count('warehouse_staff', 'WAREHOUSE_REORDER', coming), await count('admin', 'NO_SOURCE', coming)]).toEqual([[0, 0], [0, 0]]);
  });

  it('kế toán: chỉ tiền và duyệt đơn mua', async () => {
    const r = await run('accountant').result;
    expect(by(r.tasks)).toEqual({ SUPPLIER_DEBT_OVERDUE: 2, PURCHASE_ORDERS_TO_APPROVE: 9, SESSIONS_ESCALATED: 8 });
  });

  it('Admin: gom theo mặt hàng, bỏ hàng đang khuyến mãi, kèm bảng từng nơi', async () => {
    const batches = [lot('s1', 2), lot('w', 12)];
    const a = await run('admin', { repo: { expiringBatches: jest.fn().mockResolvedValue(batches), pendingByStore: jest.fn().mockResolvedValue([{ storeId: 's2', total: 3, late: 2 }]) } }).result;
    expect(by(a.tasks)).toEqual({ CLEARANCE_DECISION: 1, NO_SOURCE: 0, STORES_LATE_ORDERS: 1 });
    expect(a.tasks[0].items?.[0].lines[0]).toBe('Dự kiến còn dư 14 khi hết hạn');
    expect(a.stores.map((s) => [s.storeId, s.urgentBatches, s.pendingOrders])).toEqual([['s1', 1, 0], ['s2', 0, 3], ['w', 1, null]]);
    const b = await run('admin', { repo: { expiringBatches: jest.fn().mockResolvedValue(batches), productsOnPromotion: jest.fn().mockResolvedValue(new Set(['p9'])) } }).result;
    expect(b.tasks[0]).toMatchObject({ count: 0, inProgress: 1 });
  });

  it('Admin: thiếu hàng chỉ thành việc khi cả chuỗi hết nguồn', async () => {
    expect(by((await run('admin', { rows: [row()] }).result).tasks).NO_SOURCE).toBe(1);
    expect(by((await run('admin', { rows: [row()], supply: { warehouseOnHand: 10 } }).result).tasks).NO_SOURCE).toBe(0);
    expect(by((await run('admin', { rows: [row()], supply: { incomingQty: 1 } }).result).tasks).NO_SOURCE).toBe(0);
  });

  it('quản lý: số mã phải xin bằng số mã thiếu, gồm cả mã kho tổng đã hết, kèm câu gợi ý', async () => {
    const rows = [row({ shortageQty: 6 }), row({ productVariantId: 'v2', soldQty: 1, shortageQty: 3 }), row({ productVariantId: 'v3', status: 'ON_DINH', awaiting: true })];
    const supplyOf = jest.fn((i: { productVariantId: string }) => ({ ...supply, warehouseOnHand: i.productVariantId === 'v2' ? 0 : 10 }));
    const { result } = run('store_manager', { rows, supplyOf });
    const task = (await result).tasks.find((t) => t.code === 'STORE_SHORTAGE');
    expect(task).toMatchObject({ count: 2, inProgress: 1 });
    expect(task?.items?.map((i) => i.noTransfer)).toEqual([false, true]);
    expect(task?.items?.[0].lines).toContain('Theo tốc độ bán hiện tại, cần xin ít nhất 6 cái để không hết hàng trước chuyến sau.');
  });

  it('mã chuỗi bán dưới 3 cái trong 90 ngày coi như ngừng nhập: hết nguồn cũng không thành việc', async () => {
    const sold = (n: number) => ({ chainSalesByVariant: jest.fn().mockResolvedValue(new Map([['v1', n]])) });
    expect(by((await run('admin', { rows: [row()], repo: sold(2) }).result).tasks).NO_SOURCE).toBe(0);
    expect(by((await run('admin', { rows: [row()], repo: sold(3) }).result).tasks).NO_SOURCE).toBe(1);
    expect(by((await run('store_manager', { rows: [row()], repo: sold(2) }).result).tasks).STORE_SHORTAGE).toBe(0);
    const inWarehouse = { rows: [row()], repo: sold(2), supply: { warehouseOnHand: 5 } };
    expect(by((await run('store_manager', inWarehouse).result).tasks).STORE_SHORTAGE).toBe(1);
  });

  it('NV kho: việc đơn online chờ xác nhận đếm trong nơi kho phụ trách, cùng link với quản lý', async () => {
    const { result, repo } = run('warehouse_staff');
    expect((await result).tasks[0]).toMatchObject({ code: 'PENDING_ORDERS', count: 4, level: 'GAP', label: 'Đơn online chờ xác nhận', link: '/admin/orders?status=PENDING' });
    expect(repo.dutyCounts.mock.calls[0][0]).toEqual(['w']);
  });

  it('Admin: xét lô tới 180 ngày; cột lô gấp và lô ≤ 30 ngày giữ đúng biên', async () => {
    const on = (days: number) => new Date(Date.UTC(2026, 10, 27 + days)).toISOString().slice(0, 10);
    const batches = [0, 30, 31, 89, 150].map((d) => lot('s1', 1, { expiryDay: on(d) }));
    const expiringBatches = jest.fn().mockResolvedValue(batches);
    const { result } = run('admin', {
      repo: {
        expiringBatches,
        displayedCounts: jest.fn().mockResolvedValue(new Map([['s1', 40]])),
        pendingByStore: jest.fn().mockResolvedValue([{ storeId: 's1', total: 3, late: 1 }]),
      },
    });
    const store = (await result).stores[0];
    expect(expiringBatches).toHaveBeenCalledWith(undefined, on(181));
    expect(store).toMatchObject({ displayed: 40, expiringSoon: 1, lateOrders: 1, urgentBatches: 5 - 1 });
  });
});
