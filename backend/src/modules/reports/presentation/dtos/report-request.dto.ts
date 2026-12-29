import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'Ngày phải có dạng YYYY-MM-DD';
const STORE_MESSAGE = 'storeId không hợp lệ';

export class StoreListQueryDto {
  @ApiPropertyOptional({ description: 'true = mọi kho tổng đang hoạt động, dùng khi chọn nơi xuất của phiếu chuyển kho' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  readonly warehousesOnly?: boolean;
}

export class ReportRangeQueryDto {
  @ApiPropertyOptional({ example: '2026-10-01', description: 'Từ ngày (giờ VN); mặc định 30 ngày gần nhất' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-10-31', description: 'Đến hết ngày (giờ VN); mặc định hôm nay' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly to?: string;

  @ApiPropertyOptional({ description: 'Lọc theo cửa hàng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo nhân viên bán hàng (employees.id)' })
  @IsOptional()
  @IsUUID('all', { message: 'employeeId không hợp lệ' })
  readonly employeeId?: string;
}

const PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;

export class RevenueReportQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({ enum: PERIODS, default: 'day' })
  @IsOptional()
  @IsIn(PERIODS, { message: 'period chỉ nhận day, week, month, quarter hoặc year' })
  readonly period?: (typeof PERIODS)[number];

  @ApiPropertyOptional({
    enum: ['previous', 'last_year'],
    description: 'So sánh với khoảng liền trước cùng độ dài hoặc cùng khoảng năm trước; bỏ trống thì không so sánh',
  })
  @IsOptional()
  @IsIn(['previous', 'last_year'], { message: 'compare chỉ nhận previous hoặc last_year' })
  readonly compare?: 'previous' | 'last_year';
}

export class ProductReportQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  readonly limit?: number;

  @ApiPropertyOptional({ description: 'Lọc theo danh mục, gồm cả danh mục con' })
  @IsOptional()
  @IsUUID('all', { message: 'categoryId không hợp lệ' })
  readonly categoryId?: string;
}

const EXPORT_TYPES = ['revenue', 'products', 'staff-kpi', 'rfm', 'trends', 'forecast', 'hr'] as const;
const EXPORT_FORMATS = ['xlsx', 'pdf', 'csv'] as const;

export class ExportReportQueryDto extends RevenueReportQueryDto {
  @ApiProperty({ enum: EXPORT_TYPES })
  @IsIn(EXPORT_TYPES, { message: 'type chỉ nhận revenue, products, staff-kpi, rfm, trends, forecast hoặc hr' })
  readonly type: (typeof EXPORT_TYPES)[number];

  @ApiPropertyOptional({ enum: EXPORT_FORMATS, default: 'xlsx' })
  @IsOptional()
  @IsIn(EXPORT_FORMATS, { message: 'format chỉ nhận xlsx, pdf hoặc csv' })
  readonly format?: (typeof EXPORT_FORMATS)[number];

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10, description: 'Số dòng cho báo cáo sản phẩm' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(100, { message: 'limit tối đa là 100' })
  readonly limit?: number;
}

export class StoreQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo cửa hàng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;
}

export class RfmQueryDto extends StoreQueryDto {
  @ApiPropertyOptional({
    enum: ['CHAMPIONS', 'LOYAL', 'NEW', 'AT_RISK', 'LOST', 'NEEDS_ATTENTION'],
    description: 'Chỉ liệt kê khách thuộc nhóm này',
  })
  @IsOptional()
  @IsIn(['CHAMPIONS', 'LOYAL', 'NEW', 'AT_RISK', 'LOST', 'NEEDS_ATTENTION'], { message: 'Nhóm khách không hợp lệ' })
  readonly segment?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000, default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(1000, { message: 'limit tối đa là 1000' })
  readonly limit?: number;
}

export class TrendsQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({ enum: ['day', 'month'], default: 'month' })
  @IsOptional()
  @IsIn(['day', 'month'], { message: 'granularity chỉ nhận day hoặc month' })
  readonly granularity?: 'day' | 'month';

  @ApiPropertyOptional({
    enum: ['previous', 'last_year'],
    description: 'So danh mục và khung giờ với khoảng liền trước cùng độ dài hoặc cùng khoảng năm trước; bỏ trống thì không so sánh',
  })
  @IsOptional()
  @IsIn(['previous', 'last_year'], { message: 'compare chỉ nhận previous hoặc last_year' })
  readonly compare?: 'previous' | 'last_year';
}

export class ForecastQueryDto extends StoreQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 12, default: 3, description: 'Số tháng cần dự báo' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'months phải là số nguyên' })
  @Min(1, { message: 'months tối thiểu là 1' })
  @Max(12, { message: 'months tối đa là 12' })
  readonly months?: number;

  @ApiPropertyOptional({
    enum: ['sma', 'linear'],
    default: 'sma',
    description: 'sma: trung bình trượt 3 tháng; linear: hồi quy tuyến tính',
  })
  @IsOptional()
  @IsIn(['sma', 'linear'], { message: 'method chỉ nhận sma hoặc linear' })
  readonly method?: 'sma' | 'linear';
}

