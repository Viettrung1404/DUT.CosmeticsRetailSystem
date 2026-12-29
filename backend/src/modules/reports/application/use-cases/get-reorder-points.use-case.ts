import { Inject, Injectable } from '@nestjs/common';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { assumptionsOf, StockAnalysisService, StockInput } from '../services/stock-analysis.service';
import { buildMeta } from '../utils/report-calculations';
import { explainReorder } from '../utils/stock-explanations';

export interface ReorderPointsInput extends StockInput {
  onlyReached?: boolean;
  limit?: number;
}

// R6: điểm đặt lại + lượng thiếu dự kiến; không đề xuất số lượng hay phương án nhập (quyết định của người)
@Injectable()
export class GetReorderPointsUseCase {
  constructor(
    private readonly analysis: StockAnalysisService,
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
  ) {}

  async execute(userId: string, input: ReorderPointsInput, now = new Date()) {
    const { asOfDay, windowDays, storeIds, items } = await this.analysis.coverage(userId, input, now);
    const [supplyOf, suppliers] = await Promise.all([this.analysis.supply(storeIds), this.repository.lastReceiptSuppliers()]);
    const selling = items.filter((i) => i.dailyRate > 0);
    const reached = selling.filter((i) => i.belowReorderPoint);
    const slowReached = selling.filter((i) => i.slowMover && i.onHand <= i.reorderPoint).length;
    const rows = (input.onlyReached ? reached : selling)
      .sort((a, b) => Number(a.slowMover) - Number(b.slowMover) || b.belowReorderBy - a.belowReorderBy || b.shortageQty - a.shortageQty || b.dailyRate - a.dailyRate || a.sku.localeCompare(b.sku))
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
        dailyRate: i.dailyRate,
        onHand: i.onHand,
        leadTimeDays: i.leadTimeDays,
        leadTimeSource: i.leadTimeSource,
        basis: i.basis,
        reorderPoint: i.reorderPoint,
        slowMover: i.slowMover,
        belowReorderPoint: i.belowReorderPoint,
        belowReorderBy: i.belowReorderBy,
        shortageQty: i.shortageQty,
        ...supplyOf(i),
        supplierId: suppliers.get(i.productVariantId)?.supplierId ?? null,
        supplierName: suppliers.get(i.productVariantId)?.supplierName ?? null,
      }));
    return {
      asOf: asOfDay,
      windowDays,
      totalSelling: selling.length,
      reachedCount: reached.length,
      slowMoverCount: slowReached,
      items: rows,
      explanation: explainReorder(selling, slowReached),
      meta: buildMeta('tri_thuc', ['F7', 'F9', 'F10', 'F11'], [...assumptionsOf(selling), 'G10', 'G16'].sort()),
    };
  }
}
