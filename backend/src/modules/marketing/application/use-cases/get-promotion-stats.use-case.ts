import { Injectable } from '@nestjs/common';
import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { ReportClock } from '@modules/reports/application/services/report-clock.service';
import { visibleStores } from '@modules/reports/application/services/report-scope.service';
import { PROFIT_PERMISSION } from '@modules/reports/application/utils/profit-visibility';
import { formatMoney } from '@modules/reports/application/utils/report-explanations';
import { ManagePromotionsUseCase } from './manage-promotions.use-case';

const PROFIT_FORMULAS = ['F2', 'F3', 'F13', 'F14'];

@Injectable()
export class GetPromotionStatsUseCase {
  constructor(
    private readonly promotions: ManagePromotionsUseCase,
    private readonly getUserDataScope: GetUserDataScopeUseCase,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
    private readonly clock: ReportClock,
  ) {}

  async execute(userId: string, promotionId: string) {
    const [scope, permissions] = await Promise.all([
      this.getUserDataScope.execute(userId),
      this.getPermissions.execute(userId),
    ]);
    const stats = await this.promotions.promotionStats(promotionId, this.clock.now(), visibleStores(scope));
    if (permissions.includes(PROFIT_PERMISSION)) return stats;

    const {
      periodCost: _pc,
      periodGrossProfit: _pg,
      baselineCost: _bc,
      baselineGrossProfit: _bg,
      incrementalGrossProfit: _i,
      roi: _r,
      ...visible
    } = stats;
    const { days } = stats.period;
    return {
      ...visible,
      explanation: days
        ? `Doanh thu các món thuộc khuyến mãi ${formatMoney(stats.periodRevenue)} so với ${formatMoney(stats.baselineRevenue)} của ${days} ngày liền trước; tiền giảm ${formatMoney(stats.discountTotal)}.`
        : stats.explanation,
      limitations: stats.limitations.map((l) => l.replace(', lãi gộp tăng thêm chỉ phản ánh số bán trong đợt', '')),
      meta: { ...stats.meta, formulas: stats.meta.formulas.filter((f) => !PROFIT_FORMULAS.includes(f)) },
    };
  }
}
