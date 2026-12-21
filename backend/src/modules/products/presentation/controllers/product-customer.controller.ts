import { PublicReadThrottle } from '@core/cache/public-read-throttle.decorator';
import {
  Controller,
  DefaultValuePipe,
  Get,
  Post,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Query,
  UseInterceptors,
  Optional,
  ServiceUnavailableException,
  Req,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PageDto, PageMetaDto } from '@core/common/pagination.dto';
import { Public } from '@core/decorators/public.decorator';
import { WishlistEnrichmentInterceptor } from '@modules/customer-commerce/presentation/wishlist-enrichment.interceptor';
import { GetProductsUseCase } from '../../application/use-cases/get-products.use-case';
import { GetProductDetailUseCase } from '../../application/use-cases/get-product-detail.use-case';
import { SearchProductsUseCase } from '../../application/use-cases/search-products.use-case';
import { SuggestProductsUseCase } from '../../application/use-cases/suggest-products.use-case';
import { GetRelatedProductsUseCase } from '../../application/use-cases/get-related-products.use-case';
import { ProductResponseDto } from '../dtos/product-response.dto';
import { ProductFilterDto } from '../dtos/product-filter.dto';
import { ProductSuggestionDto } from '../dtos/product-suggestion.dto';
import { SearchProductsQueryDto } from '../dtos/search-products-query.dto';
import { SuggestProductsQueryDto } from '../dtos/suggest-products-query.dto';
import { PublicCatalogService } from '../../application/services/public-catalog.service';
import { SearchHistoryService } from '../../application/services/search-history.service';
import { trace, apiHealth, fallback } from '../../../product-search/monitor';
import { catalogIntent } from '../../../product-search/query-intent';

@ApiTags('Customer - Products (Việt Trung)')
@Controller('customer/products')
@UseInterceptors(WishlistEnrichmentInterceptor)
export class ProductCustomerController {
  constructor(
    private readonly getProductsUseCase: GetProductsUseCase,
    private readonly getProductDetailUseCase: GetProductDetailUseCase,
    private readonly searchProductsUseCase: SearchProductsUseCase,
    private readonly suggestProductsUseCase: SuggestProductsUseCase,
    private readonly getRelatedProductsUseCase: GetRelatedProductsUseCase,
    @Optional() private readonly catalog?: PublicCatalogService,
    @Optional() private readonly searchHistoryService?: SearchHistoryService,
  ) {}

  @Public()
  @Get()
  @PublicReadThrottle('catalog')
  @ApiOperation({
    summary: 'Lấy danh sách sản phẩm hiển thị trên Web/Mobile (phân trang, lọc, sắp xếp)',
  })
  @ApiOkResponse({
    description: 'Danh sách sản phẩm thành công',
    type: PageDto,
  })
  async getProducts(
    @Query() filter: ProductFilterDto,
    @Req() req?: { user?: { userId?: string } },
  ): Promise<PageDto<ProductResponseDto>> {
    if (this.catalog) {
      const result = await this.catalog.list(filter, req?.user?.userId);
      return new PageDto(
        result.items,
        new PageMetaDto({ pageOptionsDto: filter, itemCount: result.total }),
      );
    }
    const { items, total } = await this.getProductsUseCase.execute(filter);

    const data = items.map((product) => ProductResponseDto.fromDomain(product));
    const meta = new PageMetaDto({
      pageOptionsDto: filter,
      itemCount: total,
    });
    return new PageDto(data, meta);
  }

