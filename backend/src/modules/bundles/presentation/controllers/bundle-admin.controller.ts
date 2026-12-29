import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PageDto, PageMetaDto } from '@core/common/pagination.dto';
import { ApiPagedOkResponse } from '@core/decorators/api-paged-response.decorator';
import { RequirePermissions } from '@core/decorators/require-permissions.decorator';
import { CreateBundleUseCase } from '../../application/use-cases/create-bundle.use-case';
import { DeleteBundleUseCase } from '../../application/use-cases/delete-bundle.use-case';
import { GetBundleAvailabilityUseCase } from '../../application/use-cases/get-bundle-availability.use-case';
import {
  GetBundleDetailUseCase,
  GetBundlesUseCase,
} from '../../application/use-cases/get-bundles.use-case';
import {
  RemoveBundleItemUseCase,
  UpsertBundleItemUseCase,
} from '../../application/use-cases/manage-bundle-items.use-case';
import { UpdateBundleUseCase } from '../../application/use-cases/update-bundle.use-case';
import {
  AddBundleItemDto,
  BundleAvailabilityQueryDto,
  CreateBundleDto,
  GetBundlesQueryDto,
  UpdateBundleDto,
  UpsertBundleItemDto,
} from '../dtos/bundle-request.dto';
import { BundleAvailabilityResponseDto, BundleResponseDto } from '../dtos/bundle-response.dto';

@ApiTags('Admin - Combo (Thành Lập)')
@ApiBearerAuth('JWT-auth')
@Controller('admin/bundles')
export class BundleAdminController {
  constructor(
    private readonly getBundles: GetBundlesUseCase,
    private readonly getBundleDetail: GetBundleDetailUseCase,
    private readonly createBundle: CreateBundleUseCase,
    private readonly updateBundle: UpdateBundleUseCase,
    private readonly deleteBundle: DeleteBundleUseCase,
    private readonly upsertItem: UpsertBundleItemUseCase,
    private readonly removeItem: RemoveBundleItemUseCase,
    private readonly getAvailability: GetBundleAvailabilityUseCase,
  ) {}

  @Get()
  @RequirePermissions('PRODUCT_VIEW')
  @ApiOperation({ summary: 'Admin - Danh sách combo (tìm theo mã/tên, lọc đang bán)' })
  @ApiPagedOkResponse(BundleResponseDto)
  async list(@Query() query: GetBundlesQueryDto) {
    const { items, total } = await this.getBundles.execute({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      search: query.search,
      isActive: query.isActive,
      storeId: query.storeId,
    });
    return new PageDto(
      items.map(BundleResponseDto.fromDomain),
      new PageMetaDto({ pageOptionsDto: query, itemCount: total }),
    );
  }

  @Get(':id')
  @RequirePermissions('PRODUCT_VIEW')
  @ApiOperation({ summary: 'Admin - Chi tiết combo kèm danh sách món thành phần' })
  @ApiOkResponse({ type: BundleResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy combo' })
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    return BundleResponseDto.fromDomain(await this.getBundleDetail.execute(id));
  }

  @Get(':id/availability')
  @RequirePermissions('PRODUCT_VIEW')
  @ApiOperation({ summary: 'Admin - Số combo bán được tại một cửa hàng theo tồn các món' })
  @ApiOkResponse({ type: BundleAvailabilityResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy combo hoặc cửa hàng' })
  async availability(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: BundleAvailabilityQueryDto,
  ) {
    return BundleAvailabilityResponseDto.fromDomain(
      await this.getAvailability.execute(id, query.storeId),
    );
  }

  @Post()
  @RequirePermissions('PRODUCT_CREATE')
  @ApiOperation({ summary: 'Admin - Tạo combo: giá riêng + danh sách món thành phần' })
  @ApiCreatedResponse({ type: BundleResponseDto })
  @ApiBadRequestResponse({ description: 'Giá combo cao hơn tổng giá lẻ, món trùng hoặc không tồn tại' })
  @ApiConflictResponse({ description: 'Mã combo đã tồn tại' })
  async create(@Body() dto: CreateBundleDto) {
    return BundleResponseDto.fromDomain(await this.createBundle.execute(dto));
  }

  @Patch(':id')
  @RequirePermissions('PRODUCT_UPDATE')
  @ApiOperation({ summary: 'Admin - Sửa thông tin combo (giá, thời gian, kênh bán, bật/tắt)' })
  @ApiOkResponse({ type: BundleResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy combo' })
  @ApiConflictResponse({ description: 'Mã combo đã tồn tại' })
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBundleDto) {
    return BundleResponseDto.fromDomain(await this.updateBundle.execute(id, dto));
  }

  @Post(':id/items')
  @RequirePermissions('PRODUCT_UPDATE')
  @ApiOperation({ summary: 'Admin - Thêm món vào combo (món đã có thì đổi số lượng)' })
  @ApiCreatedResponse({ type: BundleResponseDto })
  @ApiBadRequestResponse({ description: 'Món không tồn tại hoặc giá combo vượt tổng giá lẻ' })
  async addItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddBundleItemDto) {
    return BundleResponseDto.fromDomain(await this.upsertItem.execute(id, dto.variantId, dto.quantity));
  }

  @Patch(':id/items/:variantId')
  @RequirePermissions('PRODUCT_UPDATE')
  @ApiOperation({ summary: 'Admin - Đổi số lượng một món trong combo' })
  @ApiOkResponse({ type: BundleResponseDto })
  async updateItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpsertBundleItemDto,
  ) {
    return BundleResponseDto.fromDomain(await this.upsertItem.execute(id, variantId, dto.quantity));
  }

  @Delete(':id/items/:variantId')
  @RequirePermissions('PRODUCT_UPDATE')
  @ApiOperation({ summary: 'Admin - Bớt một món khỏi combo (combo phải còn ít nhất một món)' })
  @ApiOkResponse({ type: BundleResponseDto })
  @ApiNotFoundResponse({ description: 'Món không nằm trong combo' })
  async removeBundleItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
  ) {
    return BundleResponseDto.fromDomain(await this.removeItem.execute(id, variantId));
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermissions('PRODUCT_DELETE')
  @ApiOperation({ summary: 'Admin - Xóa combo chưa từng bán; combo đã bán thì chỉ ngừng bán' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy combo' })
  @ApiConflictResponse({ description: 'Combo đã có đơn bán' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.deleteBundle.execute(id);
    return { message: 'Đã xóa combo', data: null };
  }
}
