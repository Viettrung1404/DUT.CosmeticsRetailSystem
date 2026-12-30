import { Inject, Injectable } from '@nestjs/common';
import {
  IReportRepository,
  REPORT_REPOSITORY,
  StoreRow,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeInput, ReportScopeService } from '../services/report-scope.service';
import { buildMeta, DAY_MS, grossProfitOf, groupRevenue, sumRevenue } from '../utils/report-calculations';
import { capitalDaysOf, inventoryCapitalOf } from '../utils/stock-calculations';
import { explainCapital } from '../utils/stock-explanations';

// R8: vốn nằm trong tồn, vốn đã thu hồi, lãi gộp; chỉ người có REPORT_REVENUE (khai báo ở controller)
@Injectable()
export class GetInventoryCapitalUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: ReportScopeInput, now = new Date()) {
    const base = await this.scope.filter(userId, { from: input.from, to: input.to, storeId: input.storeId }, now);
    const days = Math.round((base.to.getTime() - base.from.getTime()) / DAY_MS);
    const [stockRows, stores] = await Promise.all([
      this.repository.stockRows(base.storeIds, base.from, base.to),
      this.repository.listStores(base.storeIds),
    ]);
    const retail = stores.filter((s) => s.isActive && s.type !== 'WAREHOUSE');
    const rows = await Promise.all(retail.map((store) => this.forStore(store, base, stockRows, days)));

    const total = rows.reduce(
      (t, r) => ({
        capital: t.capital + r.capitalInStock,
        netRevenue: t.netRevenue + r.netRevenue,
        recoveredCost: t.recoveredCost + r.recoveredCost,
      }),
      { capital: 0, netRevenue: 0, recoveredCost: 0 },
    );
    const warehouseCapital = inventoryCapitalOf(
      stockRows.filter((r) => r.storeType === 'WAREHOUSE').map((r) => ({ quantity: r.onHand, costPrice: r.costPrice })),
    );
    const totalMargin = grossProfitOf(total.netRevenue, total.recoveredCost);
    const totalCapitalDays = capitalDaysOf(total.capital, total.recoveredCost, days);
    return {
      from: base.fromDay,
      to: base.toDay,
      days,
      stores: rows,
      warehouse: { capitalInStock: warehouseCapital },
      total: {
        storeCount: rows.length,
        capitalInStock: total.capital,
        netRevenue: Math.round(total.netRevenue),
        recoveredCost: Math.round(total.recoveredCost),
        grossProfit: totalMargin.grossProfit,
        grossMargin: totalMargin.grossMargin,
        capitalDays: totalCapitalDays,
      },
      explanation:
        rows.length === 1
          ? rows[0].explanation
          : explainCapital({
              code: 'Toàn chuỗi',
              capital: total.capital,
              capitalDays: totalCapitalDays,
              netRevenue: total.netRevenue,
              recoveredCost: total.recoveredCost,
              grossProfit: totalMargin.grossProfit,
            }),
      meta: buildMeta('tri_thuc', ['F1', 'F2', 'F3', 'F12']),
    };
  }

  private async forStore(
    store: StoreRow,
    base: { from: Date; to: Date; employeeId?: string },
    stockRows: { storeId: string; onHand: number; costPrice: number }[],
    days: number,
  ) {
    const series = await this.repository.revenueSeries({ from: base.from, to: base.to, storeIds: [store.id] }, 'month');
    const sum = sumRevenue(groupRevenue(series, 'month'));
    const capital = inventoryCapitalOf(
      stockRows.filter((r) => r.storeId === store.id).map((r) => ({ quantity: r.onHand, costPrice: r.costPrice })),
    );
    const margin = grossProfitOf(sum.netRevenue, sum.cost);
    const capitalDays = capitalDaysOf(capital, sum.cost, days);
    return {
      storeId: store.id,
      code: store.code,
      name: store.name,
      capitalInStock: capital,
      capitalDays,
      netRevenue: Math.round(sum.netRevenue),
      recoveredCost: Math.round(sum.cost),
      grossProfit: margin.grossProfit,
      grossMargin: margin.grossMargin,
      explanation: explainCapital({
        code: store.code,
        capital,
        capitalDays,
        netRevenue: sum.netRevenue,
        recoveredCost: sum.cost,
        grossProfit: margin.grossProfit,
      }),
    };
  }
}
