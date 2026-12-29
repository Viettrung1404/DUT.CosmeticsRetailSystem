import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiCreatedResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import { PageDto, PageMetaDto } from '@core/common/pagination.dto';
import {
  RequireAnyPermission,
  RequirePermissions,
} from '@core/decorators/require-permissions.decorator';
import { CurrentUser } from '@core/decorators/current-user.decorator';
import { GetPromotionStatsUseCase } from '../../application/use-cases/get-promotion-stats.use-case';
import { ManagePromotionsUseCase } from '../../application/use-cases/manage-promotions.use-case';
import {
  BulkCouponDto,
  CouponQueryDto,
  CreateCouponDto,
  CreatePromotionDto,
  PromotionQueryDto,
  UpdateCouponDto,
  UpdatePromotionDto,
} from '../dtos/marketing-request.dto';
import { ApiPagedOkResponse } from '@core/decorators/api-paged-response.decorator';
import { PromotionResponseDto } from '../dtos/marketing-response.dto';
import { PromotionStatsResponseDto } from '../dtos/marketing-response.dto';
import { CouponResponseDto } from '../dtos/marketing-response.dto';

@ApiTags('Admin - Marketing (Thành Lập)')
@ApiBearerAuth('JWT-auth')
@Controller('admin')
export class PromotionAdminController {
  constructor(
    private readonly promotions: ManagePromotionsUseCase,
    private readonly promotionStats: GetPromotionStatsUseCase,
  ) {}

