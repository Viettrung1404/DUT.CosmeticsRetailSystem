import { Injectable } from '@nestjs/common';
import { Prisma, PromotionPlan } from '@prisma/client';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { toVnDay } from '@modules/reports/application/utils/report-calculations';
import {
  IPromotionPlanRepository,
  PlanProgressRow,
  PlanPromotionInput,
  PlanStatus,
  PromotionPlanView,
} from '../../domain/repositories/promotion-plan.repository.interface';
import { GroupPlan, PlanFacts } from '../../domain/promotion-plan';

const num = (v: unknown) => Number(v ?? 0);
const ids = (json: Prisma.JsonValue | null) => (Array.isArray(json) ? (json as string[]) : null);
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

const toPlan = (p: PromotionPlan): PromotionPlanView => ({
  id: p.id,
  name: p.name,
  startDay: p.startDay.toISOString().slice(0, 10),
  endDay: p.endDay.toISOString().slice(0, 10),
  status: p.status as PlanStatus,
  note: p.note,
  changeNote: p.changeNote,
  groups: p.details as unknown as GroupPlan[],
  sentAt: p.sentAt,
});

// Mỗi danh mục quy về nhóm hàng gốc (danh mục không có cha)
const ROOTS = Prisma.sql`
  roots AS (
    WITH RECURSIVE tree AS (
      SELECT id, id AS root_id FROM categories WHERE parent_id IS NULL
      UNION
      SELECT c.id, t.root_id FROM categories c JOIN tree t ON c.parent_id = t.id
    )
    SELECT * FROM tree
  )`;

@Injectable()
export class PrismaPromotionPlanRepository implements IPromotionPlanRepository {
  constructor(private readonly prisma: PrismaService) {}

