import { Injectable } from '@nestjs/common';
import { Coupon, Prisma, Promotion } from '@prisma/client';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { STORE_SHIPPING_POLICY } from '@modules/customer-experience/domain/pricing-engine';
import {
  CouponData,
  CouponView,
  IPromotionRepository,
  MoneyPair,
  PromotionData,
  PromotionPerformance,
  PromotionPerformanceQuery,
  PromotionView,
} from '../../domain/repositories/promotion.repository.interface';

const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
const ids = (json: Prisma.JsonValue | null) => (Array.isArray(json) ? (json as string[]) : null);

// Cùng cách ghi nhận như báo cáo doanh thu: POS lúc bán, online lúc hoàn tất (đơn COMPLETED / RETURNED)
const storeClause = (column: Prisma.Sql, storeIds?: string[]) =>
  storeIds
    ? storeIds.length
      ? Prisma.sql`AND ${column} IN (${Prisma.join(storeIds.map((id) => Prisma.sql`${id}::uuid`))})`
      : Prisma.sql`AND false`
    : Prisma.empty;

const returnStoreClause = (storeIds?: string[]) =>
  storeIds
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM orders so WHERE so.id = r.order_id ${storeClause(Prisma.sql`so.store_id`, storeIds)})`
    : Prisma.empty;

const recognizedSales = (from: Date, to: Date, storeIds?: string[]) => Prisma.sql`
  sales AS (
    SELECT o.id, o.total_amount, o.shipping_fee,
      CASE WHEN o.order_type = 'POS' THEN o.created_at
        ELSE (SELECT min(h.created_at) FROM order_status_history h WHERE h.order_id = o.id AND h.status = 'COMPLETED')
      END AS recognized_at
    FROM orders o WHERE o.status IN ('COMPLETED', 'RETURNED') ${storeClause(Prisma.sql`o.store_id`, storeIds)}
  ),
  rec AS (SELECT * FROM sales WHERE recognized_at >= ${from} AND recognized_at < ${to})`;

const returnedAt = (from: Date, to: Date) => Prisma.sql`
  (SELECT min(h.created_at) FROM return_status_history h WHERE h.return_order_id = r.id AND h.status = 'COMPLETED') >= ${from}
  AND (SELECT min(h.created_at) FROM return_status_history h WHERE h.return_order_id = r.id AND h.status = 'COMPLETED') < ${to}`;

// Phạm vi khuyến mãi: theo mã sản phẩm hoặc danh mục; để trống cả hai là áp mọi sản phẩm
const scopeClause = (products: string[] | null, categories: string[] | null): Prisma.Sql => {
  const parts: Prisma.Sql[] = [];
  if (products?.length) parts.push(Prisma.sql`p.id = ANY(${products}::uuid[])`);
  if (categories?.length) parts.push(Prisma.sql`p.category_id = ANY(${categories}::uuid[])`);
  return parts.length ? Prisma.sql`AND (${Prisma.join(parts, ' OR ')})` : Prisma.empty;
};

const toPromotion = (p: Promotion & { _count?: { coupons: number } }): PromotionView => ({
  id: p.id,
  name: p.name,
  description: p.description,
  type: p.type,
  value: Number(p.value),
  minOrderAmount: Number(p.minOrderAmount),
  maxDiscountAmount: num(p.maxDiscountAmount),
  startDate: p.startDate,
  endDate: p.endDate,
  usageLimit: p.usageLimit,
  isFlashSale: p.isFlashSale,
  applicableProducts: ids(p.applicableProducts),
  applicableCategories: ids(p.applicableCategories),
  isActive: p.isActive,
  usedCount: p.usedCount,
  couponCount: p._count?.coupons ?? 0,
  planId: p.planId,
  createdAt: p.createdAt,
});

const toCoupon = (c: Coupon): CouponView => ({
  id: c.id,
  code: c.code,
  promotionId: c.promotionId,
  customerId: c.customerId,
  discountType: c.discountType,
  discountValue: Number(c.discountValue),
  minOrderAmount: Number(c.minOrderAmount),
  maxDiscountAmount: num(c.maxDiscountAmount),
  maxUses: c.maxUses,
  maxUsesPerCustomer: c.maxUsesPerCustomer,
  startDate: c.startDate,
  endDate: c.endDate,
  usedCount: c.usedCount,
  isActive: c.isActive,
  createdAt: c.createdAt,
});

const jsonArray = (value: string[] | null | undefined) =>
  value === undefined ? undefined : value === null ? Prisma.DbNull : value;

const promotionInput = (data: Partial<PromotionData>) => ({
  ...data,
  applicableProducts: jsonArray(data.applicableProducts),
  applicableCategories: jsonArray(data.applicableCategories),
});

const COUNT = { _count: { select: { coupons: true } } } as const;

@Injectable()
export class PrismaPromotionRepository implements IPromotionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPromotions(filter: {
    skip: number;
    take: number;
    search?: string;
    isActive?: boolean;
    isFlashSale?: boolean;
    runningAt?: Date;
  }) {
    const where: Prisma.PromotionWhereInput = {
      isActive: filter.isActive,
      isFlashSale: filter.isFlashSale,
      name: filter.search ? { contains: filter.search, mode: 'insensitive' } : undefined,
      ...(filter.runningAt
        ? { startDate: { lte: filter.runningAt }, endDate: { gt: filter.runningAt } }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.promotion.findMany({
        where,
        include: COUNT,
        orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
        skip: filter.skip,
        take: filter.take,
      }),
      this.prisma.promotion.count({ where }),
    ]);
    return { items: rows.map(toPromotion), total };
  }

  async findPromotion(id: string) {
    const row = await this.prisma.promotion.findUnique({ where: { id }, include: COUNT });
    return row ? toPromotion(row) : null;
  }

  async getPromotionPerformance(q: PromotionPerformanceQuery): Promise<PromotionPerformance> {
    const attributedFilter =
      q.type === 'FREE_SHIPPING'
        ? Prisma.sql`EXISTS (SELECT 1 FROM promotion_order_usages u WHERE u.order_id = oi.order_id AND u.promotion_id = ${q.promotionId}::uuid)`
        : Prisma.sql`oi.promotion_id = ${q.promotionId}::uuid`;
    const scope = scopeClause(q.applicableProducts, q.applicableCategories);

    const [attributed] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${recognizedSales(q.from, q.to, q.storeIds)},
      sold AS (
        SELECT oi.order_id, oi.quantity,
          CASE WHEN oi.promotion_id = ${q.promotionId}::uuid
            THEN COALESCE((oi.pricing_snapshot->>'lineDiscount')::numeric, oi.discount_amount) ELSE 0 END AS discount,
          oi.unit_price * oi.quantity AS gross, oi.total_price - oi.points_discount AS net
        FROM rec JOIN order_items oi ON oi.order_id = rec.id WHERE ${attributedFilter}
      ),
      back AS (
        SELECT coalesce(sum(ri.refund_amount), 0) AS refund
        FROM return_orders r
        JOIN return_order_items ri ON ri.return_order_id = r.id
        JOIN order_items oi ON oi.id = ri.order_item_id
        WHERE r.status = 'COMPLETED' AND ${attributedFilter} AND ${returnedAt(q.from, q.to)} ${returnStoreClause(q.storeIds)}
      )
      SELECT (SELECT count(DISTINCT order_id) FROM sold) AS orders,
        (SELECT coalesce(sum(quantity), 0) FROM sold) AS units,
        (SELECT coalesce(sum(discount), 0) FROM sold) AS discount,
        (SELECT coalesce(sum(gross), 0) FROM sold) AS gross,
        (SELECT coalesce(sum(net), 0) FROM sold) - (SELECT refund FROM back) AS net`;

    const [inPeriod, baseline] = await Promise.all([
      this.scopeProfit(q.from, q.to, scope, q.storeIds),
      this.scopeProfit(q.baselineFrom, q.baselineTo, scope, q.storeIds),
    ]);

    const [waived] = await this.prisma.$queryRaw<{ orders: bigint }[]>`
      WITH ${recognizedSales(q.from, q.to, q.storeIds)}
      SELECT count(DISTINCT rec.id) AS orders
      FROM rec JOIN promotion_order_usages u ON u.order_id = rec.id
      WHERE u.promotion_id = ${q.promotionId}::uuid AND rec.shipping_fee = 0
        AND (rec.total_amount - rec.shipping_fee) < ${STORE_SHIPPING_POLICY.freeFrom}`;

    return {
      orderCount: Number(attributed?.orders ?? 0),
      unitCount: Number(attributed?.units ?? 0),
      discountTotal: Number(attributed?.discount ?? 0),
      grossRevenue: Number(attributed?.gross ?? 0),
      netRevenue: Number(attributed?.net ?? 0),
      inPeriod,
      baseline,
      shippingWaivedOrders: q.type === 'FREE_SHIPPING' ? Number(waived?.orders ?? 0) : 0,
    };
  }

  // Doanh thu thuần và giá vốn của mọi dòng thuộc phạm vi khuyến mãi, đã trừ hàng trả cùng phạm vi
  private async scopeProfit(from: Date, to: Date, scope: Prisma.Sql, storeIds?: string[]): Promise<MoneyPair> {
    const [row] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${recognizedSales(from, to, storeIds)},
      sold AS (
        SELECT coalesce(sum(oi.total_price - oi.points_discount), 0) AS revenue,
          coalesce(sum(oi.unit_cost * oi.quantity), 0) AS cost
        FROM rec JOIN order_items oi ON oi.order_id = rec.id
        JOIN product_variants v ON v.id = oi.product_variant_id
        JOIN products p ON p.id = v.product_id
        WHERE true ${scope}
      ),
      back AS (
        SELECT coalesce(sum(ri.refund_amount), 0) AS revenue,
          coalesce(sum(ri.quantity * oi.unit_cost), 0) AS cost
        FROM return_orders r
        JOIN return_order_items ri ON ri.return_order_id = r.id
        JOIN order_items oi ON oi.id = ri.order_item_id
        JOIN product_variants v ON v.id = ri.product_variant_id
        JOIN products p ON p.id = v.product_id
        WHERE r.status = 'COMPLETED' AND ${returnedAt(from, to)} ${returnStoreClause(storeIds)} ${scope}
      )
      SELECT (SELECT revenue FROM sold) - (SELECT revenue FROM back) AS revenue,
        (SELECT cost FROM sold) - (SELECT cost FROM back) AS cost`;
    return { revenue: Number(row?.revenue ?? 0), cost: Number(row?.cost ?? 0) };
  }

  async createPromotion(data: PromotionData) {
    return toPromotion(
      await this.prisma.promotion.create({
        data: { ...promotionInput(data), name: data.name, type: data.type, value: data.value, startDate: data.startDate, endDate: data.endDate },
        include: COUNT,
      }),
    );
  }

  async updatePromotion(id: string, data: Partial<PromotionData>) {
    return toPromotion(
      await this.prisma.promotion.update({ where: { id }, data: promotionInput(data), include: COUNT }),
    );
  }

  async setPromotionActive(id: string, isActive: boolean) {
    return toPromotion(
      await this.prisma.promotion.update({ where: { id }, data: { isActive }, include: COUNT }),
    );
  }

  async findMissingProducts(list: string[]) {
    const found = await this.prisma.product.findMany({ where: { id: { in: list } }, select: { id: true } });
    const set = new Set(found.map((x) => x.id));
    return list.filter((id) => !set.has(id));
  }

  async findMissingCategories(list: string[]) {
    const found = await this.prisma.category.findMany({ where: { id: { in: list } }, select: { id: true } });
    const set = new Set(found.map((x) => x.id));
    return list.filter((id) => !set.has(id));
  }

  async customerExists(id: string) {
    return (await this.prisma.customer.count({ where: { id } })) > 0;
  }

  async findCoupons(filter: {
    skip: number;
    take: number;
    search?: string;
    promotionId?: string;
    isActive?: boolean;
  }) {
    const where: Prisma.CouponWhereInput = {
      promotionId: filter.promotionId,
      isActive: filter.isActive,
      code: filter.search ? { contains: filter.search.toUpperCase() } : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.coupon.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: filter.skip,
        take: filter.take,
      }),
      this.prisma.coupon.count({ where }),
    ]);
    return { items: rows.map(toCoupon), total };
  }

  async findCoupon(id: string) {
    const row = await this.prisma.coupon.findUnique({ where: { id } });
    return row ? toCoupon(row) : null;
  }

  async codesTaken(codes: string[]) {
    const rows = await this.prisma.coupon.findMany({
      where: { code: { in: codes } },
      select: { code: true },
    });
    return rows.map((r) => r.code);
  }

  async createCoupons(codes: string[], data: CouponData): Promise<CouponView[] | null> {
    try {
      const rows = await this.prisma.$transaction(
        codes.map((code) => this.prisma.coupon.create({ data: { ...data, code } })),
      );
      return rows.map(toCoupon);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
      throw error;
    }
  }

  async updateCoupon(id: string, data: Partial<CouponData>) {
    return toCoupon(await this.prisma.coupon.update({ where: { id }, data }));
  }

  async setCouponActive(id: string, isActive: boolean) {
    return toCoupon(await this.prisma.coupon.update({ where: { id }, data: { isActive } }));
  }
}
