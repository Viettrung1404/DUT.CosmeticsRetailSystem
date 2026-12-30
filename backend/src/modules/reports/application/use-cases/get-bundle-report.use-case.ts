import { Inject, Injectable } from '@nestjs/common';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import {
  IReportRepository,
  REPORT_REPOSITORY,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeInput, ReportScopeService } from '../services/report-scope.service';
import { omitProfit, PROFIT_PERMISSION } from '../utils/profit-visibility';

const round2 = (v: number) => Math.round(v * 100) / 100;

@Injectable()
export class GetBundleReportUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
  ) {}

  async execute(userId: string, input: ReportScopeInput) {
    const filter = await this.scope.filter(userId, input);
    const [rows, permissions] = await Promise.all([this.repository.bundleSales(filter), this.getPermissions.execute(userId)]);
    const canSeeProfit = permissions.includes(PROFIT_PERMISSION);
    const bundles = rows.map((r) => ({
      ...r,
      grossProfit: round2(r.revenue - r.cost),
      grossMargin: r.revenue > 0 ? round2(((r.revenue - r.cost) / r.revenue) * 100) : 0,
    }));
    const revenue = bundles.reduce((s, b) => s + b.revenue, 0);
    const cost = bundles.reduce((s, b) => s + b.cost, 0);
    const totals = {
      bundlesSold: bundles.reduce((s, b) => s + b.bundlesSold, 0),
      revenue: round2(revenue),
      cost: round2(cost),
      grossProfit: round2(revenue - cost),
    };
    return {
      from: filter.fromDay,
      to: filter.toDay,
      bundles: canSeeProfit ? bundles : bundles.map(omitProfit),
      totals: canSeeProfit ? totals : omitProfit(totals),
      meta: {
        revenueBasis: 'Doanh thu ghi nhận như báo cáo doanh thu: đơn POS lúc bán, đơn online lúc hoàn tất',
        lineRevenue: 'total_price - points_discount của các dòng bóc tách từ combo',
        ...(canSeeProfit ? { cost: 'Tổng unit_cost x số lượng của các món thành phần' } : {}),
        returnsIncluded: false,
      },
      explanation:
        'Mỗi lần bán combo được ghi thành từng dòng món thành phần cùng một nhóm; số combo bán là tổng số combo của các nhóm đó. Doanh thu là phần tiền combo đã chia về các món, chưa trừ hàng trả lại.',
    };
  }
}
