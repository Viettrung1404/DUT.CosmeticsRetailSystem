import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BundleEntity } from '../../domain/entities/bundle.entity';
import {
  BUNDLE_REPOSITORY,
  BundleWriteData,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';
import { BundleValidationService } from '../services/bundle-validation.service';

@Injectable()
export class UpdateBundleUseCase {
  constructor(
    @Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository,
    private readonly validation: BundleValidationService,
  ) {}

  async execute(id: string, data: BundleWriteData): Promise<BundleEntity> {
    const bundle = await this.repository.findById(id);
    if (!bundle) {
      throw new NotFoundException('Không tìm thấy combo');
    }
    if (data.code && data.code !== bundle.code && (await this.repository.codeExists(data.code, id))) {
      throw new ConflictException('Mã combo đã tồn tại');
    }
    const startDate = data.startDate === undefined ? bundle.startDate : data.startDate;
    const endDate = data.endDate === undefined ? bundle.endDate : data.endDate;
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    }
    if (data.price !== undefined) {
      const listTotal = await this.validation.checkItems(
        bundle.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      );
      this.validation.assertPriceWithinList(data.price, listTotal);
    }
    return this.repository.update(id, data);
  }
}
