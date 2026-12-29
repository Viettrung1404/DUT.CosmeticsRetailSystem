import { Inject, Injectable } from '@nestjs/common';
import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import {
  IReportRepository,
  REPORT_REPOSITORY,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeService, visibleStores } from '../services/report-scope.service';
import {
  addDays,
  buildMeta,
  changePercent,
  fillDays,
  groupRevenue,
  percent,
  sumOutcomes,
  sumRevenue,
  toVnDay,
  vnDayStart,
} from '../utils/report-calculations';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { formatMoney } from '../utils/report-explanations';
import { ALERT_PERMISSIONS, buildDashboardAlerts, hasAny } from '../utils/dashboard-alerts';
import { omitProfit, PROFIT_PERMISSION } from '../utils/profit-visibility';
import { GetBreakEvenUseCase } from './get-break-even.use-case';
import { GetCashOutflowUseCase } from './get-cash-outflow.use-case';
import { GetDeadStockUseCase } from './get-dead-stock.use-case';
import { StockAnalysisService } from '../services/stock-analysis.service';

const SAME_WEEKDAY_COUNT = 4;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Giả định G12: số liệu của hôm nay chỉ là số cuối cùng sau giờ này
export const DAILY_CLOSING_TIME = '20:30';

const closingMinutes = () => {
  const [h, m] = DAILY_CLOSING_TIME.split(':').map(Number);
  return h * 60 + m;
};

// 300 → "5 giờ 0 phút"; dưới 1 giờ → "45 phút"
export const formatTimeToClose = (minutes: number): string => {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  return hours >= 1 ? `${hours} giờ ${total % 60} phút` : `${total} phút`;
};

const WEEKDAY_LABELS = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];

// Hòa vốn suy ngược được biên lãi nên chỉ người có quyền xem doanh thu / lợi nhuận mới thấy
const BREAK_EVEN_PERMISSION = 'REPORT_REVENUE';

export const explainDailyTarget = (
  revenue: number,
  usualDayRevenue: number,
  usualDayLabel: string,
  remainingToBreakEven: number | null,
): string => {
  const parts: string[] = [];
  if (usualDayRevenue > 0) {
    parts.push(
      revenue >= usualDayRevenue
        ? `Đã vượt mức ${usualDayLabel} bình thường ${formatMoney(revenue - usualDayRevenue)}`
        : `Còn ${formatMoney(usualDayRevenue - revenue)} nữa thì bằng mức ${usualDayLabel} bình thường`,
    );
  } else {
    parts.push(`Chưa có số liệu ${usualDayLabel} các tuần trước để so`);
  }
  if (remainingToBreakEven !== null) {
    parts.push(remainingToBreakEven > 0 ? `còn ${formatMoney(remainingToBreakEven)} nữa là hòa vốn ngày` : 'đã đạt hòa vốn ngày');
  }
  return `${parts.join('; ')}.`;
};

const average = (values: number[]) => Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;

interface DayFigures {
  date: string;
  revenue: number;
  orders: number;
  averageOrderValue: number;
  placedOrders: number;
  cancelledOrders: number;
  newCustomers: number;
}

