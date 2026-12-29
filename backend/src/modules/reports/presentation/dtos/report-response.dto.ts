import { ApiProperty } from '@nestjs/swagger';

// Các mảng lồng nhau (rows, items, series) mô tả ở mức khóa chính; chi tiết từng dòng theo use case tương ứng.
export class DashboardTodayDto {
  @ApiProperty({ example: 15400000, description: 'Doanh thu thuần hôm nay (VND)' })
  revenue: number;

  @ApiProperty({ example: 42 })
  orders: number;

  @ApiProperty({ example: 366666 })
  averageOrderValue: number;

  @ApiProperty({ example: 5, description: 'Khách có đơn đầu tiên (không hủy) hôm nay tại cửa hàng trong phạm vi' })
  newCustomers: number;

  @ApiProperty({ example: 50, description: 'Đơn đã đặt hôm nay, gồm cả đang xử lý, không tính đơn hủy' })
  placedOrders: number;

  @ApiProperty({ example: 2 })
  cancelledOrders: number;

  @ApiProperty({ example: false, required: false, description: 'true khi đã qua giờ chốt 20:30, số liệu hôm nay là cuối cùng' })
  isFinal?: boolean;

  @ApiProperty({ type: Object, required: false, description: 'Mốc đạt theo hòa vốn ngày và chỉ tiêu ngày' })
  target?: object;
}

export class DutyTasksResponseDto {
  @ApiProperty({ enum: ['ADMIN', 'MANAGER', 'WAREHOUSE', 'ACCOUNTANT'], nullable: true })
  duty: string | null;

  @ApiProperty({
    type: [Object],
    example: [{ code: 'STORE_SHORTAGE', level: 'CHU_Y', count: 3, inProgress: 1, label: 'Mã sắp hết, cần xin hàng', detail: '…', items: [] }],
    description: 'Mỗi việc có link (trang đã lọc) hoặc items (danh sách mở tại chỗ); inProgress = số đã có người xử lý',
  })
  tasks: object[];

  @ApiProperty({
    type: [Object],
    example: [{ storeId: '…', storeName: 'GlowUp Cầu Giấy', isWarehouse: false, shortage: 12, urgentBatches: 6, pendingOrders: 0, displayed: 650, expiringSoon: 1, lateOrders: 0 }],
    description: 'Chỉ có khi duty = ADMIN',
  })
  stores: object[];
}

export class DashboardResponseDto {
  @ApiProperty({ example: '2026-11-09', description: 'Hôm nay theo giờ Việt Nam' })
  date: string;

  @ApiProperty({
    type: Object,
    example: {
      closingTime: '20:30',
      isFinal: false,
      minutesToClose: 300,
      notice: 'Chưa phải số liệu cuối cùng — còn 5 giờ 0 phút nữa (20:30) mới có thống kê đầy đủ của hôm nay.',
    },
    description:
      'Giờ chốt số liệu hôm nay (giả định G12). Trước 20:30 isFinal = false và notice báo còn bao lâu; từ 20:30 isFinal = true, notice = null',
  })
  reportingDay: object;

  @ApiProperty({
    type: Object,
    description:
      'Trọn ngày hôm qua (giờ VN), là số liệu cuối cùng: revenue, orders, averageOrderValue, placedOrders, cancelledOrders, newCustomers, ' +
      'kèm comparison so với cùng thứ tuần trước và trung bình 4 cùng thứ trước (cũng trọn ngày)',
  })
  previousDay: object;

  @ApiProperty({
    type: DashboardTodayDto,
    description:
      'Hôm nay tính tới giờ hiện tại, kèm isFinal và target { usualDayRevenue, remainingToUsual, usualDayLabel, explanation, dailyTarget?, remainingToTarget?, dailyBreakEven?, achievedPercent?, remainingToBreakEven? }. ' +
      'dailyBreakEven = tổng hòa vốn tháng (F6, cấu hình settings.report_config, mặc định G5) của các cửa hàng trong phạm vi người xem ÷ số ngày của tháng; ' +
      'chỉ trả cho người có quyền REPORT_REVENUE (Admin, Kế toán) vì hòa vốn suy ngược được biên lãi; người khác (Quản lý cửa hàng) không có 3 trường dailyBreakEven, achievedPercent, remainingToBreakEven (bỏ hẳn, không null). ' +
      'usualDayRevenue = trung bình 4 cùng thứ trước trọn ngày. dailyTarget = chỉ tiêu tháng ÷ số ngày, trả cho mọi người xem khi có cấu hình chỉ tiêu. ' +
      'explanation là một câu so với mức thường và (nếu có quyền) hòa vốn ngày. Dashboard không bao giờ trả biên gộp hay giá vốn',
  })
  today: DashboardTodayDto;

  @ApiProperty({
    type: Object,
    description:
      'Mốc so của hôm nay, cùng khung giờ: cutoffTime (HH:mm giờ VN), sameWeekdayLastWeek, averageOfLast4SameWeekdays và change (% thay đổi); chỉ là số liệu, không kết luận',
  })
  comparison: object;