  @Get('promotions')
  @RequireAnyPermission('MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Danh sách chương trình khuyến mãi / flash sale' })
  @ApiPagedOkResponse(PromotionResponseDto)
  async list(@Query() query: PromotionQueryDto) {
    const { items, total } = await this.promotions.listPromotions({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      search: query.search,
      isActive: query.isActive,
      isFlashSale: query.isFlashSale,
      runningOnly: query.runningOnly,
    });
    return new PageDto(items, new PageMetaDto({ pageOptionsDto: query, itemCount: total }));
  }

  @Get('promotions/:id')
  @RequireAnyPermission('MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Chi tiết khuyến mãi' })
  @ApiOkResponse({ type: PromotionResponseDto })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotions.promotion(id);
  }

  @Get('promotions/:id/stats')
  @RequireAnyPermission('MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE')
  @ApiOperation({
    summary:
      'Admin - Thống kê khuyến mãi: số đơn, tiền giảm, lãi gộp trong đợt so mốc, ROI = lãi gộp tăng thêm (đã trừ tiền giảm) / tiền giảm',
    description:
      'Chỉ tính đơn COMPLETED / RETURNED, ghi nhận lúc hoàn tất (POS lúc bán) và trừ hàng trả, như báo cáo doanh thu. ' +
      'Đợt = từ ngày bắt đầu tới ngày kết thúc (hoặc hiện tại nếu chưa hết). Mốc so = cùng số ngày liền trước ngày bắt đầu, cùng các món / danh mục thuộc phạm vi khuyến mãi. ' +
      'incrementalGrossProfit (F13) = lãi gộp trong đợt − lãi gộp mốc so; lãi gộp tính từ doanh thu thuần nên incrementalGrossProfit đã trừ tiền giảm: dương là có lãi, âm là lỗ. roi (F14) = incrementalGrossProfit / discountTotal, ngưỡng hòa là 0; null khi không có tiền giảm. ' +
      'FREE_SHIPPING: discountTotal = số đơn được miễn ship × phí ship chuẩn (giả định G11, xem limitations). explanation là câu giải thích tiếng Việt sinh từ số liệu. ' +
      'Giá vốn, lãi gộp, lãi tăng thêm và ROI chỉ trả cho người có REPORT_REVENUE; người không có phạm vi toàn chuỗi chỉ thấy đơn của cửa hàng mình.',
  })
  @ApiOkResponse({ type: PromotionStatsResponseDto })
  stats(@CurrentUser('userId') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.promotionStats.execute(userId, id);
  }

  @Post('promotions')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Tạo khuyến mãi' })
  @ApiCreatedResponse({ type: PromotionResponseDto })
  async create(@Body() dto: CreatePromotionDto) {
    const data = await this.promotions.createPromotion({
      name: dto.name,
      description: dto.description?.trim() || null,
      type: dto.type,
      value: dto.value,
      minOrderAmount: dto.minOrderAmount ?? 0,
      maxDiscountAmount: dto.maxDiscountAmount ?? null,
      startDate: dto.startDate,
      endDate: dto.endDate,
      usageLimit: dto.usageLimit ?? null,
      isFlashSale: dto.isFlashSale ?? false,
      applicableProducts: dto.applicableProducts?.length ? dto.applicableProducts : null,
      applicableCategories: dto.applicableCategories?.length ? dto.applicableCategories : null,
    });
    return { message: `Đã tạo khuyến mãi ${data.name}`, data };
  }

  @Put('promotions/:id')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Sửa khuyến mãi (đã có đơn dùng thì không đổi loại / mức giảm)' })
  @ApiOkResponse({ type: PromotionResponseDto })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePromotionDto) {
    return this.promotions.updatePromotion(id, dto);
  }

  @Put('promotions/:id/deactivate')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Tắt khuyến mãi (không xóa, D0.4)' })
  @ApiOkResponse({ type: PromotionResponseDto })
  deactivate(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotions.setPromotionActive(id, false);
  }

  @Put('promotions/:id/activate')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Bật lại khuyến mãi' })
  @ApiOkResponse({ type: PromotionResponseDto })
  activate(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotions.setPromotionActive(id, true);
  }

  @Get('coupons')
  @RequireAnyPermission('MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Danh sách mã giảm giá' })
  @ApiPagedOkResponse(CouponResponseDto)
  async listCoupons(@Query() query: CouponQueryDto) {
    const { items, total } = await this.promotions.listCoupons({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      search: query.search,
      promotionId: query.promotionId,
      isActive: query.isActive,
    });
    return new PageDto(items, new PageMetaDto({ pageOptionsDto: query, itemCount: total }));
  }

  @Post('coupons')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Tạo một mã giảm giá (tự đặt mã hoặc để hệ thống sinh)' })
  @ApiCreatedResponse({ type: CouponResponseDto })
  async createCoupon(@Body() dto: CreateCouponDto) {
    const data = await this.promotions.createCoupon(this.couponInput(dto));
    return { message: `Đã tạo mã ${data.code}`, data };
  }

  @Post('coupons/bulk')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Tạo hàng loạt mã giảm giá (M7: 8 ký tự, bỏ 0/O/1/I)' })
  @ApiCreatedResponse({ type: [CouponResponseDto] })
  async bulk(@Body() dto: BulkCouponDto) {
    const data = await this.promotions.createBulk({
      ...this.couponInput(dto),
      quantity: dto.quantity,
      prefix: dto.prefix,
    });
    return { message: `Đã tạo ${data.length} mã giảm giá`, data };
  }

  @Get('coupons/:id')
  @RequireAnyPermission('MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Chi tiết mã giảm giá' })
  @ApiOkResponse({ type: CouponResponseDto })
  getCoupon(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotions.getCoupon(id);
  }

  @Put('coupons/:id')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Sửa mã giảm giá (mã đã dùng thì không đổi loại / mức giảm)' })
  @ApiOkResponse({ type: CouponResponseDto })
  updateCoupon(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCouponDto) {
    return this.promotions.updateCoupon(id, dto);
  }

  @Put('coupons/:id/activate')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Bật lại mã giảm giá' })
  @ApiOkResponse({ type: CouponResponseDto })
  activateCoupon(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotions.setCouponActive(id, true);
  }

  @Put('coupons/:id/deactivate')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Khóa mã giảm giá (không xóa)' })
  @ApiOkResponse({ type: CouponResponseDto })
  deactivateCoupon(@Param('id', ParseUUIDPipe) id: string) {
    return this.promotions.setCouponActive(id, false);
  }

  private couponInput(dto: CreateCouponDto) {
    return {
      code: dto.code,
      promotionId: dto.promotionId ?? null,
      customerId: dto.customerId ?? null,
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      minOrderAmount: dto.minOrderAmount ?? 0,
      maxDiscountAmount: dto.maxDiscountAmount ?? null,
      maxUses: dto.maxUses ?? null,
      maxUsesPerCustomer: dto.maxUsesPerCustomer ?? 1,
      startDate: dto.startDate,
      endDate: dto.endDate,
    };
  }
}
