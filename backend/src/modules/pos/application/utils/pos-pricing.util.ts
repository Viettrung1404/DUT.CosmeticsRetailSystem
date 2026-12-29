import { BadRequestException } from '@nestjs/common';
import { calculatePointsRedemption } from '@core/utils/loyalty-policy.util';
import {
  PosCouponRule,
  PosPricedLine,
  PosPricing,
  PosPromotionRule,
  PosSaleVariant,
} from '../../domain/entities/pos-sale.entity';

export interface PosPricingLineInput {
  variant: PosSaleVariant;
  quantity: number;
  // Dòng từ combo: thành tiền đã chốt theo giá combo, không áp khuyến mãi tự động
  fixedTotal?: number;
  bundle?: { bundleId: string; bundleGroup: string; bundleQuantity: number };
}

export interface PosPricingInput {
  lines: PosPricingLineInput[];
  promotions: PosPromotionRule[];
  coupon: PosCouponRule | null;
  couponUsageCount: number;
  customerId: string | null;
  pointsToUse: number;
  availablePoints: number;
  now: Date;
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

// Chia amount theo tỷ lệ weights; phần lẻ dồn vào dòng còn nhiều chỗ nhất (không vượt giá trị dòng) nên tổng luôn bằng amount
export const allocateProportionally = (amount: number, weights: number[]): number[] => {
  const totalWeight = sum(weights);
  if (amount <= 0 || totalWeight <= 0) {
    return weights.map(() => 0);
  }
  const shares = weights.map((w) => Math.floor((amount * w) / totalWeight));
  let remainder = amount - sum(shares);
  const byRoom = weights
    .map((w, i) => ({ i, room: w - shares[i] }))
    .sort((a, b) => b.room - a.room || a.i - b.i);
  for (const { i, room } of byRoom) {
    if (remainder <= 0) break;
    const add = Math.min(remainder, Math.max(room, 0));
    shares[i] += add;
    remainder -= add;
  }
  return shares;
};

const isPromotionApplicable = (
  promotion: PosPromotionRule,
  variant: PosSaleVariant,
  orderSubtotal: number,
): boolean => {
  if (promotion.minOrderAmount > orderSubtotal) return false;
  if (promotion.usageLimit !== null && promotion.usedCount >= promotion.usageLimit) return false;
  const hasProducts = !!promotion.productIds?.length;
  const hasCategories = !!promotion.categoryIds?.length;
  if (!hasProducts && !hasCategories) return true;
  return (
    (hasProducts && promotion.productIds!.includes(variant.productId)) ||
    (hasCategories && promotion.categoryIds!.includes(variant.categoryId))
  );
};

const promotionDiscount = (promotion: PosPromotionRule, unitPrice: number, quantity: number) => {
  const gross = unitPrice * quantity;
  if (promotion.type === 'PERCENTAGE') {
    const raw = Math.round((gross * promotion.value) / 100);
    const capped =
      promotion.maxDiscountAmount && promotion.maxDiscountAmount > 0
        ? Math.min(raw, promotion.maxDiscountAmount)
        : raw;
    return Math.min(capped, gross);
  }
  // FIXED_AMOUNT: giảm cứng trên mỗi đơn vị sản phẩm
  return Math.min(Math.round(promotion.value * quantity), gross);
};

// Nhiều khuyến mãi cùng áp một dòng thì lấy mức giảm lớn nhất, không cộng dồn
export const pickBestPromotion = (
  promotions: PosPromotionRule[],
  variant: PosSaleVariant,
  quantity: number,
  orderSubtotal: number,
): { promotion: PosPromotionRule; discount: number } | null => {
  let best: { promotion: PosPromotionRule; discount: number } | null = null;
  for (const promotion of promotions) {
    if (!isPromotionApplicable(promotion, variant, orderSubtotal)) continue;
    const discount = promotionDiscount(promotion, variant.price, quantity);
    if (discount > 0 && (!best || discount > best.discount)) {
      best = { promotion, discount };
    }
  }
  return best;
};

export const calculateCouponDiscount = (
  coupon: PosCouponRule,
  base: number,
  customerId: string | null,
  customerUsageCount: number,
  now: Date,
): number => {
  if (!coupon.isActive || now < coupon.startDate || now > coupon.endDate) {
    throw new BadRequestException('Mã giảm giá đã hết hạn hoặc chưa đến đợt áp dụng');
  }
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    throw new BadRequestException('Mã giảm giá đã hết lượt sử dụng');
  }
  if (coupon.customerId && coupon.customerId !== customerId) {
    throw new BadRequestException('Mã giảm giá này dành riêng cho khách hàng khác');
  }
  if (customerUsageCount >= coupon.maxUsesPerCustomer) {
    throw new BadRequestException('Khách đã sử dụng hết lượt cho mã giảm giá này');
  }
  if (coupon.minOrderAmount > 0 && base < coupon.minOrderAmount) {
    throw new BadRequestException('Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá này');
  }
  const raw =
    coupon.discountType === 'PERCENTAGE'
      ? Math.round((base * coupon.discountValue) / 100)
      : Math.round(coupon.discountValue);
  const capped =
    coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0
      ? Math.min(raw, coupon.maxDiscountAmount)
      : raw;
  return Math.min(capped, base);
};

