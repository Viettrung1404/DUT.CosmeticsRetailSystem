import { AlertCounts } from '../../../domain/repositories/report.repository.interface';
import { buildDashboardAlerts } from '../dashboard-alerts';

const counts = (over: Partial<AlertCounts> = {}): AlertCounts => ({
  pendingOver24h: 0,
  pendingUnder24h: 0,
  transfersToProcess: 0,
  transfersToReceive: 0,
  purchaseOrdersAwaiting: 0,
  posSessionsOpen: 0,
  posSessionsStale: 0,
  ...over,
});
const stock = { shortage: 4, urgentBatches: 2 };
const codes = (list: { code: string }[]) => list.map((a) => a.code);

describe('buildDashboardAlerts', () => {
  const all = [
    'ORDER_ONLINE_VIEW',
    'INVENTORY_VIEW',
    'INVENTORY_TRANSFER_MANAGE',
    'PO_APPROVE',
    'PAYMENT_RECONCILE',
    'REPORT_REVENUE',
  ];

  it('Admin thấy đủ 8 cảnh báo, mức Gấp xếp trước', () => {
    const list = buildDashboardAlerts({
      permissions: all,
      counts: counts({ pendingOver24h: 3, pendingUnder24h: 5, transfersToProcess: 1, transfersToReceive: 2, purchaseOrdersAwaiting: 2 }),
      stock,
      supplierDebt: { overdueSuppliers: 2, overdue: 5_000_000 },
    });
    expect(list).toHaveLength(8);
    const levels = list.map((a) => a.level);
    expect(levels).toEqual([...levels].sort((a, b) => (a === b ? 0 : a === 'GAP' ? -1 : 1)));
    expect(list.find((a) => a.code === 'TRANSFERS_OPEN')).toMatchObject({
      count: 3,
      level: 'CHU_Y',
      detail: '1 phiếu chờ duyệt hoặc xuất, 2 phiếu đang chuyển chờ nhận.',
    });
    expect(list.find((a) => a.code === 'SUPPLIER_DEBT_OVERDUE')).toMatchObject({ level: 'GAP', count: 2 });
  });

  it('ca bán còn mở từ trước hôm nay thì Gấp, chỉ mở trong ngày thì Chú ý', () => {
    const stale = buildDashboardAlerts({ permissions: ['PAYMENT_COLLECT'], counts: counts({ posSessionsOpen: 2, posSessionsStale: 1 }), stock: null, supplierDebt: null });
    const fresh = buildDashboardAlerts({ permissions: ['PAYMENT_COLLECT'], counts: counts({ posSessionsOpen: 2 }), stock: null, supplierDebt: null });
    expect(stale[0]).toMatchObject({ code: 'POS_SESSIONS_OPEN', level: 'GAP', count: 2 });
    expect(fresh[0]).toMatchObject({ code: 'POS_SESSIONS_OPEN', level: 'CHU_Y' });
  });

  it('người không có quyền liên quan không nhận cảnh báo đó, nợ NCC cần REPORT_REVENUE', () => {
    const warehouse = buildDashboardAlerts({
      permissions: ['INVENTORY_VIEW', 'INVENTORY_TRANSFER', 'PO_RECEIVE'],
      counts: counts({ pendingOver24h: 9 }),
      stock,
      supplierDebt: { overdueSuppliers: 1, overdue: 1 },
    });
    expect(codes(warehouse).sort()).toEqual(['LOW_STOCK_ITEMS', 'PO_AWAITING_RECEIPT', 'TRANSFERS_OPEN', 'URGENT_BATCHES']);
    const none = buildDashboardAlerts({ permissions: ['REPORT_VIEW_BASIC'], counts: counts(), stock: null, supplierDebt: null });
    expect(none).toEqual([]);
  });

  it('không có dữ liệu nợ (ngoài phạm vi chuỗi) thì không có cảnh báo nợ dù có REPORT_REVENUE', () => {
    const list = buildDashboardAlerts({ permissions: ['REPORT_REVENUE'], counts: counts(), stock: null, supplierDebt: null });
    expect(list).toEqual([]);
  });
});
