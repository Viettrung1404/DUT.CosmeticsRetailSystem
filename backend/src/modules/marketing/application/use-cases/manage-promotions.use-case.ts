import { randomInt } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CouponData,
  CouponView,
  IPromotionRepository,
  PROMOTION_REPOSITORY,
  PromotionData,
  PromotionView,
} from '../../domain/repositories/promotion.repository.interface';
import { STORE_SHIPPING_POLICY } from '@modules/customer-experience/domain/pricing-engine';
import {
  buildMeta,
  DAY_MS,
  grossProfitOf,
  incrementalGrossProfit,
  promotionRoiOf,
} from '@modules/reports/application/utils/report-calculations';
import { formatMoney } from '@modules/reports/application/utils/report-explanations';

// 8 ký tự in hoa + số, bỏ 0/O/1/I cho khỏi đọc nhầm
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const MAX_BULK = 500;
const IN_PLAN_MESSAGE = 'Chương trình này thuộc một đợt khuyến mãi; hãy đổi ngày hoặc hủy cả đợt ở khối "Đợt khuyến mãi sắp tới"';

export const randomCouponCode = (prefix = ''): string => {
  let code = prefix;
  while (code.length < prefix.length + CODE_LENGTH) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
};

// Doanh thu ghi nhận lúc đơn hoàn tất (online) hoặc lúc bán (POS), như báo cáo doanh thu
export const PROMOTION_REVENUE_STATUSES = ['COMPLETED', 'RETURNED'];

const explainPromotion = (
  days: number,
  periodProfit: number,
  baselineProfit: number,
  incremental: number,
  discount: number,
  roi: number | null,
): string => {
  const head = `Lãi gộp ${formatMoney(periodProfit)} so với ${formatMoney(baselineProfit)} của ${days} ngày liền trước`;
  const change = incremental >= 0 ? `tăng thêm ${formatMoney(incremental)}` : `giảm ${formatMoney(-incremental)}`;
  const verdict = incremental > 0 ? 'đợt có lãi' : incremental < 0 ? 'đợt lỗ' : 'đợt hòa vốn';
  const after = discount > 0 ? ` sau khi đã trừ ${formatMoney(discount)} tiền giảm` : '';
  const per =
    roi === null
      ? '; chưa ghi nhận tiền giảm nên chưa tính được ROI'
      : `; mỗi 1đ giảm ${roi >= 0 ? 'mang về' : 'làm mất'} ${(Math.round(Math.abs(roi) * 100) / 100).toString().replace('.', ',')}đ lãi gộp ${roi >= 0 ? 'thêm' : ''}`.trimEnd();
  return `${head} → ${change}${after} → ${verdict}${per}.`;
};

const checkDiscount = (type: string, value: number, endDate: Date, startDate: Date) => {
  if (type === 'PERCENTAGE' && value > 100) {
    throw new BadRequestException('Giảm theo phần trăm không được vượt 100%');
  }
  if (endDate <= startDate) {
    throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
  }
};

// Admin tạo / sửa / tắt khuyến mãi và mã giảm giá; giá khuyến mãi hiển thị do engine của Trung tính
@Injectable()
export class ManagePromotionsUseCase {
  constructor(@Inject(PROMOTION_REPOSITORY) private readonly repository: IPromotionRepository) {}

  listPromotions(input: {
    page: number;
    limit: number;
    search?: string;
    isActive?: boolean;
    isFlashSale?: boolean;
    runningOnly?: boolean;
  }) {
    return this.repository.findPromotions({
      skip: (input.page - 1) * input.limit,
      take: input.limit,
      search: input.search?.trim() || undefined,
      isActive: input.isActive,
      isFlashSale: input.isFlashSale,
      runningAt: input.runningOnly ? new Date() : undefined,
    });
  }

  async promotion(id: string): Promise<PromotionView> {
    const row = await this.repository.findPromotion(id);
    if (!row) throw new NotFoundException('Không tìm thấy chương trình khuyến mãi');
    return row;
  }

