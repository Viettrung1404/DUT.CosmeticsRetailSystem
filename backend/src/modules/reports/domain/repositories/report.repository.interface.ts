export const REPORT_REPOSITORY = Symbol('IReportRepository');

export interface ReportFilter {
  from: Date;
  to: Date;
  // undefined = mọi cửa hàng (phạm vi ALL)
  storeIds?: string[];
  // Phạm vi SELF: chỉ đơn do chính nhân viên này bán
  employeeId?: string;
  // Lọc theo danh mục (gồm cả danh mục con); chỉ áp cho báo cáo theo dòng hàng
  categoryId?: string;
}

export interface RevenueRow {
  period: string;
  orders: number;
  revenue: number;
  discount: number;
  shipping: number;
  cost: number;
  returns: number;
  returnedCost: number;
}

export interface OrderOutcomeRow {
  period: string;
  placed: number;
  cancelled: number;
}

export interface ChannelRow {
  channel: string;
  orders: number;
  revenue: number;
}

export interface ProductSalesRow {
  productId: string;
  productVariantId: string;
  sku: string;
  productName: string;
  quantity: number;
  revenue: number;
  cost: number;
}

export interface BundleSalesRow {
  bundleId: string;
  code: string;
  name: string;
  bundlesSold: number;
  revenue: number;
  cost: number;
}

export interface SlowMoverRow {
  productId: string;
  productVariantId: string;
  sku: string;
  productName: string;
  stock: number;
  lastSoldAt: Date | null;
}

export interface StaffRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  orders: number;
  revenue: number;
  returns: number;
  commission: number;
}

export interface CustomerActivityRow {
  customerId: string;
  fullName: string | null;
  lastPurchaseAt: Date;
  frequency: number;
  monetary: number;
}

export interface CategoryRevenueRow {
  categoryId: string;
  categoryName: string;
  quantity: number;
  revenue: number;
}

export interface CategorySeriesRow {
  period: string;
  categoryId: string;
  categoryName: string;
  revenue: number;
}

export interface HeatmapRow {
  // 0 = Thứ Hai ... 6 = Chủ Nhật, giờ theo giờ VN
  weekday: number;
  hour: number;
  orders: number;
  revenue: number;
}

export interface HrSummaryRow {
  byStatus: { status: string; count: number }[];
  byDepartment: { name: string; count: number }[];
  byStore: { name: string; count: number }[];
  attendance: { status: string | null; count: number }[];
}

export interface StoreRow {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
}

export interface StockRow {
  productId: string;
  storeId: string;
  storeCode: string;
  storeName: string;
  storeType: string;
  productVariantId: string;
  sku: string;
  productName: string;
  categoryId: string;
  categoryName: string;
  costPrice: number;
  onHand: number;
  // Cửa hàng bán lẻ: số bán; kho tổng: số xuất chuyển kho đi trong kỳ
  soldQty: number;
  // Cửa hàng bán lẻ: số bán trong 90 ngày, dùng định mức tối thiểu
  soldQty90?: number;
  // Kho tổng: số bán online xuất thẳng từ kho trong kỳ
  onlineQty?: number;
  soldRevenue: number;
  // NCC của đơn nhập gần nhất có mã này
  supplierId: string | null;
}

export interface IncomingRow {
  storeId: string;
  productVariantId: string;
  quantity: number;
}

export interface SupplierRef {
  supplierId: string;
  supplierName: string;
}

export interface SupplierLeadTimeRow {
  supplierId: string;
  supplierName: string;
  avgDays: number;
  samples: number;
}

export interface DeadStockRow {
  productId: string;
  storeId: string;
  storeCode: string;
  storeName: string;
  productVariantId: string;
  sku: string;
  productName: string;
  onHand: number;
  costPrice: number;
  lastSoldAt: Date | null;
}

export interface ClearancePromotionRow {
  id: string;
  name: string;
  type: string;
  startDate: Date;
  endDate: Date;
  isActive: boolean;
}

// Một mã hàng bán trong đợt thanh lý: số bán, doanh thu thuần, giá vốn (đã trừ hàng trả) và phần còn tồn
export interface ClearanceVariantRow {
  productVariantId: string;
  sku: string;
  productName: string;
  units: number;
  netRevenue: number;
  cost: number;
  remainingUnits: number;
  remainingCost: number;
}

