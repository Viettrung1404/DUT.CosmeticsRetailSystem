import { Inject, Injectable } from '@nestjs/common';
import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import {
  IReportRepository,
  REPORT_REPOSITORY,
} from '../../domain/repositories/report.repository.interface';
import { visibleStores } from '../services/report-scope.service';

// Cửa hàng người xem được thấy theo phạm vi dữ liệu; dùng làm bộ chọn của các báo cáo
@Injectable()
export class ListStoresUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly getUserDataScope: GetUserDataScopeUseCase,
  ) {}

  async execute(userId: string, options: { warehousesOnly?: boolean } = {}) {
    // Cửa hàng xin hàng từ kho tổng nên phải thấy tên kho tổng dù kho không thuộc phạm vi của mình
    if (options.warehousesOnly) {
      const stores = await this.repository.listStores(undefined);
      return stores.filter((s) => s.type === 'WAREHOUSE' && s.isActive);
    }
    const scope = await this.getUserDataScope.execute(userId);
    return this.repository.listStores(visibleStores(scope));
  }
}
