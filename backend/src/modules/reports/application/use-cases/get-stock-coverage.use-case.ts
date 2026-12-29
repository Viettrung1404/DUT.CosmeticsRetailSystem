import { Injectable } from '@nestjs/common';
import { assumptionsOf, StockAnalysisService, StockInput } from '../services/stock-analysis.service';
import { buildMeta, toVnDay } from '../utils/report-calculations';
import { storeAdviceOf, StockStatus } from '../utils/stock-calculations';
import { explainCoverage } from '../utils/stock-explanations';

const STATUS_RANK: Record<StockStatus, number> = { HET_HANG: 0, SAP_THIEU: 1, THUA: 2, KHONG_BAN: 3, ON_DINH: 4, BAN_CHAM: 5 };

export interface StockCoverageInput extends StockInput {
  status?: StockStatus;
  productVariantId?: string;
  limit?: number;
}

// R5 (+R11): tốc độ bán và số ngày còn đủ bán so với thời gian chờ NCC; dừng ở tri thức, không đề xuất số lượng nhập
@Injectable()
export class GetStockCoverageUseCase {
  constructor(private readonly analysis: StockAnalysisService) {}

  async execute(userId: string, input: StockCoverageInput, now = new Date()) {
    const { asOfDay, windowDays, storeIds, items } = await this.analysis.coverage(userId, input, now);
    const supplyOf = await this.analysis.supply(storeIds);
    const summary = items.reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.status]: (acc[i.status] ?? 0) + 1 }), {});
    const listed = items
      .filter((i) => (!input.status || i.status === input.status) && (!input.productVariantId || i.productVariantId === input.productVariantId))
      .sort(
        (a, b) =>
          STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
          b.shortageQty - a.shortageQty ||
          b.dailyRate - a.dailyRate ||
          (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity) ||
          a.sku.localeCompare(b.sku),
      )
      .slice(0, input.limit ?? 100)
      .map((i) => ({
        storeId: i.storeId,
        storeCode: i.storeCode,
        storeName: i.storeName,
        storeType: i.storeType,
        productId: i.productId,
        productVariantId: i.productVariantId,
        sku: i.sku,
        productName: i.productName,
        categoryName: i.categoryName,
        soldInWindow: i.soldQty,
        dailyRate: i.dailyRate,
        onHand: i.onHand,
        daysOfCover: i.daysOfCover,
        leadTimeDays: i.leadTimeDays,
        leadTimeSource: i.leadTimeSource,
        shortageQty: i.shortageQty,
        basis: i.basis,
        status: i.status,
        ...supplyOf(i),
      }))
      .map((i) => ({
        ...i,
        advice:
          i.storeType === 'WAREHOUSE'
            ? null
            : storeAdviceOf({ ...i, soldQty: i.soldInWindow, coming: i.incomingQty + i.requestedQty, windowDays, today: toVnDay(now) }),
      }));
    return {
      asOf: asOfDay,
      windowDays,
      totalItems: items.length,
      summary: {
        hetHang: summary.HET_HANG ?? 0,
        sapThieu: summary.SAP_THIEU ?? 0,
        thua: summary.THUA ?? 0,
        banCham: summary.BAN_CHAM ?? 0,
        khongBan: summary.KHONG_BAN ?? 0,
        onDinh: summary.ON_DINH ?? 0,
      },
      items: listed,
      explanation: explainCoverage(items, windowDays),
      meta: buildMeta('tri_thuc', ['F7', 'F8', 'F9', 'F10'], [...assumptionsOf(items), 'G16']),
    };
  }
}
