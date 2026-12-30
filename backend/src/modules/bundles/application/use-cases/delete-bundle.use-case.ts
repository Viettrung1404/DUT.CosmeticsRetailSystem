import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BUNDLE_REPOSITORY,
  IBundleRepository,
} from '../../domain/repositories/bundle.repository.interface';

@Injectable()
export class DeleteBundleUseCase {
  constructor(@Inject(BUNDLE_REPOSITORY) private readonly repository: IBundleRepository) {}

  async execute(id: string): Promise<void> {
    if (!(await this.repository.findById(id))) {
      throw new NotFoundException('Không tìm thấy combo');
    }
    if ((await this.repository.countSoldLines(id)) > 0) {
      throw new ConflictException(
        'Combo đã có đơn bán, chỉ có thể ngừng bán (isActive = false), không xóa được',
      );
    }
    await this.repository.delete(id);
  }
}