  async facts(input: { salesFrom: Date; soldFrom: Date; now: Date; endDay: string; soonExpiryDay: string }): Promise<PlanFacts> {
    const { salesFrom, soldFrom, now, endDay, soonExpiryDay } = input;
    const [groups, stores, sales, promotions, stock, leads] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${ROOTS}
        SELECT r.id, r.name, coalesce(array_agg(t.id::text) FILTER (WHERE t.id <> r.id), '{}') AS leaf_ids
        FROM categories r JOIN roots t ON t.root_id = r.id
        WHERE r.parent_id IS NULL AND r.is_active GROUP BY r.id, r.name ORDER BY r.name`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT s.id, s.name, s.type,
          (SELECT mode() WITHIN GROUP (ORDER BY extract(isodow FROM t.shipped_at AT TIME ZONE 'Asia/Ho_Chi_Minh'))
            FROM inventory_transfers t
            WHERE t.to_store_id = s.id AND t.shipped_at > ${now}::timestamptz - interval '90 days' AND t.shipped_at <= ${now})::int AS trip_weekday
        FROM stores s WHERE s.is_active ORDER BY s.code`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${ROOTS}
        SELECT to_char(o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day, t.root_id AS group_id, o.store_id,
          sum(oi.quantity)::int AS units, sum(oi.unit_price * oi.quantity) AS gross,
          sum(coalesce(oi.unit_cost, v.cost_price, 0) * oi.quantity) AS cost
        FROM orders o JOIN order_items oi ON oi.order_id = o.id
        JOIN product_variants v ON v.id = oi.product_variant_id JOIN products p ON p.id = v.product_id
        JOIN roots t ON t.id = p.category_id
        WHERE o.status <> 'CANCELLED' AND o.created_at >= ${salesFrom} AND o.created_at <= ${now}
        GROUP BY 1, 2, 3`,
      // Đợt đã hủy không phải ngày giảm giá thật, không được học theo
      this.prisma.promotion.findMany({ where: { type: 'PERCENTAGE', OR: [{ planId: null }, { plan: { status: { not: 'CANCELLED' } } }] } }),
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${ROOTS},
        sold AS (
          SELECT o.store_id, oi.product_variant_id AS vid, sum(oi.quantity)::int AS qty,
            coalesce(sum(oi.quantity) FILTER (WHERE o.created_at >= ${now}::timestamptz - interval '28 days'), 0)::int AS qty28
          FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.status <> 'CANCELLED' AND o.created_at >= ${soldFrom} AND o.created_at <= ${now} GROUP BY 1, 2
        ),
        coming AS (
          SELECT store_id, vid, sum(qty)::int AS qty, coalesce(sum(qty) FILTER (WHERE in_time), 0)::int AS in_time
          FROM (
            SELECT po.store_id, i.product_variant_id AS vid, greatest(i.quantity_ordered - i.quantity_received, 0) AS qty,
              po.expected_date <= ${endDay}::date AS in_time
            FROM purchase_orders po JOIN purchase_order_items i ON i.purchase_order_id = po.id
            WHERE po.status IN ('DRAFT', 'SENT', 'CONFIRMED', 'PARTIALLY_RECEIVED')
            UNION ALL
            SELECT t.to_store_id, i.product_variant_id, coalesce(i.quantity_shipped, i.quantity_approved, i.quantity_requested), true
            FROM inventory_transfers t JOIN inventory_transfer_items i ON i.transfer_id = t.id
            WHERE t.status IN ('REQUESTED', 'APPROVED', 'SHIPPED')
          ) x GROUP BY 1, 2
        ),
        expiring AS (
          SELECT store_id, product_variant_id AS vid, sum(quantity)::int AS qty FROM batches
          WHERE is_active AND quantity > 0 AND expiry_date < ${soonExpiryDay}::date GROUP BY 1, 2
        ),
        have AS (SELECT store_id, product_variant_id AS vid, sum(quantity)::int AS qty FROM inventory GROUP BY 1, 2),
        places AS (SELECT store_id, vid FROM sold UNION SELECT store_id, vid FROM have UNION SELECT store_id, vid FROM coming)
        SELECT pl.store_id, t.root_id AS group_id, pl.vid, v.sku, p.name, coalesce(s.qty, 0) AS sold, coalesce(s.qty28, 0) AS sold28, coalesce(h.qty, 0) AS on_hand,
          coalesce(c.qty, 0) AS incoming, coalesce(c.in_time, 0) AS in_time, coalesce(e.qty, 0) AS expiring
        FROM places pl
        JOIN product_variants v ON v.id = pl.vid JOIN products p ON p.id = v.product_id JOIN roots t ON t.id = p.category_id
        LEFT JOIN sold s USING (store_id, vid) LEFT JOIN have h USING (store_id, vid)
        LEFT JOIN coming c USING (store_id, vid) LEFT JOIN expiring e USING (store_id, vid)`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${ROOTS}
        SELECT x.group_id, avg(x.days) AS days FROM (
          SELECT DISTINCT t.root_id AS group_id, po.id, po.received_date - (po.approved_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS days
          FROM purchase_orders po JOIN purchase_order_items i ON i.purchase_order_id = po.id
          JOIN product_variants v ON v.id = i.product_variant_id JOIN products p ON p.id = v.product_id JOIN roots t ON t.id = p.category_id
          WHERE po.approved_at IS NOT NULL AND po.received_date >= (po.approved_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        ) x GROUP BY 1`,
    ]);
    return {
      groups: groups.map((r) => ({ id: r.id as string, name: r.name as string, leafIds: r.leaf_ids as string[] })),
      stores: stores.map((r) => ({
        id: r.id as string,
        name: r.name as string,
        isWarehouse: r.type === 'WAREHOUSE',
        tripWeekday: r.trip_weekday === null ? null : num(r.trip_weekday),
      })),
      sales: sales.map((r) => ({
        day: r.day as string,
        groupId: r.group_id as string,
        storeId: r.store_id as string,
        units: num(r.units),
        gross: num(r.gross),
        cost: num(r.cost),
      })),
      promotions: promotions.map((p) => ({
        id: p.id,
        planId: p.planId,
        name: p.name,
        percent: Number(p.value),
        startDay: toVnDay(p.startDate),
        endDay: toVnDay(new Date(p.endDate.getTime() - 1)),
        categories: ids(p.applicableCategories),
        products: ids(p.applicableProducts),
        isActive: p.isActive,
      })),
      stock: stock.map((r) => ({
        storeId: r.store_id as string,
        groupId: r.group_id as string,
        variantId: r.vid as string,
        sku: r.sku as string,
        productName: r.name as string,
        sold: num(r.sold),
        sold28: num(r.sold28),
        onHand: num(r.on_hand),
        incomingAll: num(r.incoming),
        incomingInTime: num(r.in_time),
        soonExpiry: num(r.expiring),
      })),
      leadDays: new Map(leads.map((r) => [r.group_id as string, num(r.days)])),
    };
  }

  async roleNameOf(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: { select: { name: true } } } });
    return user?.role?.name ?? null;
  }

  async activePlans(fromDay: string): Promise<PromotionPlanView[]> {
    const rows = await this.prisma.promotionPlan.findMany({ where: { endDay: { gte: asDate(fromDay) } }, orderBy: [{ startDay: 'asc' }, { createdAt: 'asc' }] });
    return rows.map(toPlan);
  }

  async findPlan(id: string): Promise<PromotionPlanView | null> {
    const row = await this.prisma.promotionPlan.findUnique({ where: { id } });
    return row ? toPlan(row) : null;
  }

  async progress(since: Date): Promise<PlanProgressRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${ROOTS},
      docs AS (
        SELECT po.store_id, i.product_variant_id AS vid, i.quantity_ordered AS qty
        FROM purchase_orders po JOIN purchase_order_items i ON i.purchase_order_id = po.id
        WHERE po.status <> 'CANCELLED' AND po.created_at >= ${since}
        UNION ALL
        SELECT t.to_store_id, i.product_variant_id, coalesce(i.quantity_shipped, i.quantity_approved, i.quantity_requested)
        FROM inventory_transfers t JOIN inventory_transfer_items i ON i.transfer_id = t.id
        WHERE t.status NOT IN ('CANCELLED', 'REJECTED') AND t.created_at >= ${since}
      )
      SELECT r.root_id AS group_id, d.store_id, sum(d.qty)::int AS qty
      FROM docs d JOIN product_variants v ON v.id = d.vid JOIN products p ON p.id = v.product_id JOIN roots r ON r.id = p.category_id
      GROUP BY 1, 2`;
    return rows.map((r) => ({ groupId: r.group_id as string, storeId: r.store_id as string, quantity: num(r.qty) }));
  }

  async createPlan(
    plan: Omit<PromotionPlanView, 'id' | 'status' | 'changeNote'> & { createdBy: string },
    promotions: PlanPromotionInput[],
  ): Promise<PromotionPlanView> {
    const row = await this.prisma.promotionPlan.create({
      data: {
        name: plan.name,
        startDay: asDate(plan.startDay),
        endDay: asDate(plan.endDay),
        note: plan.note,
        details: plan.groups as unknown as Prisma.InputJsonValue,
        createdBy: plan.createdBy,
        sentAt: plan.sentAt,
        promotions: {
          create: promotions.map((p) => ({
            name: p.name,
            type: 'PERCENTAGE',
            value: p.value,
            startDate: p.startDate,
            endDate: p.endDate,
            applicableCategories: p.categories,
          })),
        },
      },
    });
    return toPlan(row);
  }

  async moveDates(
    id: string,
    data: Pick<PromotionPlanView, 'startDay' | 'endDay' | 'changeNote' | 'groups'>,
    dates: { startDate: Date; endDate: Date },
  ): Promise<PromotionPlanView> {
    const row = await this.prisma.promotionPlan.update({
      where: { id },
      data: {
        startDay: asDate(data.startDay),
        endDay: asDate(data.endDay),
        changeNote: data.changeNote,
        details: data.groups as unknown as Prisma.InputJsonValue,
        promotions: { updateMany: { where: {}, data: dates } },
      },
    });
    return toPlan(row);
  }

  async cancelPlan(id: string, changeNote: string): Promise<PromotionPlanView> {
    const row = await this.prisma.promotionPlan.update({
      where: { id },
      data: { status: 'CANCELLED', changeNote, promotions: { updateMany: { where: {}, data: { isActive: false } } } },
    });
    return toPlan(row);
  }
}