  @Public()
  @Get('search')
  @PublicReadThrottle('search')
  @ApiOperation({
    summary: 'Tìm kiếm sản phẩm theo từ khóa (OpenSearch + fallback DB)',
  })
  @ApiOkResponse({ description: 'Kết quả tìm kiếm sản phẩm', type: PageDto })
  async searchProducts(
    @Query() queryDto: SearchProductsQueryDto,
    @Req()
    req?: { user?: { userId?: string }; query?: { sortBy?: string }; headers?: Record<string, string> },
  ) {
    if (this.catalog) {
      const filter = Object.assign(new ProductFilterDto(), queryDto);
      const preview = req?.headers?.['x-search-preview'] === '1';
      const result = await this.catalog.list(filter, req?.user?.userId, queryDto.q, {
        preview,
        explicitNewest: req?.query?.sortBy === 'newest',
      });
      const request = trace.getStore();
      if (request?.mode === 'serve') {
        const intent = catalogIntent(process.env.SEARCH_CONSTRAINTS_ENABLED === 'true' ? queryDto.q : '');
        const unsafe = result.items.some(product => {
          const price = Number(product.effectivePrice ?? product.basePrice);
          return product.isActive === false || !Number.isFinite(price) ||
            price < Math.max(filter.minPrice ?? 0, intent.min) ||
            price > Math.min(filter.maxPrice ?? Infinity, intent.max) ||
            (intent.categoryName && product.categoryName !== intent.categoryName);
        });
        if (unsafe) {
          apiHealth.stop();
          fallback('critical');
          throw new ServiceUnavailableException('Search results unavailable');
        }
      }
      if (request) request.empty = result.total === 0;
      if (!preview && (queryDto.page ?? 1) === 1 && this.searchHistoryService && queryDto.q) {
        this.searchHistoryService
          .recordSearch(queryDto.q, req?.user?.userId, result.total)
          .catch(() => {});
      }
      const meta = new PageMetaDto({ pageOptionsDto: filter, itemCount: result.total });
      if (result.studentMaxPrice !== undefined) {
        Object.assign(meta, { studentMaxPrice: result.studentMaxPrice });
      }
      return new PageDto(result.items, meta);
    }
    const { items, total } = await this.searchProductsUseCase.execute(queryDto.q, queryDto);
    if ((queryDto.page ?? 1) === 1 && req?.headers?.['x-search-preview'] !== '1' && this.searchHistoryService && queryDto.q) {
      this.searchHistoryService.recordSearch(queryDto.q, req?.user?.userId, total).catch(() => {});
    }
    const data = items.map((product) => ProductResponseDto.fromDomain(product));
    const meta = new PageMetaDto({
      pageOptionsDto: queryDto,
      itemCount: total,
    });
    return new PageDto(data, meta);
  }

  @Public()
  @Get('search-history')
  @ApiOperation({ summary: 'Lấy lịch sử tìm kiếm gần đây và từ khóa thịnh hành' })
  async getSearchHistory(@Req() req?: { user?: { userId?: string } }) {
    const userId = req?.user?.userId;
    const [history, trending] = await Promise.all([
      this.searchHistoryService?.getRecentSearches(userId) ?? Promise.resolve([]),
      this.searchHistoryService?.getTrendingSearches() ?? Promise.resolve([]),
    ]);
    return { history, trending };
  }

  @Public()
  @Post('search-history')
  @ApiOperation({ summary: 'Lưu từ khóa vào lịch sử tìm kiếm' })
  async recordSearchHistory(
    @Body() body: { query: string; resultsCount?: number },
    @Req() req?: { user?: { userId?: string } },
  ) {
    if (this.searchHistoryService && body?.query) {
      await this.searchHistoryService.recordSearch(
        body.query,
        req?.user?.userId,
        body.resultsCount ?? 0,
      );
    }
    return { success: true };
  }

  @Public()
  @Delete('search-history')
  @ApiOperation({ summary: 'Xóa lịch sử tìm kiếm của người dùng' })
  async deleteSearchHistory(
    @Query('query') query?: string,
    @Query('id') id?: string,
    @Req() req?: { user?: { userId?: string } },
  ) {
    const userId = req?.user?.userId;
    if (!userId || !this.searchHistoryService) return { success: false };
    const target = id || query;
    if (target) {
      await this.searchHistoryService.removeSearchItem(target, userId);
    } else {
      await this.searchHistoryService.clearAllHistory(userId);
    }
    return { success: true };
  }