// Thứ tự: khuyến mãi tự động -> tối đa 1 voucher (BR-11) -> điểm. Voucher và điểm được chia xuống từng dòng
export const buildPosPricing = (input: PosPricingInput): PosPricing => {
  const grossList = input.lines.map((l) => l.fixedTotal ?? l.variant.price * l.quantity);
  const subtotal = sum(grossList);

  const promos = input.lines.map((l) =>
    l.fixedTotal === undefined
      ? pickBestPromotion(input.promotions, l.variant, l.quantity, subtotal)
      : null,
  );
  const afterPromo = grossList.map((g, i) => g - (promos[i]?.discount ?? 0));
  const afterPromoTotal = sum(afterPromo);

  let couponDiscount = 0;
  if (input.coupon) {
    couponDiscount = calculateCouponDiscount(
      input.coupon,
      afterPromoTotal,
      input.customerId,
      input.couponUsageCount,
      input.now,
    );
  }
  const couponShares = allocateProportionally(couponDiscount, afterPromo);

  const base = afterPromoTotal - couponDiscount;
  const pointsDiscount = calculatePointsRedemption(input.pointsToUse, input.availablePoints, base);
  const afterCoupon = afterPromo.map((v, i) => v - couponShares[i]);
  const pointShares = allocateProportionally(pointsDiscount, afterCoupon);

  const lines: PosPricedLine[] = input.lines.map((l, i) => {
    const promotionDiscountOfLine = promos[i]?.discount ?? 0;
    const discountAmount = promotionDiscountOfLine + couponShares[i];
    return {
      variantId: l.variant.variantId,
      productId: l.variant.productId,
      productName: l.variant.productName,
      variantName: l.variant.variantName,
      sku: l.variant.sku,
      quantity: l.quantity,
      unitPrice: l.fixedTotal === undefined ? l.variant.price : Math.round((l.fixedTotal / l.quantity) * 100) / 100,
      unitCost: l.variant.cost,
      gross: grossList[i],
      promotionId: promos[i]?.promotion.id ?? null,
      promotionName: promos[i]?.promotion.name ?? null,
      promotionDiscount: promotionDiscountOfLine,
      couponDiscount: couponShares[i],
      discountAmount,
      pointsDiscount: pointShares[i],
      lineTotal: grossList[i] - discountAmount,
      bundleId: l.bundle?.bundleId ?? null,
      bundleGroup: l.bundle?.bundleGroup ?? null,
      bundleQuantity: l.bundle?.bundleQuantity ?? null,
    };
  });

  return {
    lines,
    subtotal,
    promotionDiscount: subtotal - afterPromoTotal,
    couponDiscount,
    pointsDiscount,
    pointsUsed: pointsDiscount > 0 ? input.pointsToUse : 0,
    total: base - pointsDiscount,
  };
};
