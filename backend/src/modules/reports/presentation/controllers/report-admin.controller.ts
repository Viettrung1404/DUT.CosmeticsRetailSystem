import { Controller, Get, Query, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiOkResponse,
} from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '@core/decorators/current-user.decorator';
import { RawResponse } from '@core/decorators/raw-response.decorator';
import { RequireAnyPermission, RequirePermissions } from '@core/decorators/require-permissions.decorator';
import { ReportClock } from '../../application/services/report-clock.service';
import { ExportReportUseCase } from '../../application/use-cases/export-report.use-case';
import { GetAbcReportUseCase } from '../../application/use-cases/get-abc-report.use-case';
import { GetCashOutflowUseCase } from '../../application/use-cases/get-cash-outflow.use-case';
import { GetClearanceUseCase } from '../../application/use-cases/get-clearance.use-case';
import { GetCoPurchaseUseCase } from '../../application/use-cases/get-co-purchase.use-case';
import { GetDeadStockUseCase } from '../../application/use-cases/get-dead-stock.use-case';
import { GetInventoryCapitalUseCase } from '../../application/use-cases/get-inventory-capital.use-case';
import { GetReorderPointsUseCase } from '../../application/use-cases/get-reorder-points.use-case';
import { GetRepurchaseUseCase } from '../../application/use-cases/get-repurchase.use-case';
import { GetSeasonalForecastUseCase } from '../../application/use-cases/get-seasonal-forecast.use-case';
import { GetStockCoverageUseCase } from '../../application/use-cases/get-stock-coverage.use-case';
import { GetBundleReportUseCase } from '../../application/use-cases/get-bundle-report.use-case';
import { GetCustomerSegmentsUseCase } from '../../application/use-cases/get-customer-segments.use-case';
import { GetBreakEvenUseCase } from '../../application/use-cases/get-break-even.use-case';
import { GetDashboardUseCase } from '../../application/use-cases/get-dashboard.use-case';
import { GetDutyTasksUseCase } from '../../application/use-cases/get-duty-tasks.use-case';
import { GetForecastUseCase } from '../../application/use-cases/get-forecast.use-case';
import { GetHrReportUseCase } from '../../application/use-cases/get-hr-report.use-case';
import { GetProductReportUseCase } from '../../application/use-cases/get-product-report.use-case';
import { GetRevenueReportUseCase } from '../../application/use-cases/get-revenue-report.use-case';
import { GetRfmReportUseCase } from '../../application/use-cases/get-rfm-report.use-case';
import { GetStaffKpiUseCase } from '../../application/use-cases/get-staff-kpi.use-case';
import { ListStoresUseCase } from '../../application/use-cases/list-stores.use-case';
import { GetTrendsUseCase } from '../../application/use-cases/get-trends.use-case';
import {
  BreakEvenQueryDto,
  CashOutflowQueryDto,
  ClearanceQueryDto,
  CoPurchaseQueryDto,
  DeadStockQueryDto,
  ExportReportQueryDto,
  ForecastQueryDto,
  HrReportQueryDto,
  ProductReportQueryDto,
  ReorderPointsQueryDto,
  ReportRangeQueryDto,
  RevenueReportQueryDto,
  RfmQueryDto,
  SeasonalForecastQueryDto,
  StockCoverageQueryDto,
  StockQueryDto,
  StoreListQueryDto,
  StoreQueryDto,
  TrendsQueryDto,
} from '../dtos/report-request.dto';
import { DashboardResponseDto, DutyTasksResponseDto } from '../dtos/report-response.dto';
import { RevenueReportResponseDto } from '../dtos/report-response.dto';
import { ProductReportResponseDto } from '../dtos/report-response.dto';
import { BundleReportResponseDto } from '../dtos/report-response.dto';
import { StaffKpiResponseDto } from '../dtos/report-response.dto';
import { RfmReportResponseDto } from '../dtos/report-response.dto';
import { CustomerSegmentsResponseDto } from '../dtos/report-response.dto';
import { TrendsResponseDto } from '../dtos/report-response.dto';
import { ForecastResponseDto } from '../dtos/report-response.dto';
import { HrReportResponseDto } from '../dtos/report-response.dto';
import { StoreResponseDto } from '../dtos/report-response.dto';
import { BreakEvenResponseDto } from '../dtos/report-response.dto';

