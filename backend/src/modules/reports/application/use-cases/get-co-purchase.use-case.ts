import { Inject, Injectable } from '@nestjs/common';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../services/report-scope.service';
import { addDays, buildMeta, toVnDay } from '../utils/report-calculations';
import {
  buildCoPurchasePairs,
  isMonthlyReviewPeriod,
  MIN_ORDERS_FOR_PAIRS,
  MIN_PAIR_ORDERS_FOR_PROPOSAL,
} from '../utils/stock-calculations';
import { explainCoPurchase } from '../utils/stock-explanations';

export type ProposalStatus = 'CO_DE_XUAT' | 'CHUA_DU_DU_LIEU' | 'NGOAI_KY_TONG_KET' | 'KHONG_CO_CAP_DAT_NGUONG';

export interface CoPurchaseInput {
  storeId?: string;
  windowDays?: number;
  minOrders?: number;
  limit?: number;
  asOf?: string;
}

const MAX_PROPOSALS = 3;

// R13: cặp sản phẩm hay mua cùng. Đề xuất chỉ dùng loại khuyến mãi hệ thống áp được (không có combo), chỉ vào kỳ tổng kết tháng
@Injectable()
export class GetCoPurchaseUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: CoPurchaseInput, now = new Date()) {
    const windowDays = input.windowDays ?? 180;
    const minOrders = input.minOrders ?? 3;
    const limit = input.limit ?? 20;
    const asOfDay = input.asOf ?? toVnDay(now);
    const filter = await this.scope.filter(
      userId,
      { from: addDays(asOfDay, -(windowDays - 1)), to: asOfDay, storeId: input.storeId },
      now,
    );
    const data = await this.repository.coPurchase(filter, minOrders, Math.max(limit * 5, 100));
    const pairs = buildCoPurchasePairs(
      data.pairs,
      new Map(data.productOrders.map((p) => [p.productId, p.orders])),
      data.totalOrders,
      minOrders,
    ).slice(0, limit);

    const candidates = pairs.filter((p) => p.orders >= MIN_PAIR_ORDERS_FOR_PROPOSAL);
    let status: ProposalStatus;
    if (data.totalOrders < MIN_ORDERS_FOR_PAIRS || !candidates.length) {
      status = data.totalOrders < MIN_ORDERS_FOR_PAIRS ? 'CHUA_DU_DU_LIEU' : 'KHONG_CO_CAP_DAT_NGUONG';
    } else {
      status = isMonthlyReviewPeriod(asOfDay) ? 'CO_DE_XUAT' : 'NGOAI_KY_TONG_KET';
    }
    const proposals =
      status === 'CO_DE_XUAT'
        ? candidates.slice(0, MAX_PROPOSALS).map((p) => ({
            pair: `${p.aName} + ${p.bName}`,
            basis: `${p.orders} đơn mua cùng, lift ${p.lift}`,
            createWith: {
              promotionType: 'PERCENTAGE',
              scope: 'product',
              productId: p.bId,
              productName: p.bName,
              note: `Giảm % cho ${p.bName}, đặt đơn tối thiểu đủ chứa cả ${p.aName} và ${p.bName}`,
            },
          }))
        : [];

    return {
      from: filter.fromDay,
      to: filter.toDay,
      windowDays,
      totalOrders: data.totalOrders,
      pairs: pairs.map((p) => ({
        productAId: p.aId,
        productAName: p.aName,
        productBId: p.bId,
        productBName: p.bName,
        orders: p.orders,
        support: p.support,
        confidenceAtoB: p.confidenceAtoB,
        confidenceBtoA: p.confidenceBtoA,
        lift: p.lift,
      })),
      proposalStatus: status,
      proposalNote: PROPOSAL_NOTES[status],
      proposals,
      explanation: explainCoPurchase(pairs, data.totalOrders, windowDays),
      meta: buildMeta(proposals.length ? 'de_xuat' : 'tri_thuc', [], ['G15']),
    };
  }
}

const PROPOSAL_NOTES: Record<ProposalStatus, string> = {
  CO_DE_XUAT: 'Đề xuất dùng khuyến mãi loại PERCENTAGE theo sản phẩm; người quản lý tự quyết có tạo hay không.',
  CHUA_DU_DU_LIEU: `Chưa đủ dữ liệu để đề xuất (cần ít nhất ${MIN_ORDERS_FOR_PAIRS} đơn trong kỳ xét).`,
  NGOAI_KY_TONG_KET: 'Chưa tới kỳ tổng kết tháng (từ ngày 26 đến ngày 5 tháng sau) nên chưa đưa đề xuất.',
  KHONG_CO_CAP_DAT_NGUONG: `Chưa có cặp nào đủ ${MIN_PAIR_ORDERS_FOR_PROPOSAL} đơn mua cùng để đề xuất.`,
};