  async promotionStats(id: string, now = new Date(), storeIds?: string[]) {
    const promotion = await this.promotion(id);
    const end = promotion.endDate < now ? promotion.endDate : now;
    const durationMs = end.getTime() - promotion.startDate.getTime();
    const started = durationMs > 0;
    const days = started ? Math.max(1, Math.round(durationMs / DAY_MS)) : 0;
    const baselineFrom = new Date(promotion.startDate.getTime() - Math.max(durationMs, 0));
    const perf = await this.repository.getPromotionPerformance({
      promotionId: promotion.id,
      type: promotion.type,
      applicableProducts: promotion.applicableProducts,
      applicableCategories: promotion.applicableCategories,
      from: promotion.startDate,
      to: started ? end : promotion.startDate,
      baselineFrom,
      baselineTo: promotion.startDate,
      storeIds,
    });

    const freeShipping = promotion.type === 'FREE_SHIPPING';
    const discountTotal = freeShipping ? perf.shippingWaivedOrders * STORE_SHIPPING_POLICY.fee : perf.discountTotal;
    const period = grossProfitOf(perf.inPeriod.revenue, perf.inPeriod.cost);
    const baseline = grossProfitOf(perf.baseline.revenue, perf.baseline.cost);
    const incremental = incrementalGrossProfit(period.grossProfit, baseline.grossProfit);
    const roi = promotionRoiOf(incremental, discountTotal);

    const limitations: string[] = [];
    if (!started) limitations.push('Khuyến mãi chưa bắt đầu nên chưa có số liệu.');
    if (started && perf.baseline.revenue === 0) {
      limitations.push(`${days} ngày liền trước ngày bắt đầu không có doanh thu cùng phạm vi, lãi gộp tăng thêm chỉ phản ánh số bán trong đợt.`);
    }
    if (freeShipping) {
      limitations.push(
        `Tiền giảm của miễn phí ship = số đơn được miễn × phí ship chuẩn ${formatMoney(STORE_SHIPPING_POLICY.fee)} (đơn ghi phí ship 0 và tiền hàng dưới ngưỡng miễn phí); hệ thống không lưu số tiền ship đã miễn từng đơn.`,
      );
    } else {
      limitations.push('Đơn tại quầy gộp phần giảm của khuyến mãi và mã giảm giá trong một cột, nên tiền giảm của đơn quầy có thể cao hơn thực tế khi dùng thêm mã.');
    }

    if (storeIds) limitations.push('Chỉ tính đơn của cửa hàng bạn được xem.');

    return {
      promotionId: promotion.id,
      name: promotion.name,
      type: promotion.type,
      period: {
        from: promotion.startDate,
        to: started ? end : null,
        days,
        baselineFrom: started ? baselineFrom : null,
        baselineTo: started ? promotion.startDate : null,
      },
      orderCount: perf.orderCount,
      unitCount: perf.unitCount,
      discountTotal,
      grossRevenue: perf.grossRevenue,
      netRevenue: perf.netRevenue,
      periodRevenue: perf.inPeriod.revenue,
      periodCost: perf.inPeriod.cost,
      periodGrossProfit: period.grossProfit,
      baselineRevenue: perf.baseline.revenue,
      baselineCost: perf.baseline.cost,
      baselineGrossProfit: baseline.grossProfit,
      incrementalGrossProfit: incremental,
      roi,
      explanation: started ? explainPromotion(days, period.grossProfit, baseline.grossProfit, incremental, discountTotal, roi) : limitations[0],
      limitations,
      meta: buildMeta(
        'tri_thuc',
        ['F1', 'F2', 'F3', 'F13', 'F14'],
        freeShipping ? ['G11'] : [],
        started ? `${days} ngày liền trước ngày bắt đầu khuyến mãi` : undefined,
      ),
    };
  }

  async createPromotion(data: PromotionData): Promise<PromotionView> {
    checkDiscount(data.type, data.value, data.endDate, data.startDate);
    await this.checkTargets(data);
    return this.repository.createPromotion({ ...data, name: data.name.trim() });
  }

  async updatePromotion(id: string, data: Partial<PromotionData>): Promise<PromotionView> {
    const current = await this.promotion(id);
    if (current.planId) throw new ConflictException(IN_PLAN_MESSAGE);
    const merged = { ...current, ...data };
    checkDiscount(merged.type, merged.value, merged.endDate, merged.startDate);
    // Đã có đơn dùng thì không đổi cách giảm, tránh lệch với đơn cũ
    const changesDiscount =
      (data.type !== undefined && data.type !== current.type) ||
      (data.value !== undefined && data.value !== current.value);
    if (current.usedCount > 0 && changesDiscount) {
      throw new ConflictException('Khuyến mãi đã được dùng, không đổi loại / mức giảm; hãy tạo chương trình mới');
    }
    await this.checkTargets(data);
    return this.repository.updatePromotion(id, data);
  }

  async setPromotionActive(id: string, isActive: boolean): Promise<PromotionView> {
    if ((await this.promotion(id)).planId) throw new ConflictException(IN_PLAN_MESSAGE);
    return this.repository.setPromotionActive(id, isActive);
  }

