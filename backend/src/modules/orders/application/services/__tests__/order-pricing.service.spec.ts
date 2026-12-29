import { BadRequestException } from '@nestjs/common';
import { OrderPricingService } from '../order-pricing.service';

describe('OrderPricingService (TDD)', () => {
  let pricingService: OrderPricingService;

  beforeEach(() => {
    pricingService = new OrderPricingService();
  });

  describe('Subtotal & Shipping Fee Calculation', () => {
    it('applies the 25,000 VND shipping discount on a 400,000 VND basket', () => {
      const items = [
        { unitPrice: 150000, quantity: 2 }, // 300k
        { unitPrice: 100000, quantity: 1 }, // 100k
      ];

      const res = pricingService.calculatePricing({
        items,
      });

      expect(res.subtotal).toBe(400000);
      expect(res.shippingFee).toBe(5000);
      expect(res.discountAmount).toBe(0);
      expect(res.pointsDiscount).toBe(0);
      expect(res.totalAmount).toBe(405000);
    });

    it('should grant free shipping above 459,000 VND', () => {
      const items = [{ unitPrice: 260000, quantity: 2 }]; // 520k

      const res = pricingService.calculatePricing({
        items,
      });

      expect(res.subtotal).toBe(520000);
      expect(res.shippingFee).toBe(0);
      expect(res.totalAmount).toBe(520000);
    });
  });

  describe('Coupon Validation & Discount Calculation', () => {
    const validPercentageCoupon = {
      id: 'cpn-1',
      code: 'SALE10',
      discountType: 'PERCENTAGE',
      discountValue: 10, // 10%
      minOrderAmount: 200000,
      maxUses: 100,
      usedCount: 10,
      maxUsesPerCustomer: 1,
      startDate: new Date(Date.now() - 86400000),
      endDate: new Date(Date.now() + 86400000),
      isActive: true,
    };

    it('should apply percentage discount correctly', () => {
      const items = [{ unitPrice: 600000, quantity: 1 }];

      const res = pricingService.calculatePricing({
        items,
        coupon: validPercentageCoupon as any,
        customerCouponUsageCount: 0,
      });

      expect(res.subtotal).toBe(600000);
      expect(res.discountAmount).toBe(60000); // 10% of 600k = 60k
      expect(res.totalAmount).toBe(540000); // 600k - 60k + 0 ship
    });

    it('should throw BadRequestException if customer has exceeded max_uses_per_customer', () => {
      const items = [{ unitPrice: 600000, quantity: 1 }];

      expect(() =>
        pricingService.calculatePricing({
          items,
          coupon: validPercentageCoupon as any,
          customerCouponUsageCount: 1, // maxUsesPerCustomer is 1
        }),
      ).toThrow(new BadRequestException('Bạn đã sử dụng hết lượt cho mã giảm giá này'));
    });

    it('should throw BadRequestException if subtotal is below coupon minOrderAmount', () => {
      const items = [{ unitPrice: 150000, quantity: 1 }]; // 150k < min 200k

      expect(() =>
        pricingService.calculatePricing({
          items,
          coupon: validPercentageCoupon as any,
          customerCouponUsageCount: 0,
        }),
      ).toThrow(new BadRequestException('Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã giảm giá này'));
    });

    it('should throw BadRequestException if coupon is expired or inactive', () => {
      const expiredCoupon = {
        ...validPercentageCoupon,
        endDate: new Date(Date.now() - 10000), // expired
      };

      expect(() =>
        pricingService.calculatePricing({
          items: [{ unitPrice: 300000, quantity: 1 }],
          coupon: expiredCoupon as any,
          customerCouponUsageCount: 0,
        }),
      ).toThrow(new BadRequestException('Mã giảm giá đã hết hạn hoặc chưa đến đợt áp dụng'));
    });

    it('should apply fixed amount discount without exceeding subtotal', () => {
      const fixedCoupon = {
        id: 'cpn-2',
        code: 'GIAM50K',
        discountType: 'FIXED_AMOUNT',
        discountValue: 50000,
        minOrderAmount: 100000,
        maxUsesPerCustomer: 2,
        startDate: new Date(Date.now() - 86400000),
        endDate: new Date(Date.now() + 86400000),
        isActive: true,
      };

      const res = pricingService.calculatePricing({
        items: [{ unitPrice: 200000, quantity: 1 }],
        coupon: fixedCoupon as any,
        customerCouponUsageCount: 1, // used 1 time, max is 2 -> allowed!
      });

      expect(res.discountAmount).toBe(50000);
      expect(res.totalAmount).toBe(165000); // 200k - 50k + 15k ship
    });

    it('should apply FIXED discount type from schema docs', () => {
      const res = pricingService.calculatePricing({
        items: [{ unitPrice: 200000, quantity: 1 }],
        coupon: {
          id: 'cpn-3',
          code: 'GIAM30K',
          discountType: 'FIXED',
          discountValue: 30000,
          startDate: new Date(Date.now() - 86400000),
          endDate: new Date(Date.now() + 86400000),
          isActive: true,
        } as any,
        customerCouponUsageCount: 0,
      });

      expect(res.discountAmount).toBe(30000);
    });
  });

  describe('Loyalty Points Redemption', () => {
    it('should redeem loyalty points at 1 point = 1 VND up to the merchandise value', () => {
      const items = [{ unitPrice: 300000, quantity: 1 }]; // subtotal 300k + 30k ship

      const res = pricingService.calculatePricing({
        items,
        pointsToUse: 50000,
        customerAvailablePoints: 100000,
      });

      expect(res.pointsDiscount).toBe(50000);
      expect(res.totalAmount).toBe(265000); // 300k - 50k + 15k ship
    });

    it('should throw BadRequestException if customer requests more points than they possess', () => {
      const items = [{ unitPrice: 300000, quantity: 1 }];

      expect(() =>
        pricingService.calculatePricing({
          items,
          pointsToUse: 150000,
          customerAvailablePoints: 100000,
        }),
      ).toThrow(new BadRequestException('Số điểm thưởng sử dụng vượt quá số điểm hiện có của bạn'));
    });

    it.each([10000, 60000, 100000])('allows redemption of %i points up to the item total', (points) => {
      const res = pricingService.calculatePricing({
        items: [{ unitPrice: 100000, quantity: 1 }],
        pointsToUse: points,
        customerAvailablePoints: Math.max(40000, points),
      });
      expect(res.pointsDiscount).toBe(points);
      expect(res.totalAmount).toBe(130000 - points);
    });

    it('should reject points above the item total even if shipping is payable (BR-03)', () => {
      expect(() =>
        pricingService.calculatePricing({
          items: [{ unitPrice: 100000, quantity: 1 }],
          pointsToUse: 100001,
          customerAvailablePoints: 110000,
        }),
      ).toThrow(BadRequestException);
    });
  });
});
