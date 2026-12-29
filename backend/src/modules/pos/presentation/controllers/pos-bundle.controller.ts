import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PageDto, PageMetaDto, PageOptionsDto } from '@core/common/pagination.dto';
import { ApiPagedOkResponse } from '@core/decorators/api-paged-response.decorator';
import { CurrentUser } from '@core/decorators/current-user.decorator';
import { RequirePermissions } from '@core/decorators/require-permissions.decorator';
import { GetBundlesUseCase } from '@modules/bundles/application/use-cases/get-bundles.use-case';
import { BundleResponseDto } from '@modules/bundles/presentation/dtos/bundle-response.dto';
import { PosStoreAccessService } from '../../application/services/pos-store-access.service';
import { SearchBundleQueryDto } from '../dtos/pos-lookup-request.dto';

@ApiTags('POS - Sales (Thành Lập)')
@ApiBearerAuth('JWT-auth')
@Controller('pos/bundles')
export class PosBundleController {
  constructor(
    private readonly getBundles: GetBundlesUseCase,
    private readonly storeAccess: PosStoreAccessService,
  ) {}

  @Get()
  @RequirePermissions('ORDER_POS_CREATE')
  @ApiOperation({ summary: 'POS - Combo đang bán tại quầy kèm số combo bán được ở cửa hàng' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy cửa hàng' })
  @ApiForbiddenResponse({ description: 'Không được gán cửa hàng này' })
  @ApiPagedOkResponse(BundleResponseDto)
  async list(
    @CurrentUser('userId') userId: string,
    @Query() query: SearchBundleQueryDto,
  ): Promise<PageDto<BundleResponseDto>> {
    await this.storeAccess.assertCanSell(userId, query.storeId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const { items, total } = await this.getBundles.execute({
      page,
      limit,
      search: query.q,
      isActive: true,
      sellableChannel: 'POS',
      storeId: query.storeId,
    });
    const meta = new PageMetaDto({
      pageOptionsDto: Object.assign(new PageOptionsDto(), { page, limit }),
      itemCount: total,
    });
    return new PageDto(items.map(BundleResponseDto.fromDomain), meta);
  }
}