  listCoupons(input: { page: number; limit: number; search?: string; promotionId?: string; isActive?: boolean }) {
    return this.repository.findCoupons({
      skip: (input.page - 1) * input.limit,
      take: input.limit,
      search: input.search?.trim() || undefined,
      promotionId: input.promotionId,
      isActive: input.isActive,
    });
  }

  async createCoupon(input: CouponData & { code?: string }): Promise<CouponView> {
    await this.checkCoupon(input);
    if (input.code) {
      const code = input.code.trim().toUpperCase();
      if ((await this.repository.codesTaken([code])).length) {
        throw new ConflictException(`Mã ${code} đã tồn tại`);
      }
      const created = await this.repository.createCoupons([code], this.couponData(input));
      if (!created) throw new ConflictException(`Mã ${code} đã tồn tại`);
      return created[0];
    }
    return (await this.generate(1, '', this.couponData(input)))[0];
  }

  async createBulk(input: CouponData & { quantity: number; prefix?: string }): Promise<CouponView[]> {
    if (input.quantity < 1 || input.quantity > MAX_BULK) {
      throw new BadRequestException(`Mỗi lần tạo từ 1 đến ${MAX_BULK} mã`);
    }
    await this.checkCoupon(input);
    return this.generate(input.quantity, input.prefix?.trim().toUpperCase() ?? '', this.couponData(input));
  }

  async getCoupon(id: string): Promise<CouponView> {
    const coupon = await this.repository.findCoupon(id);
    if (!coupon) throw new NotFoundException('Không tìm thấy mã giảm giá');
    return coupon;
  }

  async updateCoupon(id: string, data: Partial<CouponData>): Promise<CouponView> {
    const current = await this.getCoupon(id);
    const merged = { ...current, ...data };
    const discountChanged =
      merged.discountType !== current.discountType || merged.discountValue !== current.discountValue;
    if (current.usedCount > 0 && discountChanged) {
      throw new ConflictException('Mã đã được dùng, không đổi loại / mức giảm; hãy tạo mã mới');
    }
    if (merged.maxUses !== null && merged.maxUses < current.usedCount) {
      throw new BadRequestException(`Tổng lượt dùng không được thấp hơn số lượt đã dùng (${current.usedCount})`);
    }
    checkDiscount(merged.discountType, merged.discountValue, merged.endDate, merged.startDate);
    return this.repository.updateCoupon(id, data);
  }

  async setCouponActive(id: string, isActive: boolean): Promise<CouponView> {
    await this.getCoupon(id);
    return this.repository.setCouponActive(id, isActive);
  }

  private async generate(quantity: number, prefix: string, data: CouponData): Promise<CouponView[]> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const codes = new Set<string>();
      while (codes.size < quantity) codes.add(randomCouponCode(prefix));
      const taken = new Set(await this.repository.codesTaken([...codes]));
      const fresh = [...codes].filter((c) => !taken.has(c));
      if (fresh.length < quantity) continue;
      const created = await this.repository.createCoupons(fresh, data);
      if (created) return created;
    }
    throw new ConflictException('Không sinh được đủ mã không trùng, thử lại');
  }

  private couponData(input: CouponData): CouponData {
    return {
      promotionId: input.promotionId ?? null,
      customerId: input.customerId ?? null,
      discountType: input.discountType,
      discountValue: input.discountValue,
      minOrderAmount: input.minOrderAmount ?? 0,
      maxDiscountAmount: input.maxDiscountAmount ?? null,
      maxUses: input.maxUses ?? null,
      maxUsesPerCustomer: input.maxUsesPerCustomer ?? 1,
      startDate: input.startDate,
      endDate: input.endDate,
    };
  }

  private async checkCoupon(input: CouponData) {
    checkDiscount(input.discountType, input.discountValue, input.endDate, input.startDate);
    if (input.promotionId) await this.promotion(input.promotionId);
    if (input.customerId && !(await this.repository.customerExists(input.customerId))) {
      throw new NotFoundException('Không tìm thấy khách hàng được tặng mã');
    }
  }

  private async checkTargets(data: Partial<PromotionData>) {
    if (data.applicableProducts?.length && (await this.repository.findMissingProducts(data.applicableProducts)).length) {
      throw new BadRequestException('Có sản phẩm áp dụng không tồn tại');
    }
    if (
      data.applicableCategories?.length &&
      (await this.repository.findMissingCategories(data.applicableCategories)).length
    ) {
      throw new BadRequestException('Có danh mục áp dụng không tồn tại');
    }
  }
}
