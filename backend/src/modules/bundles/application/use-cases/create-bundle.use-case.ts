import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { BundleChannel, BundleEntity } from '../../domain/entities/bundle.entity';
import {
  BUNDLE_REPOSITORY,
  BundleItemInput,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';
import { BundleValidationService } from '../services/bundle-validation.service';

export interface CreateBundleInput {
  code: string;
  name: string;
  price: number;
  isActive?: boolean;
  startDate?: Date | null;
  endDate?: Date | null;
  channels?: BundleChannel;
  imageUrl?: string | null;
  items: BundleItemInput[];
}

@Injectable()
export class CreateBundleUseCase {
  constructor(
    @Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository,
    private readonly validation: BundleValidationService,
  ) {}

  async execute(input: CreateBundleInput): Promise<BundleEntity> {
    if (input.startDate && input.endDate && input.startDate > input.endDate) {
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    }
    if (await this.repository.codeExists(input.code)) {
      throw new ConflictException('Mã combo đã tồn tại');
    }
    const listTotal = await this.validation.checkItems(
      input.items,
      input.items.map((i) => i.variantId),
    );
    this.validation.assertPriceWithinList(input.price, listTotal);

    const { items, ...data } = input;
    return this.repository.create(data, items);
  }
}