  @ApiProperty({ type: Object, description: 'Khối meta: layer, formulas, assumptions, comparedTo' })
  meta: object;

  @ApiProperty({ type: [Object], description: 'Doanh thu 7 ngày gần nhất: date, orders, revenue' })
  last7Days: object[];

  @ApiProperty({ type: [Object], description: 'Top sản phẩm bán chạy; cost chỉ có khi người xem có REPORT_REVENUE' })
  topProducts: object[];

  @ApiProperty({ type: [Object], description: 'Tỷ trọng doanh thu theo kênh (POS, ONLINE)' })
  channelShare: object[];

  @ApiProperty({
    type: [Object],
    description:
      'Việc cần xử lý, gấp xếp trước: { code, level: GAP | CHU_Y, count, label, link (trang FE xem chi tiết), detail }. ' +
      'Chỉ gồm nhóm người xem có quyền và trong phạm vi cửa hàng của họ; count = 0 vẫn có mặt để giao diện gom thành dòng "Không có". ' +
      'Nợ nhà cung cấp quá hạn chỉ cho người có REPORT_REVENUE',
  })
  alerts: object[];

  @ApiProperty({ example: 3, description: 'Số đơn đang chờ xử lý' })
  pendingOrders: number;

  @ApiProperty({ type: [Object], description: 'Biến thể tồn kho thấp dưới ngưỡng' })
  lowStockVariants: object[];
}

export class RevenueTotalsDto {
  @ApiProperty({ example: 42 })
  orders: number;

  @ApiProperty({ example: 15400000 })
  revenue: number;

  @ApiProperty({ example: 366666 })
  averageOrderValue: number;
}

export class RevenueReportResponseDto {
  @ApiProperty({ type: [Object], description: 'Dòng doanh thu theo kỳ (cấu trúc RevenueRow)' })
  rows: object[];

  @ApiProperty({ type: RevenueTotalsDto, description: 'Tổng hợp kỳ hiện tại, cộng thêm số liệu kết quả đơn' })
  totals: RevenueTotalsDto & Record<string, unknown>;

  @ApiProperty({ required: false, type: Object, description: 'Có khi truyền tham số so sánh kỳ trước / cùng kỳ năm trước' })
  comparison?: object;
}

export class ProductReportResponseDto {
  @ApiProperty({ example: '2026-11-01' })
  from: string;

  @ApiProperty({ example: '2026-11-09' })
  to: string;

  @ApiProperty({ type: [Object], description: 'Sản phẩm bán chạy: productId, productVariantId, sku, productName, quantity, revenue; cost và grossProfit chỉ có khi người xem có REPORT_REVENUE' })
  bestSellers: object[];

  @ApiProperty({ type: [Object], description: 'Sản phẩm bán chậm: productId, productVariantId, sku, productName, stock, lastSoldAt' })
  slowMovers: object[];

  @ApiProperty({ example: 60, description: 'Ngưỡng ngày để xác định bán chậm' })
  slowMoverDays: number;

  @ApiProperty({ type: [Object], description: 'Doanh thu theo danh mục' })
  byCategory: object[];
}

export class BundleReportResponseDto {
  @ApiProperty({ example: '2026-11-01' })
  from: string;

  @ApiProperty({ example: '2026-11-28' })
  to: string;

  @ApiProperty({ type: [Object], description: 'Mỗi combo: bundlesSold, revenue; cost, grossProfit, grossMargin (%) chỉ có khi người xem có REPORT_REVENUE' })
  bundles: object[];

  @ApiProperty({ type: Object })
  totals: object;

  @ApiProperty({ type: Object, description: 'Định nghĩa doanh thu và giá vốn đang dùng' })
  meta: object;

  @ApiProperty()
  explanation: string;
}

export class StaffKpiResponseDto {
  @ApiProperty({ example: '2026-11-01' })
  from: string;

  @ApiProperty({ example: '2026-11-09' })
  to: string;

  @ApiProperty({ type: [Object], description: 'KPI từng nhân viên (cấu trúc StaffRow)' })
  rows: object[];
}

export class RfmReportResponseDto {
  @ApiProperty({ example: '2025-11-09' })
  windowFrom: string;

  @ApiProperty({ example: '2026-11-09' })
  windowTo: string;

  @ApiProperty({ example: 320 })
  totalCustomers: number;

  @ApiProperty({ type: [Object], description: 'Thống kê theo phân khúc RFM' })
  segments: object[];

  @ApiProperty({ type: [Object], description: 'Danh sách khách (đã lọc theo phân khúc, giới hạn số dòng)' })
  customers: object[];
}

export class CustomerSegmentsResponseDto {
  @ApiProperty({ example: '2025-11-09' })
  windowFrom: string;

  @ApiProperty({ example: '2026-11-09' })
  windowTo: string;

  @ApiProperty({ example: 320 })
  totalCustomers: number;