@ApiTags('Admin - Reports (Thành Lập)')
@ApiBearerAuth('JWT-auth')
@Controller('admin')
export class ReportAdminController {
  constructor(
    private readonly dashboard: GetDashboardUseCase,
    private readonly dutyTasks: GetDutyTasksUseCase,
    private readonly revenue: GetRevenueReportUseCase,
    private readonly products: GetProductReportUseCase,
    private readonly bundles: GetBundleReportUseCase,
    private readonly staffKpi: GetStaffKpiUseCase,
    private readonly exporter: ExportReportUseCase,
    private readonly rfm: GetRfmReportUseCase,
    private readonly segments: GetCustomerSegmentsUseCase,
    private readonly trends: GetTrendsUseCase,
    private readonly forecast: GetForecastUseCase,
    private readonly hr: GetHrReportUseCase,
    private readonly storeList: ListStoresUseCase,
    private readonly breakEven: GetBreakEvenUseCase,
    private readonly stockCoverage: GetStockCoverageUseCase,
    private readonly reorderPoints: GetReorderPointsUseCase,
    private readonly abc: GetAbcReportUseCase,
    private readonly inventoryCapital: GetInventoryCapitalUseCase,
    private readonly deadStock: GetDeadStockUseCase,
    private readonly clearance: GetClearanceUseCase,
    private readonly cashOutflow: GetCashOutflowUseCase,
    private readonly coPurchase: GetCoPurchaseUseCase,
    private readonly seasonalForecast: GetSeasonalForecastUseCase,
    private readonly repurchase: GetRepurchaseUseCase,
    private readonly clock: ReportClock,
  ) {}

  private async run<T extends object>(job: (now: Date) => Promise<T>) {
    const now = this.clock.now();
    const result = await job(now);
    const meta = (result as { meta?: object }).meta ?? {};
    return { ...result, meta: { ...meta, now: now.toISOString() } };
  }

  @Get('stores')
  @RequireAnyPermission(
    'REPORT_VIEW_BASIC',
    'REPORT_REVENUE',
    'REPORT_STAFF_PERF',
    'REPORT_FORECAST',
    'INVENTORY_VIEW',
    'ORDER_POS_CREATE',
    'EMPLOYEE_VIEW',
  )
  @ApiOperation({ summary: 'Admin - Danh sách cửa hàng trong phạm vi dữ liệu của người xem, dùng cho ô chọn và bộ lọc' })
  @ApiOkResponse({ type: [StoreResponseDto] })
  getStores(@CurrentUser('userId') userId: string, @Query() query: StoreListQueryDto) {
    return this.storeList.execute(userId, query);
  }

  @Get('dashboard')
  @RequirePermissions('REPORT_VIEW_BASIC')
  @ApiOperation({ summary: 'Admin - Dashboard: trọn ngày hôm qua, hôm nay tới giờ hiện tại và mốc hòa vốn ngày, 7 ngày, top 5 sản phẩm, tỷ lệ kênh, đơn chờ, tồn thấp' })
  @ApiOkResponse({ type: DashboardResponseDto })
  getDashboard(@CurrentUser('userId') userId: string) {
    return this.run((now) => this.dashboard.execute(userId, now));
  }

