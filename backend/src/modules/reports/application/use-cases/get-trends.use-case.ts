import { Inject, Injectable } from '@nestjs/common';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import {
  IReportRepository,
  REPORT_REPOSITORY,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeInput, ReportScopeService } from '../services/report-scope.service';
import {
  buildMeta,
  changePercent,
  compareByKey,
  comparisonRange,
  groupRevenue,
  hourBandsOf,
} from '../utils/report-calculations';
import { explainTrendShift } from '../utils/report-explanations';
import { hideTrendsProfit, PROFIT_PERMISSION } from '../utils/profit-visibility';

@Injectable()
export class GetTrendsUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
  ) {}

  async execute(userId: string, input: ReportScopeInput & { granularity?: 'day' | 'month'; compare?: 'previous' | 'last_year' }, now = new Date()) {
    const report = await this.build(userId, input, now);
    const permissions = await this.getPermissions.execute(userId);
    if (permissions.includes(PROFIT_PERMISSION)) return report;
    return hideTrendsProfit(report);
  }

  private async build(
    userId: string,
    input: ReportScopeInput & { granularity?: 'day' | 'month'; compare?: 'previous' | 'last_year' },
    now: Date,
  ) {
    const granularity = input.granularity ?? 'month';
    const filter = await this.scope.filter(userId, input, now);
    const [series, categories, categorySeries, heatmap] = await Promise.all([
      this.repository.revenueSeries(filter, granularity),
      this.repository.categoryRevenue(filter),
      this.repository.categorySeries(filter, granularity),
      this.repository.salesHeatmap(filter),
    ]);
    const total = categories.reduce((s, c) => s + c.revenue, 0);
    const comparison = input.compare
      ? await this.compare(userId, input, input.compare, total, categories, heatmap, now)
      : undefined;
    return {
      granularity,
      from: filter.fromDay,
      to: filter.toDay,
      revenueSeries: groupRevenue(series, granularity).map((r) => ({
        period: r.period,
        orders: r.orders,
        revenue: r.netRevenue,
        grossProfit: r.grossProfit,
      })),
      categories: categories.map((c) => ({
        ...c,
        percent: total ? Math.round((c.revenue / total) * 1000) / 10 : 0,
      })),
      categorySeries,
      heatmap,
      ...(comparison ? { comparison } : {}),
      meta: comparison
        ? buildMeta('tri_thuc', ['F1', 'F3'], [], comparison.comparedTo)
        : buildMeta('thong_tin', ['F1', 'F3']),
    };
  }

  // So danh mục và khung giờ (2 tiếng) với kỳ liền trước / cùng kỳ năm trước, chỉ ra chỗ lệch nhiều nhất
  private async compare(
    userId: string,
    input: ReportScopeInput,
    mode: 'previous' | 'last_year',
    currentTotal: number,
    categories: { categoryId: string; categoryName: string; revenue: number }[],
    heatmap: { hour: number; revenue: number }[],
    now: Date,
  ) {
    const filter = await this.scope.filter(userId, input, now);
    const range = comparisonRange(filter.fromDay, filter.toDay, mode);
    const previousFilter = await this.scope.filter(userId, { ...input, ...range }, now);
    const [prevCategories, prevHeatmap] = await Promise.all([
      this.repository.categoryRevenue(previousFilter),
      this.repository.salesHeatmap(previousFilter),
    ]);
    const previousTotal = prevCategories.reduce((s, c) => s + c.revenue, 0);
    const categoryChanges = compareByKey(
      categories.map((c) => ({ key: c.categoryId, name: c.categoryName, amount: c.revenue })),
      prevCategories.map((c) => ({ key: c.categoryId, name: c.categoryName, amount: c.revenue })),
    );
    const bandChanges = compareByKey(hourBandsOf(heatmap), hourBandsOf(prevHeatmap)).sort(
      (a, b) => Number(a.key) - Number(b.key),
    );
    const bySize = [...bandChanges].sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    return {
      mode,
      from: range.from,
      to: range.to,
      comparedTo: mode === 'last_year' ? 'cùng khoảng năm trước' : 'khoảng liền trước cùng độ dài',
      totals: { revenue: currentTotal, previousRevenue: previousTotal, changePercent: changePercent(currentTotal, previousTotal) },
      categories: categoryChanges.map((c) => ({
        categoryId: c.key,
        categoryName: c.name,
        revenue: c.amount,
        previousRevenue: c.previousAmount,
        change: c.change,
        changePercent: c.changePercent,
      })),
      hourBands: bandChanges.map((b) => ({
        band: b.name,
        revenue: b.amount,
        previousRevenue: b.previousAmount,
        change: b.change,
        changePercent: b.changePercent,
      })),
      explanation: explainTrendShift(currentTotal, previousTotal, categoryChanges, bySize),
    };
  }
}
