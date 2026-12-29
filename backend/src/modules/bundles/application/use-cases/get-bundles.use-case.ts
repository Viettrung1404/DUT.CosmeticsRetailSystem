import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BundleEntity,
  BundleWithStock,
  discontinuedItems,
} from '../../domain/entities/bundle.entity';
import {
  BUNDLE_REPOSITORY,
  BundleListQuery,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';
import { countBundlesFromStock } from '../utils/bundle.util';

@Injectable()
export class GetBundlesUseCase {
  constructor(@Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository) {}

  // Có storeId thì kèm số combo bán được tại cửa hàng đó (món ngừng kinh doanh thì tính 0)
  async execute(
    query: BundleListQuery & { storeId?: string },
  ): Promise<{ items: BundleWithStock[]; total: number }> {
    const { storeId, ...listQuery } = query;
    const { items, total } = await this.repository.list(listQuery);
    if (!storeId) {
      return { items: items.map((b) => ({ ...b, availableBundles: null })), total };
    }
    if (!(await this.repository.storeExists(storeId))) {
      throw new NotFoundException('Không tìm thấy cửa hàng');
    }
    const variantIds = [...new Set(items.flatMap((b) => b.items.map((i) => i.variantId)))];
    const stock = variantIds.length
      ? await this.repository.sellableStock(storeId, variantIds, query.now ?? new Date())
      : [];
    return {
      items: items.map((b) => ({
        ...b,
        availableBundles:
          discontinuedItems(b).length > 0
            ? 0
            : countBundlesFromStock(
                b.items.map((i) => ({
                  quantityPerBundle: i.quantity,
                  sellable: stock.find((s) => s.variantId === i.variantId)?.sellable ?? 0,
                })),
              ),
      })),
      total,
    };
  }
}

@Injectable()
export class GetBundleDetailUseCase {
  constructor(@Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository) {}

  async execute(id: string): Promise<BundleEntity> {
    const bundle = await this.repository.findById(id);
    if (!bundle) {
      throw new NotFoundException('Không tìm thấy combo');
    }
    return bundle;
  }
}