export class HrReportQueryDto extends StoreQueryDto {
  @ApiPropertyOptional({ example: '2026-10-01', description: 'Từ ngày (chấm công); mặc định 30 ngày gần nhất' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-10-31' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly to?: string;
}

export class BreakEvenQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'Tháng cần xem; mặc định tháng hiện tại (giờ VN)' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Tháng phải có dạng YYYY-MM' })
  readonly month?: string;

  @ApiPropertyOptional({ description: 'Chỉ xem một cửa hàng; bỏ trống thì mỗi cửa hàng trong phạm vi một dòng kèm tổng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;
}

const STOCK_STATUSES = ['HET_HANG', 'SAP_THIEU', 'BAN_CHAM', 'THUA', 'KHONG_BAN', 'ON_DINH'] as const;

export class StockQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo cửa hàng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo danh mục, gồm cả danh mục con' })
  @IsOptional()
  @IsUUID('all', { message: 'categoryId không hợp lệ' })
  readonly categoryId?: string;

  @ApiPropertyOptional({ minimum: 7, maximum: 90, default: 28, description: 'Số ngày tính tốc độ bán' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'windowDays phải là số nguyên' })
  @Min(7, { message: 'windowDays tối thiểu là 7' })
  @Max(90, { message: 'windowDays tối đa là 90' })
  readonly windowDays?: number;

  @ApiPropertyOptional({ example: '2026-11-27', description: 'Ngày cuối của kỳ tính (giờ VN); mặc định hôm qua' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly asOf?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 500, default: 100, description: 'Số dòng tối đa' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(500, { message: 'limit tối đa là 500' })
  readonly limit?: number;
}

export class StockCoverageQueryDto extends StockQueryDto {
  @ApiPropertyOptional({ enum: STOCK_STATUSES, description: 'Chỉ lấy một trạng thái' })
  @IsOptional()
  @IsIn(STOCK_STATUSES, { message: 'status chỉ nhận HET_HANG, SAP_THIEU, BAN_CHAM, THUA, KHONG_BAN hoặc ON_DINH' })
  readonly status?: (typeof STOCK_STATUSES)[number];

  @ApiPropertyOptional({ description: 'Chỉ lấy một biến thể' })
  @IsOptional()
  @IsUUID('all', { message: 'productVariantId không hợp lệ' })
  readonly productVariantId?: string;
}

export class ReorderPointsQueryDto extends StockQueryDto {
  @ApiPropertyOptional({ description: 'true: chỉ mã đã chạm điểm đặt lại' })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean({ message: 'onlyReached phải là true hoặc false' })
  readonly onlyReached?: boolean;
}

export class DeadStockQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo cửa hàng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo danh mục, gồm cả danh mục con' })
  @IsOptional()
  @IsUUID('all', { message: 'categoryId không hợp lệ' })
  readonly categoryId?: string;

  @ApiPropertyOptional({ minimum: 7, maximum: 365, default: 30, description: 'Số ngày không bán thì coi là hàng chết' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'deadDays phải là số nguyên' })
  @Min(7, { message: 'deadDays tối thiểu là 7' })
  @Max(365, { message: 'deadDays tối đa là 365' })
  readonly deadDays?: number;

  @ApiPropertyOptional({ example: '2026-11-28', description: 'Ngày tính (giờ VN); mặc định hôm nay' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly asOf?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 500, default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(500, { message: 'limit tối đa là 500' })
  readonly limit?: number;
}

export class CashOutflowQueryDto {
  @ApiPropertyOptional({ minimum: 7, maximum: 90, default: 30, description: 'Số ngày tới cần xét' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'horizonDays phải là số nguyên' })
  @Min(7, { message: 'horizonDays tối thiểu là 7' })
  @Max(90, { message: 'horizonDays tối đa là 90' })
  readonly horizonDays?: number;

  @ApiPropertyOptional({ example: '2026-11-28', description: 'Ngày tính (giờ VN); mặc định hôm nay' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly asOf?: string;
}

export class CoPurchaseQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo cửa hàng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;

  @ApiPropertyOptional({ minimum: 30, maximum: 366, default: 180, description: 'Số ngày xét' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'windowDays phải là số nguyên' })
  @Min(30, { message: 'windowDays tối thiểu là 30' })
  @Max(366, { message: 'windowDays tối đa là 366' })
  readonly windowDays?: number;

  @ApiPropertyOptional({ minimum: 2, maximum: 100, default: 3, description: 'Số đơn tối thiểu để tính là một cặp' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'minOrders phải là số nguyên' })
  @Min(2, { message: 'minOrders tối thiểu là 2' })
  @Max(100, { message: 'minOrders tối đa là 100' })
  readonly minOrders?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(50, { message: 'limit tối đa là 50' })
  readonly limit?: number;

  @ApiPropertyOptional({ example: '2026-11-28', description: 'Ngày tính (giờ VN); dùng để xét kỳ tổng kết, mặc định hôm nay' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly asOf?: string;
}

export class SeasonalForecastQueryDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Tháng cần dự báo; mặc định tháng sau' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Tháng phải có dạng YYYY-MM' })
  readonly month?: string;

  @ApiPropertyOptional({ description: 'Lọc theo cửa hàng' })
  @IsOptional()
  @IsUUID('all', { message: STORE_MESSAGE })
  readonly storeId?: string;

  @ApiPropertyOptional({ example: '2026-11-03', description: 'Ngày tính (giờ VN); dùng để xét kỳ trước mùa, mặc định hôm nay' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: DATE_MESSAGE })
  readonly asOf?: string;
}

export class ClearanceQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 50, description: 'Số mã hiển thị tối đa trong mỗi đợt' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(200, { message: 'limit tối đa là 200' })
  readonly limit?: number;
}
