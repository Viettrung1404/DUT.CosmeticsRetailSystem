import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { BundleAvailability, discontinuedItems } from '../../domain/entities/bundle.entity';
import {
  BUNDLE_REPOSITORY,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';
import { countBundlesFromStock } from '../utils/bundle.util';

@Injectable()
export class GetBundleAvailabilityUseCase {
  constructor(@Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository) {}

  async execute(bundleId: string, storeId: string, now: Date = new Date()): Promise<BundleAvailability> {
    const bundle = await this.repository.findById(bundleId);
    if (!bundle) {
      throw new NotFoundException('Không tìm thấy combo');
    }
    if (!(await this.repository.storeExists(storeId))) {
      throw new NotFoundException('Không tìm thấy cửa hàng');
    }
    const stock = await this.repository.sellableStock(
      storeId,
      bundle.items.map((i) => i.variantId),
      now,
    );
    const items = bundle.items.map((i) => {
      const sellable = stock.find((s) => s.variantId === i.variantId)?.sellable ?? 0;
      return {
        variantId: i.variantId,
        sku: i.sku,
        productName: i.productName,
        variantName: i.variantName,
        quantityPerBundle: i.quantity,
        sellable,
        bundlesFromThisItem: countBundlesFromStock([{ quantityPerBundle: i.quantity, sellable }]),
      };
    });
    const stopped = discontinuedItems(bundle);
    const availableBundles = stopped.length > 0 ? 0 : countBundlesFromStock(items);
    const limiting = items.find((i) => i.bundlesFromThisItem === countBundlesFromStock(items));
    const blockedReason =
      stopped.length > 0
        ? `Món ${stopped.map((i) => i.productName).join(', ')} đã ngừng kinh doanh nên combo không bán được`
        : null;
    return {
      bundleId,
      storeId,
      availableBundles,
      blockedReason,
      limitingVariantId: limiting?.variantId ?? null,
      items,
    };
  }
}
