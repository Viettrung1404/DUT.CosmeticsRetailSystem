import { Inject, Injectable } from '@nestjs/common';
import {
  IReportRepository,
  REPORT_REPOSITORY,
  ReportFilter,
  StoreRow,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeInput, ReportScopeService } from '../services/report-scope.service';
import {
  addMonths,
  buildMeta,
  computeBreakEven,
  daysInMonthOf,
  grossProfitOf,
  groupRevenue,
  sumRevenue,
  toVnDay,
  vnDayStart,
} from '../utils/report-calculations';
import { formatMoney } from '../utils/report-explanations';
import { DEFAULT_SEASONAL_GROWTH } from '../utils/stock-calculations';

// Giả định G5: chi phí cố định mỗi cửa hàng mỗi tháng và tỷ lệ hoa hồng khi settings.report_config chưa có
export const DEFAULT_FIXED_COST = 75_500_000;
export const DEFAULT_COMMISSION_RATE = 0.02;

export interface ReportConfig {
  fixedCostPerStoreMonthly: number;
  commissionRate: number;
  // G6: mức tăng so cùng kỳ năm trước (0.1 = +10%)
  seasonalGrowth: number;
  // { "2026-11": { "<id hoặc mã cửa hàng>": số tiền } }
  monthlyTargets: Record<string, Record<string, number>>;
  fixedCostSource: 'settings' | 'mac_dinh';
  commissionSource: 'settings' | 'mac_dinh';
  seasonalGrowthSource: 'settings' | 'mac_dinh';
}

const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isRate = (v: unknown): v is number => isAmount(v) && v < 1;
const isGrowth = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > -1 && v < 10;

export const parseReportConfig = (raw: unknown): ReportConfig => {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const targets: Record<string, Record<string, number>> = {};
  if (obj.monthlyTargets && typeof obj.monthlyTargets === 'object') {
    for (const [month, byStore] of Object.entries(obj.monthlyTargets as Record<string, unknown>)) {
      if (!byStore || typeof byStore !== 'object') continue;
      const valid = Object.entries(byStore as Record<string, unknown>).filter(([, v]) => isAmount(v));
      if (valid.length) targets[month] = Object.fromEntries(valid) as Record<string, number>;
    }
  }
  return {
    fixedCostPerStoreMonthly: isAmount(obj.fixedCostPerStoreMonthly) ? obj.fixedCostPerStoreMonthly : DEFAULT_FIXED_COST,
    commissionRate: isRate(obj.commissionRate) ? obj.commissionRate : DEFAULT_COMMISSION_RATE,
    seasonalGrowth: isGrowth(obj.seasonalGrowth) ? obj.seasonalGrowth : DEFAULT_SEASONAL_GROWTH,
    monthlyTargets: targets,
    fixedCostSource: isAmount(obj.fixedCostPerStoreMonthly) ? 'settings' : 'mac_dinh',
    commissionSource: isRate(obj.commissionRate) ? 'settings' : 'mac_dinh',
    seasonalGrowthSource: isGrowth(obj.seasonalGrowth) ? 'settings' : 'mac_dinh',
  };
};

const vnNum = (v: number) => String(v).replace('.', ',');
const pct = (ratio: number) => `${vnNum(Math.round(ratio * 1000) / 10)}%`;

type MarginSource = 'thang_nay' | 'thang_truoc' | 'khong_co';

@Injectable()
export class GetBreakEvenUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: { month?: string; storeId?: string }, now = new Date()) {
    const today = toVnDay(now);
    const currentMonth = today.slice(0, 7);
    const month = input.month ?? currentMonth;
    const daysInMonth = daysInMonthOf(month);
    const daysElapsed = month > currentMonth ? 0 : month === currentMonth ? Number(today.slice(8, 10)) : daysInMonth;

    const scopeInput: ReportScopeInput = {
      from: `${month}-01`,
      to: `${month}-${String(Math.max(daysElapsed, 1)).padStart(2, '0')}`,
      storeId: input.storeId,
    };
    const base = await this.scope.filter(userId, scopeInput, now);
    const config = parseReportConfig(await this.repository.reportConfig());
    const stores = (await this.repository.listStores(input.storeId ? [input.storeId] : base.storeIds)).filter(
      (s) => s.isActive && s.type !== 'WAREHOUSE',
    );

    const rows = await Promise.all(
      stores.map((store) => this.forStore(store, base, month, daysElapsed, daysInMonth, config)),
    );

    // Cửa hàng chưa từng bán tới tháng đó (chưa mở) không có biên gộp nên không tính vào mốc toàn chuỗi
    const counted = rows.filter((r) => r.marginSource !== 'khong_co');
    const totalNet = rows.reduce((s, r) => s + r.netRevenue, 0);
    const totalCost = rows.reduce((s, r) => s + r.cost, 0);
    const totalMargin = grossProfitOf(totalNet, totalCost);
    const targets = rows.map((r) => r.target).filter((t): t is number => t !== null);
    const fixedCost = config.fixedCostPerStoreMonthly * counted.length;
    // Hòa vốn toàn chuỗi = tổng hòa vốn từng cửa hàng (mỗi cửa hàng một biên gộp riêng)
    const totalBreakEven = counted.length && counted.every((r) => r.breakEvenRevenue !== null)
      ? counted.reduce((s, r) => s + (r.breakEvenRevenue ?? 0), 0)
      : null;
    const totalProgress = computeBreakEven({
      breakEvenOverride: totalBreakEven,
      netRevenue: totalNet,
      marginRatio: totalMargin.grossMargin,
      fixedCost,
      commissionRate: config.commissionRate,
      daysElapsed,
      daysInMonth,
      target: targets.length ? targets.reduce((s, t) => s + t, 0) : null,
    });

