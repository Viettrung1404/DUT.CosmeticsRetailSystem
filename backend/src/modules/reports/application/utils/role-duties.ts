import { NEAR_EXPIRY_DAYS, StockStatus } from './stock-calculations';

export type Duty = 'ADMIN' | 'MANAGER' | 'WAREHOUSE' | 'ACCOUNTANT';

const DUTY_BY_ROLE: Record<string, Duty> = {
  admin: 'ADMIN',
  store_manager: 'MANAGER',
  warehouse_staff: 'WAREHOUSE',
  accountant: 'ACCOUNTANT',
};

// Việc phải làm đi theo vai trò, không theo quyền; vai trò tự tạo chưa khai báo ở đây thì không có khối việc
export const dutyOf = (roleName: string | null): Duty | null => (roleName ? (DUTY_BY_ROLE[roleName] ?? null) : null);

// Kho tổng: mã xuất dưới mức này trong 28 ngày chưa đủ để đề xuất (giả định, trùng shortageMinUnits ở FE)
export const SHORTAGE_MIN_UNITS = 8;
// Cả chuỗi bán ít hơn mức này trong 90 ngày thì ngừng nhập, hết hàng là chủ ý
export const RESTOCK_MIN_CHAIN_UNITS = 3;
// Phần dư cận hạn từ mức này mới đưa Admin quyết thanh lý (giả định)
export const SURPLUS_MIN_UNITS = 8;
export const ORDER_LATE_HOURS = 24;
// Quá mốc này mà cửa hàng chưa xác nhận thì báo lên Admin (giả định)
export const ORDER_ESCALATE_HOURS = 48;
export const SESSION_ESCALATE_HOURS = 24;

export const isShort = (status: StockStatus) => status === 'HET_HANG' || status === 'SAP_THIEU';

export interface ShortageRow {
  status: StockStatus;
  awaiting?: boolean;
}

export type ShortageState = 'NONE' | 'TODO' | 'IN_PROGRESS';

// Trạng thái đã trừ hàng đang về và phiếu đang mở, nên mã còn thiếu là mã phải xin
export const storeShortageState = (r: ShortageRow): ShortageState =>
  isShort(r.status) ? 'TODO' : r.awaiting ? 'IN_PROGRESS' : 'NONE';

export interface ExpiringLot {
  storeId: string;
  quantity: number;
  daysToExpiry: number;
}

// Số không kịp bán trước hạn: mỗi cửa hàng bán lô gần hạn trước; kho tổng trông vào đơn online của mình và sức bán còn lại của các cửa hàng
export const surplusByPlace = (
  lots: ExpiringLot[],
  rateByStore: Map<string, number>,
  warehouseIds: Set<string>,
  onlineRateByWarehouse: Map<string, number> = new Map(),
): Map<string, number> => {
  const out = new Map<string, number>();
  const soldNear = new Map<string, number>();
  const byExpiry = [...lots].filter((l) => l.daysToExpiry > 0).sort((a, b) => a.daysToExpiry - b.daysToExpiry);
  const add = (storeId: string, n: number) => n > 0 && out.set(storeId, (out.get(storeId) ?? 0) + n);

  byExpiry
    .filter((l) => !warehouseIds.has(l.storeId))
    .forEach((l) => {
      const used = soldNear.get(l.storeId) ?? 0;
      const sellable = Math.max(0, Math.floor((rateByStore.get(l.storeId) ?? 0) * l.daysToExpiry) - used);
      const sold = Math.min(l.quantity, sellable);
      soldNear.set(l.storeId, used + sold);
      add(l.storeId, l.quantity - sold);
    });

  let moved = 0;
  const soldOnline = new Map<string, number>();
  byExpiry
    .filter((l) => warehouseIds.has(l.storeId))
    .forEach((l) => {
      // Đơn online chỉ lấy được hàng trong những ngày lô còn chưa cận date
      const onlineDays = Math.max(0, l.daysToExpiry - NEAR_EXPIRY_DAYS);
      const used = soldOnline.get(l.storeId) ?? 0;
      const online = Math.min(l.quantity, Math.max(0, Math.floor((onlineRateByWarehouse.get(l.storeId) ?? 0) * onlineDays) - used));
      soldOnline.set(l.storeId, used + online);
      let capacity = -moved;
      rateByStore.forEach((rate, storeId) => {
        if (!warehouseIds.has(storeId)) capacity += Math.max(0, Math.floor(rate * l.daysToExpiry) - (soldNear.get(storeId) ?? 0));
      });
      const sold = Math.min(l.quantity - online, Math.max(0, capacity));
      moved += sold;
      add(l.storeId, l.quantity - online - sold);
    });
  return out;
};
