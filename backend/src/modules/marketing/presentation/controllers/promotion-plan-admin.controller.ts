import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@core/decorators/current-user.decorator';
import { RequireAnyPermission, RequirePermissions } from '@core/decorators/require-permissions.decorator';
import { ManagePromotionPlansUseCase } from '../../application/use-cases/manage-promotion-plans.use-case';
import { CreatePlanDto, PlanDatesDto, PreviewPlanDto } from '../dtos/promotion-plan.dto';

@ApiTags('Admin - Marketing (Thành Lập)')
@ApiBearerAuth('JWT-auth')
@Controller('admin/promotion-plans')
export class PromotionPlanAdminController {
  constructor(private readonly plans: ManagePromotionPlansUseCase) {}

  @Get('upcoming')
  @RequireAnyPermission('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  @ApiOperation({
    summary: 'Admin - Đợt khuyến mãi sắp tới và đang chạy: phần chuẩn bị của người đang đăng nhập',
    description: 'NV kho, quản lý cửa hàng, kế toán chỉ thấy phần của mình (không có lãi gộp); Admin thấy mọi phần. progress là số đã lập chứng từ từ lúc gửi đợt.',
  })
  upcoming(@CurrentUser('userId') userId: string) {
    return this.plans.briefs(userId);
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Tính thử một đợt: số bán dự kiến, lãi, phần của từng vai trò (không lưu)' })
  preview(@Body() dto: PreviewPlanDto) {
    return this.plans.preview(dto);
  }

  @Post()
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Gửi đợt khuyến mãi: tạo một chương trình cho mỗi nhóm hàng có giảm giá' })
  async create(@CurrentUser('userId') userId: string, @Body() dto: CreatePlanDto) {
    const data = await this.plans.create(userId, dto);
    return { message: `Đã gửi đợt ${data.name}`, data };
  }

  @Put(':id/dates')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Đổi ngày đợt chưa bắt đầu; các số chuẩn bị được tính lại' })
  async move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PlanDatesDto) {
    return { message: 'Đã đổi ngày và tính lại phần chuẩn bị', data: await this.plans.move(id, dto) };
  }

  @Put(':id/cancel')
  @RequirePermissions('MARKETING_PROMO_MANAGE')
  @ApiOperation({ summary: 'Admin - Hủy đợt: tắt mọi chương trình trong đợt' })
  async cancel(@Param('id', ParseUUIDPipe) id: string) {
    return { message: 'Đã hủy đợt khuyến mãi', data: await this.plans.cancel(id) };
  }
}
