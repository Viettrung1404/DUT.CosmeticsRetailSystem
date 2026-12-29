import { Injectable } from '@nestjs/common';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { StockAnalysisService, StockInput } from '../services/stock-analysis.service';
import { buildMeta, percent } from '../utils/report-calculations';
import { AbcClass, classifyAbc } from '../utils/stock-calculations';
import { explainAbc } from '../utils/stock-explanations';

export interface AbcInput extends StockInput {
  limit?: number;
}

// R7: phân loại ABC theo doanh thu từng cửa hàng (G4: 80 / 15 / 5)
@Injectable()
export class GetAbcReportUseCase {
  constructor(
    private readonly analysis: StockAnalysisService,
    private readonly getPermissions: GetUserEffectivePermissionsUseCase,
  ) {}

  async execute(userId: string, input: AbcInput, now = new Date()) {
    const [{ asOfDay, windowDays, items: all }, permissions] = await Promise.all([
      this.analysis.coverage(userId, input, now),
      this.getPermissions.execute(userId),
    ]);
    // Người chỉ có quyền xem tồn kho không được biết doanh thu cửa hàng
    const canSeeRevenue = permissions.includes('REPORT_VIEW_BASIC');
    // Kho tổng không có doanh thu bán lẻ nên không xếp ABC theo doanh thu
    const items = all.filter((i) => i.storeType !== 'WAREHOUSE' && (i.onHand > 0 || i.soldQty > 0));
    const byStore = new Map<string, typeof items>();
    for (const i of items) byStore.set(i.storeId, [...(byStore.get(i.storeId) ?? []), i]);

    const limit = input.limit ?? 50;
    const stores = [...byStore.values()].map((list) => {
      const sold = list.filter((i) => i.soldRevenue > 0).map((i) => ({ ...i, revenue: i.soldRevenue }));
      const ranked = classifyAbc(sold);
      const total = ranked.reduce((s, r) => s + r.revenue, 0);
      const classOf = (c: AbcClass) => {
        const members = ranked.filter((r) => r.abcClass === c);
        const revenue = members.reduce((s, r) => s + r.revenue, 0);
        return { items: members.length, ...(canSeeRevenue ? { revenue: Math.round(revenue) } : {}), sharePercent: percent(revenue, total) };
      };
      return {
        storeId: list[0].storeId,
        storeCode: list[0].storeCode,
        storeName: list[0].storeName,
        ...(canSeeRevenue ? { totalRevenue: Math.round(total) } : {}),
        noSaleItems: list.length - sold.length,
        classes: { A: classOf('A'), B: classOf('B'), C: classOf('C') },
        items: ranked.slice(0, limit).map((r) => ({
          productVariantId: r.productVariantId,
          sku: r.sku,
          productName: r.productName,
          soldQty: r.soldQty,
          ...(canSeeRevenue ? { revenue: Math.round(r.revenue) } : {}),
          abcClass: r.abcClass,
          sharePercent: r.sharePercent,
          cumulativePercent: r.cumulativePercent,
        })),
      };
    });
    stores.sort((a, b) => a.storeCode.localeCompare(b.storeCode));
    return {
      asOf: asOfDay,
      windowDays,
      stores,
      explanation: explainAbc(
        stores.map((s) => ({
          code: s.storeCode,
          windowDays,
          aItems: s.classes.A.items,
          aShare: s.classes.A.sharePercent,
          cItems: s.classes.C.items,
          cShare: s.classes.C.sharePercent,
        })),
      ),
      meta: buildMeta('tri_thuc', ['F1'], ['G4']),
    };
  }
}