export interface ExpiringBatchRow {
  productId: string;
  batchId: string;
  batchNumber: string;
  storeId: string;
  storeCode: string;
  storeName: string;
  productVariantId: string;
  sku: string;
  productName: string;
  quantity: number;
  expiryDay: string;
  costPrice: number;
}

export interface SupplierReceiptRow {
  supplierId: string;
  supplierName: string;
  receivedDay: string;
  amount: number;
}

export interface PayrollRow {
  activeEmployees: number;
  monthlySalary: number;
  pendingCommission: number;
}

export interface CoPurchaseData {
  totalOrders: number;
  productOrders: { productId: string; orders: number }[];
  pairs: { aId: string; aName: string; bId: string; bName: string; orders: number }[];
}

export interface CustomerGroupRow {
  customerId: string;
  frequency: number;
  tierId: string | null;
  tierName: string | null;
  isMember: boolean;
}

export interface IReportRepository {
  // Doanh thu ghi nhận: POS lúc bán, online lúc COMPLETED; hàng trả trừ vào ngày hoàn tất trả hàng
  revenueSeries(filter: ReportFilter, granularity: 'day' | 'month'): Promise<RevenueRow[]>;
  // Đơn tạo trong kỳ và số đơn đã hủy, dùng tính tỷ lệ hủy
  orderOutcomes(filter: ReportFilter, granularity: 'day' | 'month'): Promise<OrderOutcomeRow[]>;
  revenueByChannel(filter: ReportFilter): Promise<ChannelRow[]>;
  productSales(filter: ReportFilter, limit: number): Promise<ProductSalesRow[]>;
  // Bán combo trong kỳ, tính trên các dòng bóc tách có bundle_id
  bundleSales(filter: ReportFilter): Promise<BundleSalesRow[]>;
  slowMovers(
    storeIds: string[] | undefined,
    since: Date,
    limit: number,
    categoryId?: string,
  ): Promise<SlowMoverRow[]>;
  staffPerformance(filter: ReportFilter): Promise<StaffRow[]>;
  customerActivity(filter: ReportFilter): Promise<CustomerActivityRow[]>;
  lowStockCount(storeIds: string[] | undefined): Promise<number>;
  // Khách có đơn (không hủy) đầu tiên rơi vào [from, to) tại cửa hàng trong storeIds (undefined = mọi cửa hàng)
  newCustomers(from: Date, to: Date, storeIds: string[] | undefined): Promise<number>;
  pendingOrders(storeIds: string[] | undefined): Promise<number>;
  alertCounts(storeIds: string[] | undefined, now: Date, todayStart: Date, wants: AlertWants): Promise<AlertCounts>;
  categoryRevenue(filter: ReportFilter): Promise<CategoryRevenueRow[]>;
  categorySeries(filter: ReportFilter, granularity: 'day' | 'month'): Promise<CategorySeriesRow[]>;
  salesHeatmap(filter: ReportFilter): Promise<HeatmapRow[]>;
  // undefined = mọi cửa hàng; mảng rỗng = không cửa hàng nào
  listStores(storeIds: string[] | undefined): Promise<StoreRow[]>;
  // Giá trị JSON của settings.report_config (chi phí cố định, hoa hồng, chỉ tiêu); null khi chưa có
  reportConfig(): Promise<unknown | null>;
  // Mỗi (cửa hàng bán lẻ, mã hàng) có tồn hoặc có bán trong [from, to): tồn, số bán, doanh thu dòng, giá vốn, NCC gần nhất
  stockRows(storeIds: string[] | undefined, from: Date, to: Date, categoryId?: string): Promise<StockRow[]>;
  // Số mã đang bày ở mỗi nơi: có bán trong [from, to); kho tổng tính cả phiếu chuyển đi
  displayedCounts(from: Date, to: Date): Promise<Map<string, number>>;
  // Tổng số bán toàn chuỗi theo mã trong [from, to): xấp xỉ tốc độ xuất của kho tổng khi chưa có phiếu chuyển kho
  chainSalesByVariant(from: Date, to: Date): Promise<Map<string, number>>;
  // Trung bình số ngày từ gửi đến nhận của phiếu chuyển kho tổng → cửa hàng đã nhận; null khi chưa có
  transferLeadTimeDays(): Promise<number | null>;
  // Hàng đang về: phần chưa nhận của đơn mua đã gửi NCC + phiếu chuyển đã xuất kho, chưa nhận
  incomingQuantities(storeIds: string[] | undefined): Promise<IncomingRow[]>;
  // Đã xin nhưng chưa rời kho: phiếu chuyển REQUESTED/APPROVED tới cửa hàng, đơn mua DRAFT tới kho tổng
  requestedQuantities(storeIds: string[] | undefined): Promise<IncomingRow[]>;
  roleNameOf(userId: string): Promise<string | null>;
  dutyCounts(storeIds: string[] | undefined, userId: string, marks: DutyMarks): Promise<DutyCounts>;
  // Đơn mua NCC đã xác nhận, tới ngày hẹn mà chưa nhận đủ
  latePurchaseOrders(storeIds: string[] | undefined, today: string): Promise<LatePurchaseOrderRow[]>;
  // productId nêu đích danh trong khuyến mãi đang chạy
  productsOnPromotion(now: Date): Promise<Set<string>>;
  pendingByStore(lateBefore: Date): Promise<{ storeId: string; total: number; late: number }[]>;
  // Tổng tồn theo mã ở mọi kho tổng, không theo phạm vi người xem
  warehouseOnHand(): Promise<Map<string, number>>;
  // NCC của lần nhận hàng gần nhất theo mã
  lastReceiptSuppliers(): Promise<Map<string, SupplierRef>>;
  // Trung bình số ngày từ duyệt đơn nhập đến nhận hàng theo từng NCC
  supplierLeadTimes(): Promise<SupplierLeadTimeRow[]>;
  // Mã còn tồn ở cửa hàng bán lẻ mà chưa bán từ mốc `since` (hoặc chưa bán bao giờ)
  deadStockRows(storeIds: string[] | undefined, since: Date, categoryId?: string): Promise<DeadStockRow[]>;
  // Khuyến mãi theo id; id không tồn tại thì không có dòng
  clearancePromotions(ids: string[]): Promise<ClearancePromotionRow[]>;
  // Các mã bán theo khuyến mãi trong [from, to) + tồn còn lại (cửa hàng bán lẻ) của chính các mã đó
  clearanceSales(
    promotionId: string,
    from: Date,
    to: Date,
    storeIds: string[] | undefined,
    employeeId?: string,
  ): Promise<ClearanceVariantRow[]>;
  // Lô còn hàng, đang dùng, hạn dùng trước ngày beforeDay (YYYY-MM-DD) ở cửa hàng bán lẻ
  expiringBatches(storeIds: string[] | undefined, beforeDay: string, categoryId?: string): Promise<ExpiringBatchRow[]>;
  // Phiếu nhận hàng (giá trị theo hóa đơn nếu có) và tổng đã trả hoàn tất theo NCC
  supplierReceipts(): Promise<SupplierReceiptRow[]>;
  supplierPaidTotals(): Promise<{ supplierId: string; amount: number }[]>;
  // Lương cố định tháng của NV đang làm + hoa hồng chưa chi, theo cửa hàng của nhân viên
  payrollSummary(storeIds: string[] | undefined): Promise<PayrollRow>;
  coPurchase(filter: ReportFilter, minOrders: number, limit: number): Promise<CoPurchaseData>;
  customerGroups(filter: ReportFilter): Promise<CustomerGroupRow[]>;
  // fromDay/toDay dạng YYYY-MM-DD, toDay là ngày không tính
  hrSummary(storeIds: string[] | undefined, fromDay: string, toDay: string): Promise<HrSummaryRow>;
}

export interface DutyMarks {
  today: string;
  ordersLateBefore: Date;
  sessionsLateBefore: Date;
}

export interface DutyCounts {
  pending: number;
  pendingLate: number;
  expiredBatches: number;
  transfersToReceive: number;
  transfersToApprove: number;
  transfersToShip: number;
  sessionsToReconcile: number;
  sessionsEscalated: number;
  purchaseOrdersToApprove: number;
}

export interface LatePurchaseOrderRow {
  id: string;
  poNumber: string;
  supplierName: string;
  expectedDay: string;
  waiting: number;
}

export interface AlertWants {
  orders: boolean;
  transfers: boolean;
  purchaseOrders: boolean;
  posSessions: boolean;
}

// Mỗi số là 0 khi nhóm tương ứng không được yêu cầu (wants = false)
export interface AlertCounts {
  pendingOver24h: number;
  pendingUnder24h: number;
  transfersToProcess: number;
  transfersToReceive: number;
  purchaseOrdersAwaiting: number;
  posSessionsOpen: number;
  posSessionsStale: number;
}
