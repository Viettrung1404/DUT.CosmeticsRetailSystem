import { Inject, Injectable } from '@nestjs/common';
import {
  IncomingRow,
  IReportRepository,
  REPORT_REPOSITORY,
  StockRow,
} from '../../domain/repositories/report.repository.interface';
import { addDays, toVnDay, vnDayStart } from '../utils/report-calculations';
import {
  coverageOf,
  dailyRateOf,
  DEFAULT_LEAD_TIME_DAYS,
  DEFAULT_TRANSFER_LEAD_DAYS,
  STOCK_WINDOW_DAYS,
  storeStockOf,
} from '../utils/stock-calculations';
import { ReportScopeService } from './report-scope.service';

export interface StockInput {
  storeId?: string;
  categoryId?: string;
  windowDays?: number;
  // Ngày cuối của kỳ tính tốc độ bán (YYYY-MM-DD); mặc định hôm qua
  asOf?: string;
  // Kho tổng cần nhìn cả chuỗi để biết mã nào phải đặt thêm
  wholeChain?: boolean;
}

export type StockBasis = 'sales' | 'transfers_out';

export type CoverageItem = StockRow &
  ReturnType<typeof coverageOf> & {
    basis: StockBasis;
    // true: kho tổng chưa có phiếu chuyển kho nên lấy tổng bán toàn chuỗi làm xấp xỉ (G13)
    approximated: boolean;
    // Kho tổng: tốc độ bán online xuất thẳng từ kho
    onlineDailyRate?: number;
    // Cửa hàng: đang thiếu trên kệ nhưng hàng đã xin hoặc đang về đủ
    awaiting?: boolean;
  };

export const assumptionsOf = (items: CoverageItem[]): string[] => {
  const used = new Set<string>();
  for (const i of items) {
    if (i.leadTimeSource !== 'lich_su') used.add(i.leadTimeSource);
    if (i.approximated) used.add('G13');
  }
  return ['G2', 'G13', 'G14'].filter((g) => used.has(g));
};

// Tốc độ bán, số ngày còn đủ bán, điểm đặt lại cho từng (cửa hàng bán lẻ, mã hàng); nền của R5–R9
@Injectable()
export class StockAnalysisService {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async coverage(userId: string, input: StockInput, now = new Date()) {
    const windowDays = input.windowDays ?? STOCK_WINDOW_DAYS;
    const asOfDay = input.asOf ?? addDays(toVnDay(now), -1);
    const storeIds = input.wholeChain ? undefined : await this.scope.stores(userId, input.storeId);
    const from = vnDayStart(addDays(asOfDay, -(windowDays - 1)));
    const to = new Date(Math.min(vnDayStart(addDays(asOfDay, 1)).getTime(), now.getTime()));
    const [rows, leadTimes, transferLead, incoming, requested] = await Promise.all([
      this.repository.stockRows(storeIds, from, to, input.categoryId),
      this.repository.supplierLeadTimes(),
      this.repository.transferLeadTimeDays(),
      this.repository.incomingQuantities(storeIds),
      this.repository.requestedQuantities(storeIds),
    ]);
    const coming = new Map<string, number>();
    [...incoming, ...requested].forEach((i) => {
      const key = `${i.storeId}|${i.productVariantId}`;
      coming.set(key, (coming.get(key) ?? 0) + i.quantity);
    });
    const leadBySupplier = new Map(leadTimes.map((l) => [l.supplierId, l.avgDays]));
    const isWarehouse = (r: StockRow) => r.storeType === 'WAREHOUSE';
    // Kho tổng chưa xuất lần nào trong kỳ thì lấy tổng bán toàn chuỗi làm xấp xỉ tốc độ xuất (G13)
    const approximate = rows.some(isWarehouse) && rows.filter(isWarehouse).every((r) => r.soldQty === 0);
    const chainSales = approximate ? await this.repository.chainSalesByVariant(from, to) : new Map<string, number>();
    const items: CoverageItem[] = rows.map((r) => {
      const warehouse = isWarehouse(r);
      // Phiếu chuyển và đơn online là hai nguồn xuất riêng; số xấp xỉ toàn chuỗi đã gồm đơn online
      const soldQty = !warehouse
        ? r.soldQty
        : approximate
          ? (chainSales.get(r.productVariantId) ?? 0)
          : r.soldQty + (r.onlineQty ?? 0);
      const item = {
        ...r,
        soldQty,
        basis: (warehouse && !approximate ? 'transfers_out' : 'sales') as StockBasis,
        approximated: warehouse && approximate,
        ...coverageOf({
          onHand: r.onHand,
          soldQty,
          windowDays,
          // Kho tổng chờ NCC; cửa hàng chờ hàng chuyển từ kho tổng
          leadAvgDays: warehouse ? (r.supplierId ? (leadBySupplier.get(r.supplierId) ?? null) : null) : transferLead,
          leadFallback: warehouse
            ? { days: DEFAULT_LEAD_TIME_DAYS, source: 'G2' }
            : { days: DEFAULT_TRANSFER_LEAD_DAYS, source: 'G14' },
        }),
      };
      if (warehouse) return { ...item, onlineDailyRate: dailyRateOf(r.onlineQty ?? 0, windowDays) };
      return {
        ...item,
        ...storeStockOf({
          onHand: r.onHand,
          coming: coming.get(`${r.storeId}|${r.productVariantId}`) ?? 0,
          soldQty: r.soldQty,
          windowDays,
          soldQty90: r.soldQty90 ?? r.soldQty,
        }),
      };
    });
    return { asOfDay, windowDays, storeIds, items };
  }

  // Tách khỏi coverage() để tổng quan và ABC không phải chạy thêm truy vấn
  async supply(storeIds: string[] | undefined) {
    const [incoming, requested, warehouse] = await Promise.all([
      this.repository.incomingQuantities(storeIds),
      this.repository.requestedQuantities(storeIds),
      this.repository.warehouseOnHand(),
    ]);
    const byPlace = (list: IncomingRow[]) => new Map(list.map((i) => [`${i.storeId}|${i.productVariantId}`, i.quantity]));
    const incomingBy = byPlace(incoming);
    const requestedBy = byPlace(requested);
    return (row: { storeId: string; productVariantId: string }) => ({
      incomingQty: incomingBy.get(`${row.storeId}|${row.productVariantId}`) ?? 0,
      requestedQty: requestedBy.get(`${row.storeId}|${row.productVariantId}`) ?? 0,
      warehouseOnHand: warehouse.get(row.productVariantId) ?? 0,
    });
  }
}
