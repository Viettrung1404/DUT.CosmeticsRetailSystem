import { Inject, Injectable } from '@nestjs/common';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../services/report-scope.service';
import { StockAnalysisService } from '../services/stock-analysis.service';
import { addDays, buildMeta, toVnDay, vnDayStart } from '../utils/report-calculations';
import {
  batchUrgencyOf,
  daysBetween,
  DEAD_STOCK_DAYS,
  DEAD_STOCK_IGNORE_ON_HAND,
  deadStockUrgencyOf,
  NEAR_EXPIRY_DAYS,
  SOON_EXPIRY_DAYS,
  Urgency,
} from '../utils/stock-calculations';
import { explainDeadStock } from '../utils/stock-explanations';

const COST_PERMISSION = 'REPORT_REVENUE';
const URGENCY_RANK: Record<Urgency, number> = { HET_HAN: 0, GAP: 1, CHU_Y: 2 };

export interface DeadStockInput {
  storeId?: string;
  categoryId?: string;
  deadDays?: number;
  asOf?: string;
  limit?: number;
}

// R9: hàng không bán + lô cận date / hết hạn, mức gấp; vốn kẹt chỉ hiện cho người có REPORT_REVENUE; không gợi ý phương án xử lý
@Injectable()
export class GetDeadStockUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
    private readonly analysis: StockAnalysisService,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
  ) {}

  // shared: kết quả coverage cùng người, cùng bộ lọc mà nơi gọi đã chạy sẵn
  async execute(
    userId: string,
    input: DeadStockInput,
    now = new Date(),
    shared?: ReturnType<StockAnalysisService['coverage']>,
  ) {
    const deadDays = input.deadDays ?? DEAD_STOCK_DAYS;
    const asOfDay = input.asOf ?? toVnDay(now);
    const limit = input.limit ?? 100;
    const storeIds = await this.scope.stores(userId, input.storeId);
    const [permissions, dead, batches, coverage] = await Promise.all([
      this.getPermissions.execute(userId),
      this.repository.deadStockRows(storeIds, vnDayStart(addDays(asOfDay, -deadDays + 1)), input.categoryId),
      this.repository.expiringBatches(storeIds, addDays(asOfDay, SOON_EXPIRY_DAYS + 1), input.categoryId),
      shared ?? this.analysis.coverage(userId, { storeId: input.storeId, categoryId: input.categoryId }, now),
    ]);
    const canSeeCost = permissions.includes(COST_PERMISSION);
    const rateOf = new Map(coverage.items.map((i) => [`${i.storeId}|${i.productVariantId}`, i.dailyRate]));

    const deadItems = dead
      .filter((r) => r.onHand > DEAD_STOCK_IGNORE_ON_HAND)
      .map((r) => {
        const lastSoldDay = r.lastSoldAt ? toVnDay(r.lastSoldAt) : null;
        const daysSinceSale = lastSoldDay ? daysBetween(lastSoldDay, asOfDay) : null;
        return {
          storeId: r.storeId,
          storeCode: r.storeCode,
          storeName: r.storeName,
          productId: r.productId,
          productVariantId: r.productVariantId,
          sku: r.sku,
          productName: r.productName,
          onHand: r.onHand,
          lastSoldDay,
          daysSinceSale,
          urgency: deadStockUrgencyOf(daysSinceSale),
          tiedCapital: Math.round(r.onHand * r.costPrice),
        };
      })
      .sort(
        (a, b) =>
          URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
          (canSeeCost ? b.tiedCapital - a.tiedCapital : b.onHand - a.onHand) ||
          a.sku.localeCompare(b.sku),
      );

    const batchItems = batches
      .map((b) => {
        const daysToExpiry = daysBetween(asOfDay, b.expiryDay);
        const dailyRate = rateOf.get(`${b.storeId}|${b.productVariantId}`) ?? 0;
        const daysToSellOut = dailyRate > 0 ? Math.round((b.quantity / dailyRate) * 10) / 10 : null;
        return {
          batchId: b.batchId,
          batchNumber: b.batchNumber,
          storeId: b.storeId,
          storeCode: b.storeCode,
          storeName: b.storeName,
          productId: b.productId,
          productVariantId: b.productVariantId,
          sku: b.sku,
          productName: b.productName,
          quantity: b.quantity,
          expiryDay: b.expiryDay,
          daysToExpiry,
          dailyRate,
          daysToSellOut,
          status:
            daysToExpiry <= 0 ? ('HET_HAN' as const) : daysToExpiry < NEAR_EXPIRY_DAYS ? ('CAN_DATE' as const) : ('SAP_CAN_DATE' as const),
          urgency: daysToExpiry < NEAR_EXPIRY_DAYS ? batchUrgencyOf(daysToExpiry, b.quantity, dailyRate) : ('CHU_Y' as const),
          tiedCapital: Math.round(b.quantity * b.costPrice),
        };
      })
      .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || a.daysToExpiry - b.daysToExpiry || a.sku.localeCompare(b.sku));

    const expired = batchItems.filter((b) => b.status === 'HET_HAN').length;
    const urgent = batchItems.filter((b) => b.urgency !== 'CHU_Y').length;
    const soon = batchItems.filter((b) => b.status === 'SAP_CAN_DATE').length;
    const hideCost = <T extends { tiedCapital: number }>({ tiedCapital, ...rest }: T) =>
      canSeeCost ? { tiedCapital, ...rest } : rest;
    const deadCapital = deadItems.reduce((s, i) => s + i.tiedCapital, 0);
    const batchCapital = batchItems.reduce((s, i) => s + (i.status === 'SAP_CAN_DATE' ? 0 : i.tiedCapital), 0);
    const top = batchItems.find((b) => b.status !== 'SAP_CAN_DATE');
    return {
      asOf: asOfDay,
      deadDays,
      nearExpiryDays: NEAR_EXPIRY_DAYS,
      summary: {
        deadCount: deadItems.length,
        nearExpiryBatches: batchItems.length - expired - soon,
        soonExpiryBatches: soon,
        expiredBatches: expired,
        urgentBatches: urgent,
        ...(canSeeCost ? { tiedCapitalDeadStock: deadCapital, tiedCapitalBatches: batchCapital } : {}),
      },
      deadStock: deadItems.slice(0, limit).map(hideCost),
      batches: batchItems.slice(0, limit).map(hideCost),
      explanation: explainDeadStock({
        deadCount: deadItems.length,
        deadDays,
        tiedCapital: canSeeCost ? deadCapital : null,
        urgentBatches: urgent,
        expiredBatches: expired,
        nearBatches: batchItems.length - expired - soon,
        topBatch: top
          ? { productName: top.productName, daysToExpiry: top.daysToExpiry, daysToSellOut: top.daysToSellOut, storeCode: top.storeCode }
          : null,
      }),
      meta: buildMeta('tri_thuc', canSeeCost ? ['F7', 'F12'] : ['F7']),
    };
  }
}
