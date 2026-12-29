import { Inject, Injectable } from '@nestjs/common';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import {
  IReportRepository,
  REPORT_REPOSITORY,
  ReportFilter,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeInput, ReportScopeService } from '../services/report-scope.service';
import {
  averageOrderValueOf,
  buildMeta,
  changePercent,
  comparisonRange,
  grossProfitOf,
  groupRevenue,
  PeriodKind,
  percent,
  splitRevenueChange,
  sumOutcomes,
  sumRevenue,
  withOrderMetrics,
} from '../utils/report-calculations';
import { explainRevenueChange } from '../utils/report-explanations';
import { hideRevenueProfit, PROFIT_PERMISSION } from '../utils/profit-visibility';

export type RevenuePeriod = PeriodKind;
export type RevenueCompare = 'previous' | 'last_year';

const seriesGrain = (period: RevenuePeriod) => (period === 'day' || period === 'week' ? 'day' : 'month');

@Injectable()
export class GetRevenueReportUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
  ) {}

  async execute(
    userId: string,
    input: ReportScopeInput & { period?: RevenuePeriod; compare?: RevenueCompare },
    now = new Date(),
  ) {
    const report = await this.build(userId, input, now);
    const permissions = await this.getPermissions.execute(userId);
    if (permissions.includes(PROFIT_PERMISSION)) return report;
    return hideRevenueProfit(report);
  }

  private async build(
    userId: string,
    input: ReportScopeInput & { period?: RevenuePeriod; compare?: RevenueCompare },
    now: Date,
  ) {
    const period = input.period ?? 'day';
    const filter = await this.scope.filter(userId, input, now);
    const [current, categories] = await Promise.all([
      this.load(filter, period),
      this.repository.categoryRevenue(filter),
    ]);
    const categoryTotal = categories.reduce((s, c) => s + c.revenue, 0);
    const result = {
      period,
      from: filter.fromDay,
      to: filter.toDay,
      rows: current.rows,
      totals: current.totals,
      categories: categories.map((c) => ({ ...c, percent: percent(c.revenue, categoryTotal) })),
    };
    if (!input.compare) return { ...result, meta: buildMeta('thong_tin', ['F1', 'F2', 'F3', 'F4']) };

    const range = comparisonRange(filter.fromDay, filter.toDay, input.compare);
    const previous = await this.load(await this.scope.filter(userId, { ...input, ...range }, now), period);
    const split = splitRevenueChange(current.totals, previous.totals);
    return {
      ...result,
      meta: buildMeta(
        'tri_thuc',
        ['F1', 'F2', 'F3', 'F4', 'F5'],
        [],
        input.compare === 'last_year' ? 'cùng khoảng năm trước' : 'khoảng liền trước cùng độ dài',
      ),
      comparison: {
        mode: input.compare,
        from: range.from,
        to: range.to,
        totals: previous.totals,
        change: {
          orders: changePercent(current.totals.orders, previous.totals.orders),
          netRevenue: changePercent(current.totals.netRevenue, previous.totals.netRevenue),
          grossProfit: changePercent(current.totals.grossProfit, previous.totals.grossProfit),
          averageOrderValue: changePercent(
            current.totals.averageOrderValue,
            previous.totals.averageOrderValue,
          ),
          cancelRate: changePercent(current.totals.cancelRate, previous.totals.cancelRate),
        },
        breakdown: {
          totalChange: split.totalChange,
          byOrders: split.byOrders,
          byAverageOrderValue: split.byAverageOrderValue,
          ordersChange: changePercent(current.totals.orders, previous.totals.orders),
          averageOrderValueChange: changePercent(
            averageOrderValueOf(current.totals.netRevenue, current.totals.orders),
            averageOrderValueOf(previous.totals.netRevenue, previous.totals.orders),
          ),
        },
        explanation: explainRevenueChange(current.totals, previous.totals, split),
      },
    };
  }

  private async load(filter: ReportFilter, period: RevenuePeriod) {
    const grain = seriesGrain(period);
    const [series, outcomes] = await Promise.all([
      this.repository.revenueSeries(filter, grain),
      this.repository.orderOutcomes(filter, grain),
    ]);
    const grouped = groupRevenue(series, period);
    const totals = sumRevenue(grouped);
    return {
      rows: withOrderMetrics(grouped, outcomes, period),
      totals: {
        ...totals,
        averageOrderValue: totals.orders ? Math.round(totals.revenue / totals.orders) : 0,
        grossMargin: grossProfitOf(totals.netRevenue, totals.cost).grossMargin,
        ...sumOutcomes(outcomes),
      },
    };
  }
}