  @Public()
  @Get('facets')
  @PublicReadThrottle('catalog')
  @ApiOperation({ summary: 'Số lượng sản phẩm đang bán theo danh mục, thương hiệu và tag' })
  async facets(@Query('categoryId') categoryId?: string) {
    return this.catalog?.facets(categoryId) ?? { categories: [], brands: [], tags: [] };
  }

  @Public()
  @Get('suggest')
  @PublicReadThrottle('search')
  @ApiOperation({
    summary: 'Gợi ý tìm kiếm nhanh / autocomplete (tối đa 20 kết quả)',
  })
  @ApiOkResponse({
    type: [ProductSuggestionDto],
    description: 'Danh sách gợi ý sản phẩm',
  })
  async suggestProducts(
    @Query() queryDto: SuggestProductsQueryDto,
    @Req() req?: { user?: { userId?: string } },
  ): Promise<ProductSuggestionDto[]> {
    if (this.catalog)
      return this.catalog.suggest(queryDto.q, queryDto.limit ?? 8, req?.user?.userId);
    return this.suggestProductsUseCase.execute(queryDto.q, queryDto.limit ?? 8);
  }

  @Public()
  @Get('search-hints')
  @PublicReadThrottle('search')
  @ApiOperation({ summary: 'Gợi ý từ khóa, thương hiệu và sản phẩm cho ô tìm kiếm' })
  async searchHints(@Query() queryDto: SuggestProductsQueryDto, @Req() req?: { user?: { userId?: string } }) {
    if (!this.catalog) throw new Error('CATALOG_UNAVAILABLE');
    return this.catalog.searchHints(queryDto.q, req?.user?.userId);
  }

  @Public()
  @Get(':id/availability')
  @PublicReadThrottle('catalog')
  @ApiOperation({ summary: 'Số lượng khả dụng theo cửa hàng cho một biến thể' })
  async availability(@Param('id', ParseUUIDPipe) id: string, @Query('variantId', ParseUUIDPipe) variantId: string) {
    if (!this.catalog) throw new Error('CATALOG_UNAVAILABLE');
    return this.catalog.availability(id, variantId);
  }

  @Public()
  @Get(':slug')
  @PublicReadThrottle('catalog')
  @ApiOperation({
    summary: 'Xem chi tiết sản phẩm theo slug (URL thân thiện SEO)',
  })
  @ApiOkResponse({ type: ProductResponseDto, description: 'Chi tiết sản phẩm' })
  async getProductBySlug(@Param('slug') slug: string, @Req() req?: { user?: { userId?: string } }) {
    if (this.catalog) return this.catalog.detail(slug, req?.user?.userId);
    const product = await this.getProductDetailUseCase.executeBySlug(slug);
    return ProductResponseDto.fromDomain(product);
  }

  @Public()
  @Get(':id/related')
  @PublicReadThrottle('catalog')
  @ApiOperation({
    summary: 'Lấy danh sách sản phẩm liên quan (cùng danh mục hoặc thương hiệu)',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    example: 8,
    description: 'Số lượng sản phẩm liên quan (1 - 20)',
  })
  @ApiOkResponse({
    type: [ProductResponseDto],
    description: 'Danh sách sản phẩm liên quan',
  })
  async getRelatedProducts(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit', new DefaultValuePipe(8), ParseIntPipe) limit: number,
    @Req() req?: { user?: { userId?: string } },
  ) {
    const safeLimit = Math.min(Math.max(limit, 1), 20);
    if (this.catalog) return this.catalog.related(id, safeLimit, req?.user?.userId);
    const items = await this.getRelatedProductsUseCase.execute(id, safeLimit);
    return items.map((p) => ProductResponseDto.fromDomain(p));
  }
}
