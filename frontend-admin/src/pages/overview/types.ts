import type { MucCanhBaoItem } from '../../components/khung'

interface RevenueTotals {
  orders: number
  netRevenue: number
  averageOrderValue: number
  cancelRate: number
  grossProfit?: number
  grossMargin?: number
}
export interface RevenueReport {
  from: string
  to: string
  rows: { period: string; orders: number; netRevenue: number }[]
  totals: RevenueTotals
  comparison?: {
    from: string
    to: string
    totals: RevenueTotals
    change: { orders: number | null; netRevenue: number | null; averageOrderValue: number | null; grossProfit?: number | null }
    breakdown?: { totalChange: number; byOrders: number; byAverageOrderValue: number }
  }
}
export interface CategoryShift {
  categoryId: string
  categoryName: string
  revenue: number
  previousRevenue: number
  change: number
  changePercent: number | null
}
export interface TrendsReport {
  heatmap: { weekday: number; hour: number; orders: number; revenue: number }[]
  comparison?: {
    totals: { revenue: number; previousRevenue: number; changePercent: number | null }
    categories: CategoryShift[]
    hourBands: { band: string; revenue: number; previousRevenue: number; change: number; changePercent: number | null }[]
  }
}
export type StockStatus = 'HET_HANG' | 'SAP_THIEU' | 'THUA' | 'KHONG_BAN' | 'ON_DINH' | 'BAN_CHAM'
export interface CoverageItem {
  storeId: string
  storeCode: string
  storeName: string
  storeType: string
  productVariantId: string
  productId?: string
  sku: string
  productName: string
  categoryName: string | null
  soldInWindow: number
  dailyRate: number
  onHand: number
  incomingQty?: number | null
  requestedQty?: number | null
  warehouseOnHand?: number | null
  daysOfCover: number | null
  leadTimeDays: number
  shortageQty: number
  basis: string
  status: StockStatus
  advice?: string | null
}
export interface CoverageReport {
  windowDays: number
  totalItems: number
  summary: { hetHang: number; sapThieu: number; thua: number; banCham: number; khongBan: number; onDinh: number }
  items: CoverageItem[]
}
export interface ReorderItem extends Omit<CoverageItem, 'status' | 'daysOfCover' | 'soldInWindow' | 'categoryName'> {
  leadTimeSource: string
  reorderPoint: number
  slowMover: boolean
  belowReorderPoint: boolean
  belowReorderBy: number
  supplierId?: string | null
  supplierName?: string | null
}
export interface ReorderReport {
  totalSelling: number
  reachedCount: number
  items: ReorderItem[]
}
export interface DeadItem {
  tiedCapital?: number
  storeId: string
  storeName: string
  productVariantId: string
  productId?: string
  sku: string
  productName: string
  onHand: number
  lastSoldDay: string | null
  daysSinceSale: number | null
  urgency: string
}
export interface BatchItem {
  tiedCapital?: number
  batchId: string
  batchNumber: string
  storeId: string
  storeName: string
  productVariantId: string
  productId?: string
  sku: string
  productName: string
  quantity: number
  expiryDay: string
  daysToExpiry: number
  dailyRate: number
  daysToSellOut: number | null
  status: string
  urgency: string
}
export interface DeadStockReport {
  summary: { deadCount: number; nearExpiryBatches: number; expiredBatches: number; urgentBatches: number; tiedCapitalDeadStock?: number; tiedCapitalBatches?: number }
  deadStock: DeadItem[]
  batches: BatchItem[]
}
export interface SeasonalReport {
  month: string
  lastYearMonth: string
  lastYearRevenue: number
  seasonalIndex: number | null
  isPeakMonth: boolean
  forecastRevenue: number | null
  topCategories: { categoryId: string; categoryName: string; lastYearRevenue: number; forecast: number }[]
  proposalStatus: string
  proposalNote: string
  proposals: { basis: string; createWith: { categoryId?: string; categoryName?: string; note?: string } }[]
}
export interface BreakEvenStore {
  storeId: string
  code: string
  name: string
  netRevenue: number
  breakEvenRevenue: number | null
  achievedPercent: number | null
  projectedPercentOfBreakEven: number | null
  requiredPerRemainingDay: number | null
}
export interface BreakEvenReport {
  month: string
  daysInMonth: number
  daysElapsed: number
  daysRemaining: number
  config: { fixedCostPerStoreMonthly: number; fixedCostSource: string; commissionRate: number; commissionSource: string }
  stores: BreakEvenStore[]
  total: Omit<BreakEvenStore, 'storeId' | 'code' | 'name'>
}
export interface HrReport {
  totalEmployees: number
  activeEmployees: number
  onLeaveEmployees: number
  byStore: { name: string; count: number }[]
  attendance: { present: number; late: number; absent: number; lateRatePercent: number }
}
export interface StaffKpi {
  rows: { employeeId: string; fullName: string; orders: number; netRevenue: number; commission: number; averageOrderValue: number }[]
}
export interface CashOutflow {
  supplierDebt: {
    balance: number
    overdue: number
    overdueSuppliers: number
    dueInHorizon: number
    suppliers: { supplierId: string; supplierName: string; balance: number; overdue: number; nextDueDay: string | null }[]
  } | null
  payroll: { activeEmployees: number; monthlySalary: number }
  pendingCommission: number
  totalOutflow: number
}
export interface DashboardDay {
  date?: string
  revenue: number
  orders: number
  averageOrderValue: number
  placedOrders: number
  cancelledOrders: number
  newCustomers: number
}
export interface DashboardReport {
  date: string
  reportingDay?: { isFinal: boolean; notice?: string | null }
  previousDay?: DashboardDay & { date: string; comparison?: { change: Record<string, number | null> } }
  today: DashboardDay & { target?: { usualDayRevenue?: number | null; usualDayLabel?: string } }
  comparison?: { cutoffTime: string; change: Record<string, number | null>; sameWeekdayLastWeek: { newCustomers: number } | null }
  alerts?: MucCanhBaoItem[]
}
export interface ProductsReport {
  bestSellers: { productVariantId: string; productId?: string; sku: string; productName: string; quantity: number; revenue: number; cost?: number; grossProfit?: number }[]
}
export interface PromotionRow {
  id: string
  name: string
  startDate: string
  endDate: string
  isActive: boolean
}
export interface PromotionStats {
  promotionId: string
  name: string
  period: { from: string; to: string; days: number }
  orderCount: number
  discountTotal: number
  periodGrossProfit?: number
  baselineGrossProfit?: number
  incrementalGrossProfit?: number
  roi?: number | null
}
