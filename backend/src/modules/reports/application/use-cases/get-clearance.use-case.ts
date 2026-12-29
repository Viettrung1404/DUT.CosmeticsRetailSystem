import { Inject, Injectable } from '@nestjs/common';
import {
  ClearancePromotionRow,
  ClearanceVariantRow,
  IReportRepository,
  REPORT_REPOSITORY,
} from '../../domain/repositories/report.repository.interface';
import { ReportScopeInput, ReportScopeService } from '../services/report-scope.service';
import { buildMeta, grossProfitOf, recoveryRateOf, toVnDay } from '../utils/report-calculations';
import { formatMoney } from '../utils/report-explanations';

export interface ClearanceInput extends ReportScopeInput {
  limit?: number;
}

// Đợt thanh lý = id khuyến mãi nằm trong settings.report_config.clearancePromotionIds
export const parseClearanceIds = (raw: unknown): string[] => {
  const list = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).clearancePromotionIds : undefined;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()))];
};

const vnNum = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const percentOf = (rate: number | null) => (rate === null ? null : Math.round(rate * 1000) / 10);

const explainCampaign = (
  name: string,
  revenue: number,
  cost: number,
  rate: number | null,
  units: number,
  remainingUnits: number,
  remainingCost: number,
): string => {
  if (units <= 0 && cost <= 0) return `Đợt ${name} chưa bán được hàng nào trong kỳ.`;
  if (rate === null) return `Đợt ${name} thu về ${formatMoney(revenue)}, chưa tính được % vốn thu hồi vì giá vốn bằng 0.`;
  const gap = revenue - cost;
  const verdict = gap < 0 ? `lỗ ${formatMoney(-gap)} vốn` : gap > 0 ? `lãi ${formatMoney(gap)} trên vốn` : 'vừa đủ vốn';
  const rest =
    remainingUnits > 0
      ? `; còn tồn ${remainingUnits} sản phẩm (vốn ${formatMoney(remainingCost)}) sẽ mất nếu hết hạn`
      : '';
  return `Đợt ${name} thu về ${formatMoney(revenue)} trên ${formatMoney(cost)} giá vốn = ${vnNum(rate * 100)}%: ${verdict} nhưng giải phóng ${units} sản phẩm${rest}.`;
};

// R12 (nửa thanh lý): F15 theo từng đợt và từng mã; tầng tri thức, không đề xuất phương án. Quyền REPORT_REVENUE khai báo ở controller
@Injectable()
export class GetClearanceUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: ClearanceInput, now = new Date()) {
    const base = await this.scope.filter(userId, input, now);
    const ids = parseClearanceIds(await this.repository.reportConfig());
    const meta = buildMeta('tri_thuc', ['F1', 'F2', 'F15']);
    if (!ids.length) {
      return {
        configured: false,
        promotionIds: [],
        missingPromotionIds: [],
        campaigns: [],
        total: null,
        explanation: 'Chưa đánh dấu đợt thanh lý nào trong cấu hình (settings report_config.clearancePromotionIds).',
        meta,
      };
    }

    const limit = input.limit ?? 50;
    const customRange = Boolean(input.from || input.to);
    const promotions = await this.repository.clearancePromotions(ids);
    const missing = ids.filter((id) => !promotions.some((p) => p.id === id));
    const campaigns = await Promise.all(
      promotions.map((p) => this.forCampaign(p, customRange ? { from: base.from, to: base.to } : null, base, now, limit)),
    );

    const sum = campaigns.reduce(
      (t, c) => ({
        units: t.units + c.units,
        revenue: t.revenue + c.netRevenue,
        cost: t.cost + c.cost,
        remainingUnits: t.remainingUnits + c.remainingUnits,
        remainingCost: t.remainingCost + c.remainingCost,
      }),
      { units: 0, revenue: 0, cost: 0, remainingUnits: 0, remainingCost: 0 },
    );
    const rate = recoveryRateOf(sum.revenue, sum.cost);
    return {
      configured: true,
      promotionIds: ids,
      missingPromotionIds: missing,
      from: customRange ? base.fromDay : null,
      to: customRange ? base.toDay : null,
      campaigns,
      total: {
        campaignCount: campaigns.length,
        units: sum.units,
        netRevenue: Math.round(sum.revenue),
        cost: Math.round(sum.cost),
        recoveryRate: rate,
        recoveryPercent: percentOf(rate),
        remainingUnits: sum.remainingUnits,
        remainingCost: Math.round(sum.remainingCost),
      },
      explanation: explainCampaign('thanh lý toàn bộ', sum.revenue, sum.cost, rate, sum.units, sum.remainingUnits, sum.remainingCost).replace(
        'Đợt thanh lý toàn bộ',
        `${campaigns.length} đợt thanh lý`,
      ),
      meta,
    };
  }

  private async forCampaign(
    promotion: ClearancePromotionRow,
    custom: { from: Date; to: Date } | null,
    base: { storeIds?: string[]; employeeId?: string },
    now: Date,
    limit: number,
  ) {
    // Không chọn kỳ thì lấy cả đời đợt: từ ngày bắt đầu tới ngày kết thúc (hoặc hiện tại nếu chưa kết thúc)
    const from = custom?.from ?? promotion.startDate;
    const to = custom?.to ?? (promotion.endDate < now ? promotion.endDate : now);
    const rows: ClearanceVariantRow[] =
      from < to ? await this.repository.clearanceSales(promotion.id, from, to, base.storeIds, base.employeeId) : [];

    const units = rows.reduce((s, r) => s + r.units, 0);
    const revenue = rows.reduce((s, r) => s + r.netRevenue, 0);
    const cost = rows.reduce((s, r) => s + r.cost, 0);
    const remainingUnits = rows.reduce((s, r) => s + r.remainingUnits, 0);
    const remainingCost = rows.reduce((s, r) => s + r.remainingCost, 0);
    const rate = recoveryRateOf(revenue, cost);
    const gap = grossProfitOf(revenue, cost);
    return {
      promotionId: promotion.id,
      name: promotion.name,
      type: promotion.type,
      isActive: promotion.isActive,
      period: { from: toVnDay(from), to: toVnDay(new Date(to.getTime() - 1)) },
      units,
      netRevenue: Math.round(revenue),
      cost: Math.round(cost),
      gapToCost: gap.grossProfit,
      recoveryRate: rate,
      recoveryPercent: percentOf(rate),
      remainingUnits,
      remainingCost: Math.round(remainingCost),
      items: rows.slice(0, limit).map((r) => {
        const itemRate = recoveryRateOf(r.netRevenue, r.cost);
        return {
          productVariantId: r.productVariantId,
          sku: r.sku,
          productName: r.productName,
          units: r.units,
          netRevenue: Math.round(r.netRevenue),
          cost: Math.round(r.cost),
          recoveryRate: itemRate,
          recoveryPercent: percentOf(itemRate),
          remainingUnits: r.remainingUnits,
          remainingCost: Math.round(r.remainingCost),
        };
      }),
      explanation: explainCampaign(promotion.name, revenue, cost, rate, units, remainingUnits, remainingCost),
    };
  }
}