  @Get('dashboard/tasks')
  @RequireAnyPermission('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  @ApiOperation({
    summary: 'Admin - Việc phải làm của người đang đăng nhập, chia theo vai trò (không trả doanh thu)',
    description:
      'Quản lý, NV kho, kế toán nhận việc mình xử lý được ở nơi phụ trách; Admin chỉ nhận việc vượt khả năng một cửa hàng, kèm stores: tình hình từng nơi. ' +
      'Vai trò khác nhận duty = null, tasks rỗng.',
  })
  @ApiOkResponse({ type: DutyTasksResponseDto })
  getDutyTasks(@CurrentUser('userId') userId: string) {
    return this.run((now) => this.dutyTasks.execute(userId, now));
  }

  @Get('reports/revenue')
  @RequireAnyPermission('REPORT_REVENUE', 'REPORT_VIEW_BASIC')
  @ApiOperation({ summary: 'Admin - Báo cáo doanh thu theo ngày/tuần/tháng: giảm giá, phí ship; giá vốn và lợi nhuận gộp chỉ trả cho người có REPORT_REVENUE' })
  @ApiOkResponse({ type: RevenueReportResponseDto })
  getRevenue(@CurrentUser('userId') userId: string, @Query() query: RevenueReportQueryDto) {
    return this.run((now) => this.revenue.execute(userId, query, now));
  }

  @Get('reports/break-even')
  @RequirePermissions('REPORT_REVENUE')
  @ApiOperation({
    summary: 'Admin - Hòa vốn tháng theo cửa hàng: doanh thu từ đầu tháng, điểm hòa vốn, % đạt, cần bán mỗi ngày còn lại',
    description:
      'Hòa vốn = chi phí cố định / (biên gộp - tỷ lệ hoa hồng) (F6). Chi phí cố định, hoa hồng và chỉ tiêu tháng đọc từ settings key report_config ' +
      '({ fixedCostPerStoreMonthly, commissionRate, monthlyTargets: { "YYYY-MM": { "<id hoặc mã cửa hàng>": số tiền } } }); thiếu thì dùng giả định G5 (75.500.000đ, 2%). ' +
      'Không ghi dữ liệu. Biên gộp lấy từ tháng đang xem; cửa hàng chưa có doanh thu thì dùng biên tháng trước (marginSource).',
  })
  @ApiOkResponse({ type: BreakEvenResponseDto })
  getBreakEven(@CurrentUser('userId') userId: string, @Query() query: BreakEvenQueryDto) {
    return this.run((now) => this.breakEven.execute(userId, query, now));
  }

  @Get('reports/products')
  @RequirePermissions('REPORT_VIEW_BASIC')
  @ApiOperation({ summary: 'Admin - Sản phẩm bán chạy và bán chậm (còn tồn, không bán 30 ngày); giá vốn, lãi gộp chỉ trả cho người có REPORT_REVENUE' })
  @ApiOkResponse({ type: ProductReportResponseDto })
  getProducts(@CurrentUser('userId') userId: string, @Query() query: ProductReportQueryDto) {
    return this.run((now) => this.products.execute(userId, query, now));
  }

  @Get('reports/bundles')
  @RequirePermissions('REPORT_VIEW_BASIC')
  @ApiOperation({ summary: 'Admin - Báo cáo bán combo: số combo, doanh thu theo combo; giá vốn, lãi gộp chỉ trả cho người có REPORT_REVENUE' })
  @ApiOkResponse({ type: BundleReportResponseDto })
  getBundles(@CurrentUser('userId') userId: string, @Query() query: ReportRangeQueryDto) {
    return this.bundles.execute(userId, query);
  }

  @Get('reports/staff-kpi')
  @RequirePermissions('REPORT_STAFF_PERF')
  @ApiOperation({ summary: 'Admin - KPI bán hàng theo nhân viên: số đơn, doanh thu, hoa hồng' })
  @ApiOkResponse({ type: StaffKpiResponseDto })
  getStaffKpi(@CurrentUser('userId') userId: string, @Query() query: ReportRangeQueryDto) {
    return this.run((now) => this.staffKpi.execute(userId, query, now));
  }

  @Get('reports/export')
  @RequirePermissions('REPORT_EXPORT')
  @RawResponse()
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/pdf',
    'text/csv',
  )
  @ApiOperation({ summary: 'Admin - Xuất báo cáo ra Excel (mặc định), PDF hoặc CSV; cần quyền xem đúng loại báo cáo' })
  @ApiOkResponse({
    description: 'File báo cáo xuất ra (xlsx hoặc pdf tùy tham số)',
    content: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { schema: { type: 'string', format: 'binary' } },
      'application/pdf': { schema: { type: 'string', format: 'binary' } },
    },
  })
  async export(
    @CurrentUser('userId') userId: string,
    @Query() query: ExportReportQueryDto,
    @Res() res: Response,
  ) {
    const { filename, contentType, body } = await this.exporter.execute(userId, query, this.clock.now());
    res.set({
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    res.send(body);
  }

  @Get('reports/rfm')
  @RequirePermissions('REPORT_FORECAST')
  @ApiOperation({ summary: 'Admin - Phân tích RFM khung 12 tháng (ngũ phân vị), kèm nhóm khách' })
  @ApiOkResponse({ type: RfmReportResponseDto })
  getRfm(@CurrentUser('userId') userId: string, @Query() query: RfmQueryDto) {
    return this.run((now) => this.rfm.execute(userId, query, now));
  }

  @Get('customers/segments')
  @RequirePermissions('REPORT_FORECAST')
  @ApiOperation({ summary: 'Admin - Số khách và chi tiêu theo từng nhóm RFM' })
  @ApiOkResponse({ type: CustomerSegmentsResponseDto })
  getSegments(@CurrentUser('userId') userId: string, @Query() query: StoreQueryDto) {
    return this.run((now) => this.segments.execute(userId, query, now));
  }

  @Get('reports/trends')
  @RequireAnyPermission('REPORT_FORECAST', 'REPORT_VIEW_BASIC')
  @ApiOperation({ summary: 'Admin - Xu hướng doanh thu theo thời gian, danh mục và giờ trong tuần (heatmap)' })
  @ApiOkResponse({ type: TrendsResponseDto })
  getTrends(@CurrentUser('userId') userId: string, @Query() query: TrendsQueryDto) {
    return this.run((now) => this.trends.execute(userId, query, now));
  }

  @Get('reports/forecast')
  @RequirePermissions('REPORT_FORECAST')
  @ApiOperation({ summary: 'Admin - Dự báo doanh thu kèm khoảng tin cậy 95% (trung bình trượt hoặc hồi quy tuyến tính)' })
  @ApiOkResponse({ type: ForecastResponseDto })
  getForecast(@CurrentUser('userId') userId: string, @Query() query: ForecastQueryDto) {
    return this.run((now) => this.forecast.execute(userId, query, now));
  }

  @Get('reports/stock-coverage')
  @RequireAnyPermission('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  @ApiOperation({
    summary: 'Admin - Tốc độ bán và số ngày còn đủ bán theo mã × cửa hàng, đánh dấu thiếu / thừa (R5, gồm R11)',
    description:
      'Tốc độ bán = số bán trong windowDays ÷ windowDays (F7); số ngày còn đủ bán = tồn ÷ tốc độ (F8); thời gian chờ NCC lấy từ lịch sử đơn nhập, chưa có thì 7 ngày (F9, G2); ' +
      'kho tổng: lượng thiếu = (chờ − còn đủ bán) × tốc độ (F10), tốc độ gồm phiếu chuyển đi và đơn online. ' +
      'Cửa hàng: theo chuyến bù hàng tuần, giữ max(4 tuần bán, mức tối thiểu 3/4/6); shortageQty = số cần xin, kèm câu gợi ý advice. ' +
      'incomingQty = đơn mua đã gửi NCC chưa nhận đủ + phiếu chuyển đang trên đường; warehouseOnHand = tồn của mã ở mọi kho tổng.',
  })
  @ApiOkResponse({ description: 'asOf, windowDays, summary theo trạng thái, items, explanation, meta' })
  getStockCoverage(@CurrentUser('userId') userId: string, @Query() query: StockCoverageQueryDto) {
    return this.run((now) => this.stockCoverage.execute(userId, query, now));
  }

  @Get('reports/reorder-points')
  @RequireAnyPermission('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  @ApiOperation({
    summary: 'Admin - Điểm đặt lại và lượng thiếu dự kiến theo mã × cửa hàng (R6)',
    description: 'Điểm đặt lại = tốc độ bán × thời gian chờ + tồn an toàn 3 ngày bán (F11, G10). Không đề xuất số lượng hay phương án nhập. Kèm incomingQty, warehouseOnHand và NCC của lần nhận hàng gần nhất.',
  })
  @ApiOkResponse({ description: 'asOf, reachedCount, items, explanation, meta' })
  getReorderPoints(@CurrentUser('userId') userId: string, @Query() query: ReorderPointsQueryDto) {
    return this.run((now) => this.reorderPoints.execute(userId, query, now));
  }

  @Get('reports/abc')
  @RequireAnyPermission('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  @ApiOperation({
    summary: 'Admin - Phân loại ABC theo doanh thu từng cửa hàng, ngưỡng 80 / 15 / 5 (R7)',
    description: 'Nhóm A: phần lũy kế trước món đó dưới 80% doanh thu; B: dưới 95%; còn lại C (G4). Số tiền doanh thu chỉ trả cho người có REPORT_VIEW_BASIC.',
  })
  @ApiOkResponse({ description: 'stores[] gồm classes A/B/C và items, explanation, meta' })
  getAbc(@CurrentUser('userId') userId: string, @Query() query: StockQueryDto) {
    return this.run((now) => this.abc.execute(userId, query, now));
  }

  @Get('reports/inventory-capital')
  @RequirePermissions('REPORT_REVENUE')
  @ApiOperation({
    summary: 'Admin - Vốn nằm trong tồn, vốn đã thu hồi và lãi gộp theo cửa hàng (R8)',
    description: 'Vốn trong tồn = Σ tồn × giá vốn (F12); đã thu hồi = giá vốn của hàng đã bán trong kỳ; chỉ người có quyền REPORT_REVENUE.',
  })
  @ApiOkResponse({ description: 'stores[], total (cửa hàng bán lẻ), warehouse.capitalInStock (vốn tồn kho tổng, chưa nằm trong total), explanation, meta' })
  getInventoryCapital(@CurrentUser('userId') userId: string, @Query() query: ReportRangeQueryDto) {
    return this.run((now) => this.inventoryCapital.execute(userId, query, now));
  }

  @Get('reports/dead-stock')
  @RequireAnyPermission('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  @ApiOperation({
    summary: 'Admin - Hàng không bán và lô cận date / hết hạn kèm mức gấp (R9)',
    description:
      'Cận date theo BR-04 (dưới 3 tháng); lô còn 90–180 ngày trả status SAP_CAN_DATE, mức Chú ý. Mức gấp: lô bán không kịp trước hạn hoặc còn dưới 30 ngày là GAP. ' +
      'Cột tiền vốn kẹt chỉ trả cho người có REPORT_REVENUE. Không gợi ý phương án xử lý.',
  })
  @ApiOkResponse({ description: 'summary, deadStock[], batches[], explanation, meta' })
  getDeadStock(@CurrentUser('userId') userId: string, @Query() query: DeadStockQueryDto) {
    return this.run((now) => this.deadStock.execute(userId, query, now));
  }

  @Get('reports/clearance')
  @RequirePermissions('REPORT_REVENUE')
  @ApiOperation({
    summary: 'Admin - % vốn thu hồi của các đợt thanh lý theo từng đợt và từng mã (R12, F15)',
    description:
      'Đợt thanh lý = khuyến mãi có id trong settings report_config.clearancePromotionIds; chưa cấu hình thì trả danh sách rỗng. ' +
      'F15 = doanh thu thuần hàng thanh lý (sau giảm, không phí ship, đã trừ hàng trả) ÷ giá vốn số hàng đó. ' +
      'Không truyền from/to thì tính cả đời đợt. Kèm phần còn tồn của các mã đã bán. Chỉ người có REPORT_REVENUE; không đề xuất phương án.',
  })
  @ApiOkResponse({ description: 'configured, campaigns[] (items[] theo mã), total, missingPromotionIds, explanation, meta' })
  getClearance(@CurrentUser('userId') userId: string, @Query() query: ClearanceQueryDto) {
    return this.run((now) => this.clearance.execute(userId, query, now));
  }

  @Get('reports/cash-outflow')
  @RequirePermissions('REPORT_REVENUE')
  @ApiOperation({
    summary: 'Admin - Tiền sắp phải chi: nợ NCC đến hạn, lương cố định, hoa hồng chưa chi (R10)',
    description:
      'Hạn trả NCC = ngày nhận hàng + 30 ngày (G1), tiền đã trả bù cho phiếu nhận cũ trước; lương = tổng lương cố định NV đang làm (G3) × số ngày của kỳ / 30 (payroll.salaryInHorizon). ' +
      'Công nợ NCC chỉ trả cho người có phạm vi toàn chuỗi.',
  })
  @ApiOkResponse({ description: 'supplierDebt, payroll, pendingCommission, totalOutflow, explanation, meta' })
  getCashOutflow(@CurrentUser('userId') userId: string, @Query() query: CashOutflowQueryDto) {
    return this.run((now) => this.cashOutflow.execute(userId, query, now));
  }

  @Get('reports/co-purchase')
  @RequirePermissions('REPORT_FORECAST')
  @ApiOperation({
    summary: 'Admin - Cặp sản phẩm hay mua cùng (support, confidence, lift) kèm đề xuất khuyến mãi vào kỳ tổng kết (R13)',
    description:
      'Đề xuất chỉ dùng loại khuyến mãi hệ thống áp được (PERCENTAGE theo sản phẩm; chưa có combo), chỉ trả khi đủ dữ liệu và trong kỳ tổng kết tháng (ngày 26 đến ngày 5); ' +
      'ngoài kỳ thì proposals rỗng kèm proposalNote. Truyền asOf để xem thử.',
  })
  @ApiOkResponse({ description: 'pairs[], proposalStatus, proposals[], explanation, meta' })
  getCoPurchase(@CurrentUser('userId') userId: string, @Query() query: CoPurchaseQueryDto) {
    return this.run((now) => this.coPurchase.execute(userId, query, now));
  }

  @Get('reports/seasonal-forecast')
  @RequirePermissions('REPORT_FORECAST')
  @ApiOperation({
    summary: 'Admin - Dự báo doanh thu tháng theo cùng kỳ năm trước × (1 + tăng trưởng), thêm theo danh mục (R14)',
    description:
      'Tăng trưởng G6 đọc từ settings report_config.seasonalGrowth, mặc định 10%. Đề xuất kích cầu chỉ khi là tháng cao điểm (chỉ số mùa ≥ 1,3), trong 4–6 tuần trước tháng đó và đủ 12 tháng dữ liệu.',
  })
  @ApiOkResponse({ description: 'forecastRevenue, seasonalIndex, topCategories[], proposalStatus, proposals[], explanation, meta' })
  getSeasonalForecast(@CurrentUser('userId') userId: string, @Query() query: SeasonalForecastQueryDto) {
    return this.run((now) => this.seasonalForecast.execute(userId, query, now));
  }

  @Get('reports/repurchase')
  @RequirePermissions('REPORT_FORECAST')
  @ApiOperation({ summary: 'Admin - Tỷ lệ khách mua lại trong 12 tháng theo thành viên / khách quầy và theo hạng (R15)' })
  @ApiOkResponse({ description: 'overall, byMembership[], byTier[], explanation, meta' })
  getRepurchase(@CurrentUser('userId') userId: string, @Query() query: StoreQueryDto) {
    return this.run((now) => this.repurchase.execute(userId, query, now));
  }

  @Get('reports/hr')
  @RequirePermissions('EMPLOYEE_VIEW')
  @ApiOperation({ summary: 'Admin - Báo cáo nhân sự: theo phòng ban, cửa hàng, nghỉ việc, đi muộn, KPI' })
  @ApiOkResponse({ type: HrReportResponseDto })
  getHr(@CurrentUser('userId') userId: string, @Query() query: HrReportQueryDto) {
    return this.run((now) => this.hr.execute(userId, query, now));
  }
}
