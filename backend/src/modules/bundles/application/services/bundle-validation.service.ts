import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  BUNDLE_REPOSITORY,
  BundleItemInput,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';

@Injectable()
export class BundleValidationService {
  constructor(@Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository) {}

  // Trả tổng giá lẻ của các món để so với giá combo
  async checkItems(items: BundleItemInput[], mustBeActiveIds: string[] = []): Promise<number> {
    if (items.length === 0) {
      throw new BadRequestException('Combo cần có ít nhất một sản phẩm thành phần');
    }
    const ids = items.map((i) => i.variantId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        'Một biến thể chỉ xuất hiện một lần trong combo, hãy tăng số lượng thay vì thêm dòng',
      );
    }
    const variants = await this.repository.findVariants(ids);
    if (variants.length !== ids.length) {
      throw new BadRequestException('Có sản phẩm thành phần không tồn tại');
    }
    const inactive = variants.find((v) => mustBeActiveIds.includes(v.id) && !v.isActive);
    if (inactive) {
      throw new BadRequestException('Có sản phẩm thành phần đã ngừng kinh doanh, không thể đưa vào combo');
    }
    return items.reduce(
      (total, item) => total + variants.find((v) => v.id === item.variantId)!.price * item.quantity,
      0,
    );
  }

  assertPriceWithinList(price: number, listTotal: number): void {
    if (price > listTotal) {
      throw new BadRequestException(
        `Giá combo (${price}) không được cao hơn tổng giá lẻ các món (${listTotal})`,
      );
    }
  }
}