    const usedDefault = config.fixedCostSource === 'mac_dinh' || config.commissionSource === 'mac_dinh';
    return {
      month,
      asOf: today,
      daysInMonth,
      daysElapsed,
      daysRemaining: Math.max(0, daysInMonth - daysElapsed),
      config: {
        fixedCostPerStoreMonthly: config.fixedCostPerStoreMonthly,
        fixedCostSource: config.fixedCostSource,
        commissionRate: config.commissionRate,
        commissionSource: config.commissionSource,
      },
      stores: rows.map(({ cost: _cost, ...rest }) => rest),
      total: {
        storeCount: counted.length,
        netRevenue: Math.round(totalNet),
        grossProfit: totalMargin.grossProfit,
        grossMargin: totalMargin.grossMargin,
        fixedCost,
        ...totalProgress,
      },
      meta: buildMeta('tri_thuc', ['F1', 'F2', 'F3', 'F6'], usedDefault ? ['G5'] : []),
    };
  }

  private async forStore(
    store: StoreRow,
    base: ReportFilter,
    month: string,
    daysElapsed: number,
    daysInMonth: number,
    config: ReportConfig,
  ) {
    const filter = { ...base, storeIds: [store.id] };
    const current = daysElapsed > 0 ? await this.monthTotals(filter) : { netRevenue: 0, cost: 0 };
    let margin = grossProfitOf(current.netRevenue, current.cost);
    let marginSource: MarginSource = current.netRevenue > 0 ? 'thang_nay' : 'khong_co';
    if (current.netRevenue <= 0) {
      // Chưa bán gì trong tháng: lấy biên gộp tháng trước để vẫn tính được điểm hòa vốn
      const previousMonth = addMonths(month, -1);
      const previous = await this.monthTotals({
        ...filter,
        from: vnDayStart(`${previousMonth}-01`),
        to: vnDayStart(`${month}-01`),
      });
      if (previous.netRevenue > 0) {
        margin = grossProfitOf(previous.netRevenue, previous.cost);
        marginSource = 'thang_truoc';
      }
    }
    const byStore = config.monthlyTargets[month];
    const target = byStore?.[store.id] ?? byStore?.[store.code] ?? null;
    const progress = computeBreakEven({
      netRevenue: current.netRevenue,
      marginRatio: margin.grossMargin,
      fixedCost: config.fixedCostPerStoreMonthly,
      commissionRate: config.commissionRate,
      daysElapsed,
      daysInMonth,
      target,
    });
    return {
      storeId: store.id,
      code: store.code,
      name: store.name,
      netRevenue: Math.round(current.netRevenue),
      cost: current.cost,
      grossProfit: grossProfitOf(current.netRevenue, current.cost).grossProfit,
      grossMargin: margin.grossMargin,
      marginSource,
      fixedCost: config.fixedCostPerStoreMonthly,
      commissionRate: config.commissionRate,
      ...progress,
      explanation: this.explain(store, current.netRevenue, margin.grossMargin, marginSource, progress, daysElapsed, daysInMonth, config),
    };
  }

  private async monthTotals(filter: ReportFilter) {
    const rows = await this.repository.revenueSeries(filter, 'month');
    const total = sumRevenue(groupRevenue(rows, 'month'));
    return { netRevenue: total.netRevenue, cost: total.cost };
  }

  private explain(
    store: StoreRow,
    netRevenue: number,
    margin: number,
    marginSource: MarginSource,
    progress: ReturnType<typeof computeBreakEven>,
    daysElapsed: number,
    daysInMonth: number,
    config: ReportConfig,
  ): string {
    if (progress.breakEvenRevenue === null) {
      const why =
        marginSource === 'khong_co'
          ? 'chưa có doanh thu tháng này lẫn tháng trước để tính biên gộp'
          : `biên gộp ${pct(margin)} không đủ bù tỷ lệ hoa hồng ${pct(config.commissionRate)}`;
      return `${store.code}: chưa tính được điểm hòa vốn vì ${why}.`;
    }
    if (daysElapsed === 0) return `${store.code}: tháng chưa bắt đầu, điểm hòa vốn ${formatMoney(progress.breakEvenRevenue)}.`;
    const head = `${store.code} đã bán ${formatMoney(netRevenue)} / hòa vốn ${formatMoney(progress.breakEvenRevenue)} sau ${daysElapsed}/${daysInMonth} ngày`;
    if (daysElapsed >= daysInMonth) return `${head}; cả tháng đạt ${vnNum(progress.achievedPercent ?? 0)}% hòa vốn.`;
    const need = progress.requiredPerRemainingDay
      ? `; cần bán ${formatMoney(progress.requiredPerRemainingDay)}/ngày trong ${daysInMonth - daysElapsed} ngày còn lại để hòa vốn`
      : '; đã vượt hòa vốn';
    return `${head}; giữ tốc độ này cuối tháng đạt ${vnNum(progress.projectedPercentOfBreakEven ?? 0)}% hòa vốn${need}.`;
  }
}