  @ApiProperty({ type: [Object], description: 'Thống kê theo phân khúc RFM' })
  segments: object[];
}

export class TrendsResponseDto {
  @ApiProperty({ enum: ['day', 'month'], example: 'day' })
  granularity: string;

  @ApiProperty({ example: '2026-11-01' })
  from: string;

  @ApiProperty({ example: '2026-11-09' })
  to: string;

  @ApiProperty({ type: [Object], description: 'Chuỗi doanh thu theo kỳ' })
  revenueSeries: object[];

  @ApiProperty({ type: [Object], description: 'Danh mục được so sánh' })
  categories: object[];

  @ApiProperty({ type: [Object], description: 'Chuỗi doanh thu theo từng danh mục' })
  categorySeries: object[];

  @ApiProperty({ type: [Object], description: 'Ma trận nhiệt (cấu trúc HeatmapRow)' })
  heatmap: object[];

  @ApiProperty({
    required: false,
    type: Object,
    description:
      'Có khi truyền compare: thay đổi theo danh mục (categories) và khung giờ 2 tiếng (hourBands) so kỳ trước, kèm explanation chỉ ra lệch tập trung ở đâu',
  })
  comparison?: object;

  @ApiProperty({ type: Object, description: 'Khối meta: layer, formulas, assumptions, comparedTo' })
  meta: object;
}

export class ForecastResponseDto {
  @ApiProperty({ enum: ['sma', 'linear'], example: 'linear' })
  method: string;

  @ApiProperty({ example: 'Hồi quy tuyến tính' })
  methodLabel: string;

  @ApiProperty({ example: 95 })
  confidenceLevel: number;

  @ApiProperty({ type: [Object], description: 'Doanh thu lịch sử theo tháng' })
  history: object[];

  @ApiProperty({ type: [Object], description: 'Điểm dự báo theo tháng (cấu trúc ForecastPoint)' })
  forecast: object[];
}

export class HrReportResponseDto {
  @ApiProperty({ example: '2026-11-01' })
  from: string;

  @ApiProperty({ example: '2026-11-09' })
  to: string;

  @ApiProperty({ example: 25 })
  totalEmployees: number;

  @ApiProperty({ example: 22 })
  activeEmployees: number;

  @ApiProperty({ example: 1 })
  onLeaveEmployees: number;

  @ApiProperty({ example: 2 })
  resignedEmployees: number;

  @ApiProperty({ example: 8, description: 'Tỷ lệ nghỉ việc (phần trăm)' })
  resignationRatePercent: number;

  @ApiProperty({ type: [Object], description: 'Thống kê nhân sự theo phòng ban' })
  byDepartment: object[];

  @ApiProperty({ type: [Object], description: 'Thống kê nhân sự theo cửa hàng' })
  byStore: object[];

  @ApiProperty({ type: Object, description: 'Tổng hợp chấm công' })
  attendance: object;

  @ApiProperty({ type: [Object], description: 'KPI nhân viên' })
  staffKpi: object[];
}

export class StoreResponseDto {
  @ApiProperty({ example: 'f1a2b3c4-0000-4000-8000-000000000001' })
  id: string;

  @ApiProperty({ example: 'STORE-01' })
  code: string;

  @ApiProperty({ example: 'GlowUp Nguyễn Văn Linh' })
  name: string;

  @ApiProperty({ enum: ['STORE', 'WAREHOUSE', 'ONLINE', 'STORE_ONLINE'], example: 'STORE' })
  type: string;

  @ApiProperty({ example: true })
  isActive: boolean;
}

export class BreakEvenResponseDto {
  @ApiProperty({ example: '2026-11' })
  month: string;

  @ApiProperty({ example: '2026-11-20', description: 'Ngày tính (giờ VN)' })
  asOf: string;

  @ApiProperty({ example: 30 })
  daysInMonth: number;

  @ApiProperty({ example: 20, description: 'Số ngày đã qua của tháng, gồm hôm nay' })
  daysElapsed: number;

  @ApiProperty({ example: 10 })
  daysRemaining: number;

  @ApiProperty({
    type: Object,
    description: 'Cấu hình dùng để tính: chi phí cố định mỗi cửa hàng mỗi tháng, tỷ lệ hoa hồng và nguồn (settings hoặc mac_dinh = giả định G5)',
  })
  config: object;

  @ApiProperty({
    type: [Object],
    description:
      'Mỗi cửa hàng một dòng: netRevenue, grossMargin, fixedCost, breakEvenRevenue (F6), achievedPercent, requiredPerRemainingDay, projectedRevenue, projectedPercentOfBreakEven, target, targetAchievedPercent, explanation',
  })
  stores: object[];

  @ApiProperty({ type: Object, description: 'Tổng các cửa hàng trong danh sách, cùng cấu trúc một dòng cửa hàng' })
  total: object;

  @ApiProperty({ type: Object, description: 'Khối meta: layer, formulas, assumptions' })
  meta: object;
}
