import { BadRequestException } from '@nestjs/common';
import {
  PosSaleBundle,
  PosSaleContext,
  PosSaleVariant,
} from '../../../domain/entities/pos-sale.entity';
import { IPosOrderRepository } from '../../../domain/repositories/pos-order.repository.interface';
import { PosSalePlanner } from '../pos-sale-planner.service';

const STORE = 'store-1';
const PERMS = ['ORDER_POS_CREATE', 'ORDER_DISCOUNT_APPLY'];

const variant = (id: string, price: number, over: Partial<PosSaleVariant> = {}): PosSaleVariant => ({
  variantId: id,
  productId: `p-${id}`,
  categoryId: 'c1',
  productName: `SP ${id}`,
  variantName: null,
  sku: id.toUpperCase(),
  price,
  cost: price / 2,
  isActive: true,
  productActive: true,
  onHand: 10,
  reserved: 0,
  expiredQuantity: 0,
  ...over,
});

const bundle = (over: Partial<PosSaleBundle> = {}): PosSaleBundle => ({
  id: 'b1',
  code: 'CB1',
  name: 'Combo dưỡng da',
  price: 270000,
  isActive: true,
  startDate: null,
  endDate: null,
  channels: 'POS',
  items: [
    { variantId: 'a', quantity: 1 },
    { variantId: 'b', quantity: 2 },
  ],
  ...over,
});

const context = (over: Partial<PosSaleContext> = {}): PosSaleContext => ({
  variants: [variant('a', 100000), variant('b', 100000)],
  bundles: [bundle()],
  promotions: [],
  coupon: null,
  couponUsageCount: 0,
  customer: null,
  employee: null,
  pointRate: null,
  ...over,
});

describe('PosSalePlanner - combo', () => {
  let repo: jest.Mocked<IPosOrderRepository>;
  let planner: PosSalePlanner;

  const plan = (input: Partial<Parameters<PosSalePlanner['plan']>[2]> = {}) =>
    planner.plan('u1', PERMS, {
      storeId: STORE,
      items: [],
      bundles: [{ bundleId: 'b1', quantity: 1 }],
      ...input,
    });

  beforeEach(() => {
    repo = {
      loadSaleContext: jest.fn().mockResolvedValue(context()),
    } as unknown as jest.Mocked<IPosOrderRepository>;
    planner = new PosSalePlanner(repo, { assertCanSell: jest.fn() } as never);
  });

  it('bóc tách combo thành dòng món với tổng đúng giá combo', async () => {
    const result = await plan({ bundles: [{ bundleId: 'b1', quantity: 2 }] });
    expect(result.pricing.lines).toHaveLength(2);
    expect(result.pricing.lines.map((l) => l.quantity)).toEqual([2, 4]);
    expect(result.pricing.total).toBe(540000);
    expect(result.pricing.lines.reduce((s, l) => s + l.lineTotal, 0)).toBe(540000);
    expect(new Set(result.pricing.lines.map((l) => l.bundleGroup)).size).toBe(1);
    expect(result.pricing.lines.every((l) => l.bundleId === 'b1' && l.bundleQuantity === 2)).toBe(true);
  });

  it('không áp khuyến mãi tự động lên dòng thuộc combo', async () => {
    repo.loadSaleContext.mockResolvedValue(
      context({
        promotions: [
          {
            id: 'km',
            name: 'Giảm 50%',
            type: 'PERCENTAGE',
            value: 50,
            minOrderAmount: 0,
            maxDiscountAmount: null,
            productIds: null,
            categoryIds: null,
            usageLimit: null,
            usedCount: 0,
          },
        ],
      }),
    );
    const result = await plan();
    expect(result.pricing.promotionDiscount).toBe(0);
    expect(result.pricing.total).toBe(270000);
    expect(result.promotionIds).toEqual([]);
  });

  it('gộp tồn món lẻ và món trong combo khi kiểm hết hàng', async () => {
    repo.loadSaleContext.mockResolvedValue(
      context({ variants: [variant('a', 100000, { onHand: 1 }), variant('b', 100000)] }),
    );
    const result = await plan({ items: [{ variantId: 'a', quantity: 1 }] });
    expect(result.shortages).toEqual([
      expect.objectContaining({ variantId: 'a', requested: 2, sellable: 1 }),
    ]);
  });

  it('báo hết hàng khi một món thành phần không đủ cho số combo', async () => {
    repo.loadSaleContext.mockResolvedValue(
      context({ variants: [variant('a', 100000), variant('b', 100000, { onHand: 3 })] }),
    );
    const result = await plan({ bundles: [{ bundleId: 'b1', quantity: 2 }] });
    expect(result.shortages).toEqual([
      expect.objectContaining({ variantId: 'b', requested: 4, sellable: 3 }),
    ]);
  });

  it.each([
    ['ngừng bán', { isActive: false }, 'đã ngừng bán'],
    ['không bán tại quầy', { channels: 'ONLINE' }, 'không bán tại quầy'],
    ['chưa tới thời gian', { startDate: new Date(Date.now() + 86400000) }, 'chưa đến thời gian bán'],
    ['hết thời gian', { endDate: new Date(Date.now() - 86400000) }, 'đã hết thời gian bán'],
  ])('chặn combo %s', async (_name, over, message) => {
    repo.loadSaleContext.mockResolvedValue(context({ bundles: [bundle(over)] }));
    await expect(plan()).rejects.toThrow(message);
  });

  it('chặn combo khi một món thành phần ngừng kinh doanh', async () => {
    repo.loadSaleContext.mockResolvedValue(
      context({ variants: [variant('a', 100000), variant('b', 100000, { productActive: false })] }),
    );
    await expect(plan()).rejects.toThrow('Combo Combo dưỡng da ngừng bán vì món SP b đã ngừng kinh doanh');
  });

  it('ghi tên combo vào cảnh báo thiếu tồn của món thuộc combo', async () => {
    repo.loadSaleContext.mockResolvedValue(
      context({ variants: [variant('a', 100000), variant('b', 100000, { onHand: 1 })] }),
    );
    const result = await plan();
    expect(result.shortages[0].bundleNames).toEqual(['Combo dưỡng da']);
  });

  it('chặn combo không tồn tại và giỏ trống', async () => {
    repo.loadSaleContext.mockResolvedValue(context({ bundles: [] }));
    await expect(plan()).rejects.toThrow('Có combo trong giỏ không tồn tại');
    await expect(plan({ bundles: [] })).rejects.toThrow(BadRequestException);
  });
});
