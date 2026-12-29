import { Inject, Injectable } from '@nestjs/common';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../services/report-scope.service';
import { addMonths, buildMeta, groupRevenue, sumRevenue, toVnDay, vnDayStart } from '../utils/report-calculations';
import {
  daysBetween,
  isPreSeasonWindow,
  lastYearMonthOf,
  PEAK_SEASON_INDEX,
  sameMonthForecast,
  seasonalIndexOf,
} from '../utils/stock-calculations';
import { explainSeasonal } from '../utils/stock-explanations';
import { parseReportConfig } from './get-break-even.use-case';

export type SeasonalProposalStatus =
  | 'CO_DE_XUAT'
  | 'CHUA_DU_DU_LIEU'
  | 'KHONG_PHAI_THANG_CAO_DIEM'
  | 'NGOAI_KY_TRUOC_MUA';

export interface SeasonalForecastInput {
  month?: string;
  storeId?: string;
  asOf?: string;
}

const NOTES: Record<SeasonalProposalStatus, string> = {
  CO_DE_XUAT: 'Đề xuất dùng khuyến mãi loại PERCENTAGE theo danh mục; người quản lý tự quyết có tạo hay không.',
  CHUA_DU_DU_LIEU: 'Chưa đủ dữ liệu để đề xuất (cần ít nhất 12 tháng có doanh thu quanh tháng cùng kỳ năm trước).',
  KHONG_PHAI_THANG_CAO_DIEM: `Tháng này năm trước không cao hơn trung bình ${PEAK_SEASON_INDEX} lần nên không phải dịp cao điểm.`,
  NGOAI_KY_TRUOC_MUA: 'Chưa trong kỳ 4–6 tuần trước tháng cao điểm nên chưa đưa đề xuất.',
};

const PAST_PRE_SEASON_NOTE = 'Đã quá kỳ 4–6 tuần trước tháng cao điểm nên không đưa đề xuất.';

// R14: dự báo theo cùng kỳ năm trước × (1 + G6); đề xuất kích cầu chỉ khi là tháng cao điểm, đúng kỳ và đủ dữ liệu
@Injectable()
export class GetSeasonalForecastUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: SeasonalForecastInput, now = new Date()) {
    const today = toVnDay(now);
    const asOfDay = input.asOf ?? today;
    const month = input.month ?? addMonths(asOfDay.slice(0, 7), 1);
    const lastYearMonth = lastYearMonthOf(month);
    const base = await this.scope.filter(userId, { storeId: input.storeId }, now);
    const config = parseReportConfig(await this.repository.reportConfig());
    const filter = { storeIds: base.storeIds, employeeId: base.employeeId };

    const seriesFrom = addMonths(lastYearMonth, -11);
    const rows = await this.repository.revenueSeries(
      { ...filter, from: vnDayStart(`${seriesFrom}-01`), to: vnDayStart(`${addMonths(lastYearMonth, 1)}-01`) },
      'month',
    );
    const byMonth = new Map(groupRevenue(rows, 'month').map((r) => [r.period, r.netRevenue]));
    const series = Array.from({ length: 12 }, (_, i) => byMonth.get(addMonths(seriesFrom, i)) ?? 0);
    const lastYearRevenue = byMonth.get(lastYearMonth) ?? 0;
    const index = seasonalIndexOf(lastYearRevenue, series);
    const forecast = lastYearRevenue > 0 ? sameMonthForecast(lastYearRevenue, config.seasonalGrowth) : null;

    const categories = lastYearRevenue
      ? await this.repository.categoryRevenue({
          ...filter,
          from: vnDayStart(`${lastYearMonth}-01`),
          to: vnDayStart(`${addMonths(lastYearMonth, 1)}-01`),
        })
      : [];
    const topCategories = categories.slice(0, 3).map((c) => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      lastYearRevenue: Math.round(c.revenue),
      forecast: sameMonthForecast(c.revenue, config.seasonalGrowth),
    }));

    let status: SeasonalProposalStatus;
    if (index === null || forecast === null) status = 'CHUA_DU_DU_LIEU';
    else if (index < PEAK_SEASON_INDEX) status = 'KHONG_PHAI_THANG_CAO_DIEM';
    else status = isPreSeasonWindow(asOfDay, month) ? 'CO_DE_XUAT' : 'NGOAI_KY_TRUOC_MUA';
    const proposals =
      status === 'CO_DE_XUAT'
        ? topCategories.slice(0, 2).map((c) => ({
            basis: `Tháng ${lastYearMonth} danh mục ${c.categoryName} đạt ${Math.round(c.lastYearRevenue / 1_000_000)} tr, tháng này cao điểm gấp ${String(index).replace('.', ',')} lần trung bình`,
            createWith: {
              promotionType: 'PERCENTAGE',
              scope: 'category',
              categoryId: c.categoryId,
              categoryName: c.categoryName,
              note: `Chuẩn bị khuyến mãi giảm % cho danh mục ${c.categoryName} trước tháng ${month}`,
            },
          }))
        : [];

    return {
      month,
      lastYearMonth,
      asOf: asOfDay,
      growth: config.seasonalGrowth,
      growthSource: config.seasonalGrowthSource,
      lastYearRevenue: Math.round(lastYearRevenue),
      seasonalIndex: index,
      isPeakMonth: index !== null && index >= PEAK_SEASON_INDEX,
      forecastRevenue: forecast,
      topCategories,
      proposalStatus: status,
      proposalNote: status === 'NGOAI_KY_TRUOC_MUA' && daysBetween(asOfDay, `${month}-01`) < 28 ? PAST_PRE_SEASON_NOTE : NOTES[status],
      proposals,
      explanation: explainSeasonal({
        month,
        lastYearMonth,
        lastYearRevenue,
        index,
        forecast,
        growth: config.seasonalGrowth,
      }),
      meta: buildMeta(proposals.length ? 'de_xuat' : 'tri_thuc', [], config.seasonalGrowthSource === 'mac_dinh' ? ['G6'] : [], `cùng kỳ ${lastYearMonth}`),
    };
  }
}
