import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { BundleEntity } from '../../domain/entities/bundle.entity';
import {
  BUNDLE_REPOSITORY,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';
import { BundleValidationService } from '../services/bundle-validation.service';

@Injectable()
export class UpsertBundleItemUseCase {
  constructor(
    @Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository,
    private readonly validation: BundleValidationService,
  ) {}

  // Thêm món mới hoặc đổi số lượng món đã có
  async execute(bundleId: string, variantId: string, quantity: number): Promise<BundleEntity> {
    const bundle = await this.repository.findById(bundleId);
    if (!bundle) {
      throw new NotFoundException('Không tìm thấy combo');
    }
    const merged = [
      ...bundle.items
        .filter((i) => i.variantId !== variantId)
        .map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      { variantId, quantity },
    ];
    const listTotal = await this.validation.checkItems(merged, [variantId]);
    this.validation.assertPriceWithinList(bundle.price, listTotal);
    await this.repository.upsertItem(bundleId, { variantId, quantity });
    return (await this.repository.findById(bundleId))!;
  }
}

@Injectable()
export class RemoveBundleItemUseCase {
  constructor(
    @Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository,
    private readonly validation: BundleValidationService,
  ) {}

  async execute(bundleId: string, variantId: string): Promise<BundleEntity> {
    const bundle = await this.repository.findById(bundleId);
    if (!bundle) {
      throw new NotFoundException('Không tìm thấy combo');
    }
    if (!bundle.items.some((i) => i.variantId === variantId)) {
      throw new NotFoundException('Sản phẩm này không nằm trong combo');
    }
    const remaining = bundle.items
      .filter((i) => i.variantId !== variantId)
      .map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
    if (remaining.length === 0) {
      throw new BadRequestException('Combo cần có ít nhất một sản phẩm thành phần');
    }
    const listTotal = await this.validation.checkItems(remaining);
    this.validation.assertPriceWithinList(bundle.price, listTotal);
    await this.repository.removeItem(bundleId, variantId);
    return (await this.repository.findById(bundleId))!;
  }
}
