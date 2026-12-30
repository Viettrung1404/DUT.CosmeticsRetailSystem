import { AlertCounts } from '../../domain/repositories/report.repository.interface';
import { formatMoney } from './report-explanations';

export type AlertLevel = 'GAP' | 'CHU_Y';

export interface DashboardAlert {
  code: string;
  level: AlertLevel;
  count: number;
  label: string;
  link: string;
  detail: string;
}

export interface AlertInput {
  permissions: string[];
  counts: AlertCounts;
  stock: { shortage: number; urgentBatches: number } | null;
  supplierDebt: { overdueSuppliers: number; overdue: number } | null;
}

export const ALERT_PERMISSIONS = {
  orders: ['ORDER_ONLINE_VIEW', 'ORDER_STATUS_UPDATE'],
  stock: ['INVENTORY_VIEW', 'REPORT_VIEW_BASIC'],
  transfers: ['INVENTORY_TRANSFER_MANAGE', 'INVENTORY_TRANSFER'],
  purchaseOrders: ['PO_CREATE', 'PO_APPROVE', 'PO_RECEIVE', 'SUPPLIER_VIEW'],
  posSessions: ['PAYMENT_RECONCILE', 'PAYMENT_COLLECT'],
  debt: ['REPORT_REVENUE'],
} as const;

export const hasAny = (permissions: string[], needed: readonly string[]) => needed.some((p) => permissions.includes(p));

const LEVEL_RANK: Record<AlertLevel, number> = { GAP: 0, CHU_Y: 1 };

// Mức mỗi cảnh báo: gấp xếp trước; ca bán mở từ trước hôm nay thì gấp; chỉ nhóm người xem có quyền mới có mặt trong kết quả
export const buildDashboardAlerts = ({ permissions, counts, stock, supplierDebt }: AlertInput): DashboardAlert[] => {
  const alerts: DashboardAlert[] = [];
  if (hasAny(permissions, ALERT_PERMISSIONS.orders)) {
    alerts.push(
      {
        code: 'PENDING_OVER_24H',
        level: 'GAP',
        count: counts.pendingOver24h,
        label: 'Đơn chờ xác nhận quá 24 giờ',
        link: '/admin/orders',
        detail: 'Đơn đặt trước đây hơn 24 giờ mà chưa được xác nhận.',
      },
      {
        code: 'PENDING_ORDERS',
        level: 'CHU_Y',
        count: counts.pendingUnder24h,
        label: 'Đơn chờ xác nhận (dưới 24 giờ)',
        link: '/admin/orders',
        detail: 'Đơn mới đặt trong 24 giờ qua, chưa xác nhận.',
      },
    );
  }
  if (stock && hasAny(permissions, ALERT_PERMISSIONS.stock)) {
    alerts.push(
      {
        code: 'URGENT_BATCHES',
        level: 'GAP',
        count: stock.urgentBatches,
        label: 'Lô cận date gấp',
        link: '/admin/reports/dead-stock',
        detail: 'Lô đã hết hạn, sắp hết hạn hoặc không kịp bán hết trước hạn.',
      },
      {
        code: 'LOW_STOCK_ITEMS',
        level: 'CHU_Y',
        count: stock.shortage,
        label: 'Mã sắp thiếu hoặc hết hàng',
        link: '/admin/reports/stock-coverage',
        detail: 'Tồn không đủ bán trong thời gian chờ hàng về (không tính mã bán chậm).',
      },
    );
  }
  if (hasAny(permissions, ALERT_PERMISSIONS.transfers)) {
    const total = counts.transfersToProcess + counts.transfersToReceive;
    alerts.push({
      code: 'TRANSFERS_OPEN',
      level: 'CHU_Y',
      count: total,
      label: 'Phiếu chuyển kho chờ xử lý hoặc chờ nhận',
      link: '/admin/inventory/transfers',
      detail: `${counts.transfersToProcess} phiếu chờ duyệt hoặc xuất, ${counts.transfersToReceive} phiếu đang chuyển chờ nhận.`,
    });
  }
  if (hasAny(permissions, ALERT_PERMISSIONS.purchaseOrders)) {
    alerts.push({
      code: 'PO_AWAITING_RECEIPT',
      level: 'CHU_Y',
      count: counts.purchaseOrdersAwaiting,
      label: 'Đơn đặt NCC đã duyệt chưa nhận hàng',
      link: '/admin/purchase-orders',
      detail: 'Đơn đã gửi hoặc xác nhận với nhà cung cấp, chưa nhận đủ hàng.',
    });
  }
  if (hasAny(permissions, ALERT_PERMISSIONS.posSessions)) {
    alerts.push({
      code: 'POS_SESSIONS_OPEN',
      level: counts.posSessionsStale > 0 ? 'GAP' : 'CHU_Y',
      count: counts.posSessionsOpen,
      label: 'Ca bán tại quầy chưa chốt',
      link: '/admin/pos/sessions',
      detail:
        counts.posSessionsStale > 0
          ? `${counts.posSessionsStale} ca mở từ trước hôm nay mà chưa chốt.`
          : 'Các ca đang mở trong hôm nay, cần chốt khi hết ca.',
    });
  }
  if (supplierDebt && hasAny(permissions, ALERT_PERMISSIONS.debt)) {
    alerts.push({
      code: 'SUPPLIER_DEBT_OVERDUE',
      level: 'GAP',
      count: supplierDebt.overdueSuppliers,
      label: 'Nợ nhà cung cấp quá hạn',
      link: '/admin/reports/cash-outflow',
      detail: supplierDebt.overdueSuppliers
        ? `Tổng nợ quá hạn ${formatMoney(supplierDebt.overdue)} (hạn = ngày nhận hàng + 30 ngày).`
        : 'Không có khoản nợ nào quá hạn.',
    });
  }
  return alerts.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
};