@Injectable()
export class GetDashboardUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
    private readonly getUserDataScope: GetUserDataScopeUseCase,
    private readonly breakEven: GetBreakEvenUseCase,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
    private readonly stockAnalysis: StockAnalysisService,
    private readonly deadStock: GetDeadStockUseCase,
    private readonly cashOutflow: GetCashOutflowUseCase,
  ) {}

  async execute(userId: string, now: Date = new Date()) {
    const today = toVnDay(now);
    const yesterday = addDays(today, -1);
    const vnClock = new Date(now.getTime() + VN_OFFSET_MS);
    const minutesNow = vnClock.getUTCHours() * 60 + vnClock.getUTCMinutes();
    const isFinal = minutesNow >= closingMinutes();
    const minutesToClose = isFinal ? 0 : closingMinutes() - minutesNow;

    const weekFromDay = addDays(today, -6);
    const week = await this.scope.filter(userId, { from: weekFromDay, to: today }, now);
    const stores = visibleStores(await this.getUserDataScope.execute(userId));
    const elapsedMs = now.getTime() - vnDayStart(today).getTime();

    // Số liệu một ngày trong khoảng [0h, 0h + durationMs); hôm nay chỉ tính tới giờ hiện tại
    const measure = async (day: string, durationMs: number): Promise<DayFigures> => {
      const from = vnDayStart(day);
      const f = { ...week, from, to: new Date(from.getTime() + durationMs) };
      const [rows, outcomes, fresh] = await Promise.all([
        this.repository.revenueSeries(f, 'day'),
        this.repository.orderOutcomes(f, 'day'),
        this.repository.newCustomers(f.from, f.to, stores),
      ]);
      const total = sumRevenue(groupRevenue(rows, 'day'));
      const { placedOrders, cancelledOrders } = sumOutcomes(outcomes);
      return {
        date: day,
        revenue: total.netRevenue,
        orders: total.orders,
        averageOrderValue: total.orders ? Math.round(total.revenue / total.orders) : 0,
        placedOrders: placedOrders - cancelledOrders,
        cancelledOrders,
        newCustomers: fresh,
      };
    };
    const sameWeekdaysOf = (day: string) =>
      Promise.all(
        Array.from({ length: SAME_WEEKDAY_COUNT }, (_, i) => addDays(day, -7 * (i + 1))).map((d) =>
          measure(d, day === today ? elapsedMs : DAY_MS),
        ),
      );

    const permissionsJob = this.getPermissions.execute(userId);
    const [dayRows, channels, topProducts, pending, lowStock, now0, todayWeekdays, previous, previousWeekdays, monthly, usualDays, permissions, alerts] =
      await Promise.all([
        this.repository.revenueSeries(week, 'day'),
        this.repository.revenueByChannel(week),
        this.repository.productSales(week, 5),
        this.repository.pendingOrders(stores),
        this.repository.lowStockCount(stores),
        measure(today, elapsedMs),
        sameWeekdaysOf(today),
        measure(yesterday, DAY_MS),
        sameWeekdaysOf(yesterday),
        this.breakEven.execute(userId, { month: today.slice(0, 7) }, now),
        Promise.all(
          Array.from({ length: SAME_WEEKDAY_COUNT }, (_, i) => addDays(today, -7 * (i + 1))).map((d) => measure(d, DAY_MS)),
        ),
        permissionsJob,
        permissionsJob.then((granted) => this.alerts(userId, granted, stores, now, vnDayStart(today))),
      ]);

    const channelTotal = channels.reduce((s, c) => s + c.revenue, 0);
    const { date: _d, ...todayFigures } = now0;
    const { date: _p, ...previousFigures } = previous;

    const dailyOf = (monthTotal: number | null) => (monthTotal === null ? null : Math.round(monthTotal / monthly.daysInMonth));
    const dailyBreakEven = dailyOf(monthly.total.breakEvenRevenue);
    const dailyTarget = dailyOf(monthly.total.target);
    const canSeeBreakEven = permissions.includes(BREAK_EVEN_PERMISSION);
    const usualDayRevenue = Math.round(average(usualDays.map((d) => d.revenue)));
    const usualDayLabel = WEEKDAY_LABELS[new Date(`${today}T00:00:00Z`).getUTCDay()];
    const remainingToBreakEven = dailyBreakEven === null ? null : Math.max(0, dailyBreakEven - now0.revenue);
    const target = {
      ...(canSeeBreakEven
        ? {
            dailyBreakEven,
            achievedPercent: dailyBreakEven ? percent(now0.revenue, dailyBreakEven) : null,
            remainingToBreakEven,
          }
        : {}),
      usualDayRevenue,
      remainingToUsual: Math.max(0, usualDayRevenue - now0.revenue),
      usualDayLabel,
      ...(dailyTarget !== null
        ? { dailyTarget, remainingToTarget: Math.max(0, dailyTarget - now0.revenue) }
        : {}),
      explanation: explainDailyTarget(now0.revenue, usualDayRevenue, usualDayLabel, canSeeBreakEven ? remainingToBreakEven : null),
    };

    return {
      date: today,
      reportingDay: {
        closingTime: DAILY_CLOSING_TIME,
        isFinal,
        minutesToClose,
        notice: isFinal
          ? null
          : `Chưa phải số liệu cuối cùng — còn ${formatTimeToClose(minutesToClose)} nữa (${DAILY_CLOSING_TIME}) mới có thống kê đầy đủ của hôm nay.`,
      },
      previousDay: {
        date: yesterday,
        ...previousFigures,
        comparison: this.compare(previous, previousWeekdays, '24:00'),
      },
      today: { ...todayFigures, isFinal, target },
      comparison: this.compare(now0, todayWeekdays, vnClock.toISOString().slice(11, 16)),
      meta: buildMeta(
        'thong_tin',
        ['F1', 'F4', 'F6'],
        ['G12', ...monthly.meta.assumptions],
        'cùng thứ tuần trước và trung bình 4 cùng thứ trước; hôm nay tính tới cùng giờ, hôm qua tính trọn ngày',
      ),
      last7Days: fillDays(groupRevenue(dayRows, 'day'), weekFromDay, today).map((r) => ({
        date: r.period,
        orders: r.orders,
        revenue: r.netRevenue,
      })),
      topProducts: permissions.includes(PROFIT_PERMISSION) ? topProducts : topProducts.map(omitProfit),
      channelShare: channels.map((c) => ({
        channel: c.channel,
        orders: c.orders,
        revenue: c.revenue,
        percent: channelTotal ? Math.round((c.revenue / channelTotal) * 1000) / 10 : 0,
      })),
      alerts,
      pendingOrders: pending,
      lowStockVariants: lowStock,
    };
  }

  private async alerts(userId: string, permissions: string[], stores: string[] | undefined, now: Date, todayStart: Date) {
    const wantsStock = hasAny(permissions, ALERT_PERMISSIONS.stock);
    const wantsDebt = hasAny(permissions, ALERT_PERMISSIONS.debt);
    const coverageJob = wantsStock ? this.stockAnalysis.coverage(userId, {}, now) : undefined;
    const [counts, coverage, dead, outflow] = await Promise.all([
      this.repository.alertCounts(stores, now, todayStart, {
        orders: hasAny(permissions, ALERT_PERMISSIONS.orders),
        transfers: hasAny(permissions, ALERT_PERMISSIONS.transfers),
        purchaseOrders: hasAny(permissions, ALERT_PERMISSIONS.purchaseOrders),
        posSessions: hasAny(permissions, ALERT_PERMISSIONS.posSessions),
      }),
      coverageJob ?? null,
      wantsStock ? this.deadStock.execute(userId, { limit: 1 }, now, coverageJob) : null,
      wantsDebt ? this.cashOutflow.execute(userId, { horizonDays: 1 }, now) : null,
    ]);
    return buildDashboardAlerts({
      permissions,
      counts,
      stock: coverage && dead ? { shortage: coverage.items.filter((i) => i.status === 'HET_HANG' || i.status === 'SAP_THIEU').length, urgentBatches: dead.summary.urgentBatches } : null,
      supplierDebt: outflow?.supplierDebt
        ? { overdueSuppliers: outflow.supplierDebt.overdueSuppliers, overdue: outflow.supplierDebt.overdue }
        : null,
    });
  }

  private compare(current: DayFigures, snapshots: DayFigures[], cutoffTime: string) {
    const [lastWeek] = snapshots;
    const averageOf = (pick: (s: DayFigures) => number) => average(snapshots.map(pick));
    const brief = ({ date, revenue, orders, placedOrders, newCustomers }: DayFigures) => ({
      date,
      revenue,
      orders,
      placedOrders,
      newCustomers,
    });
    return {
      cutoffTime,
      sameWeekdayLastWeek: brief(lastWeek),
      averageOfLast4SameWeekdays: {
        revenue: Math.round(averageOf((s) => s.revenue)),
        orders: averageOf((s) => s.orders),
        placedOrders: averageOf((s) => s.placedOrders),
        newCustomers: averageOf((s) => s.newCustomers),
      },
      change: {
        revenueVsLastWeek: changePercent(current.revenue, lastWeek.revenue),
        ordersVsLastWeek: changePercent(current.orders, lastWeek.orders),
        placedOrdersVsLastWeek: changePercent(current.placedOrders, lastWeek.placedOrders),
        revenueVsAverage: changePercent(current.revenue, averageOf((s) => s.revenue)),
        ordersVsAverage: changePercent(current.orders, averageOf((s) => s.orders)),
        placedOrdersVsAverage: changePercent(current.placedOrders, averageOf((s) => s.placedOrders)),
      },
    };
  }
}
