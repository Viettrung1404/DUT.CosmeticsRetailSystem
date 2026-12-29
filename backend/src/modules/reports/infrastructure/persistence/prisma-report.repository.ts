import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@infrastructure/database/prisma.service';
import {
  AlertCounts,
  AlertWants,
  BundleSalesRow,
  CategoryRevenueRow,
  CategorySeriesRow,
  ClearancePromotionRow,
  ClearanceVariantRow,
  ChannelRow,
  CoPurchaseData,
  CustomerActivityRow,
  CustomerGroupRow,
  DutyCounts,
  DutyMarks,
  LatePurchaseOrderRow,
  DeadStockRow,
  ExpiringBatchRow,
  HeatmapRow,
  HrSummaryRow,
  IReportRepository,
  OrderOutcomeRow,
  PayrollRow,
  ProductSalesRow,
  ReportFilter,
  RevenueRow,
  SlowMoverRow,
  StaffRow,
  StockRow,
  StoreRow,
  SupplierLeadTimeRow,
  SupplierReceiptRow,
  IncomingRow,
  SupplierRef,
} from '../../domain/repositories/report.repository.interface';

import { DAY_MS } from '../../application/utils/report-calculations';
import { STORE_SALES_WINDOW_DAYS } from '../../application/utils/stock-calculations';

const n = (v: unknown) => Number(v ?? 0);

const storeClause = (storeIds?: string[], column = Prisma.sql`o.store_id`) =>
  storeIds
    ? storeIds.length
      ? Prisma.sql`AND ${column} IN (${Prisma.join(storeIds.map((id) => Prisma.sql`${id}::uuid`))})`
      : Prisma.sql`AND false`
    : Prisma.empty;

const staffClause = (employeeId?: string) =>
  employeeId ? Prisma.sql`AND o.sales_staff_id = ${employeeId}::uuid` : Prisma.empty;

// Danh mục được chọn và toàn bộ danh mục con của nó
const categoryClause = (categoryId?: string, column = Prisma.sql`p.category_id`) =>
  categoryId
    ? Prisma.sql`AND ${column} IN (
        WITH RECURSIVE tree AS (
          SELECT id FROM categories WHERE id = ${categoryId}::uuid
          UNION ALL
          SELECT c.id FROM categories c JOIN tree t ON c.parent_id = t.id
        )
        SELECT id FROM tree)`
    : Prisma.empty;

// doanh thu thuần tiền hàng (không phí ship, không thuế), thời điểm ghi nhận theo kênh
const salesCte = (f: ReportFilter) => Prisma.sql`
  sales AS (
    SELECT o.id, o.store_id, o.sales_staff_id, o.customer_id, o.order_type,
      (o.total_amount - o.shipping_fee - o.tax_amount) AS revenue,
      o.discount_amount AS discount, o.shipping_fee AS shipping,
      CASE WHEN o.order_type = 'POS' THEN o.created_at
        ELSE (SELECT min(h.created_at) FROM order_status_history h WHERE h.order_id = o.id AND h.status = 'COMPLETED')
      END AS recognized_at
    FROM orders o
    WHERE o.status IN ('COMPLETED', 'RETURNED')
      AND o.created_at <= ${f.to}
      -- chỉ loại sớm đơn chắc chắn ghi nhận trước kỳ; điều kiện đúng vẫn nằm ở "recognized"
      AND ((o.order_type = 'POS' AND o.created_at >= ${f.from})
        OR (o.order_type <> 'POS' AND o.id IN (
          SELECT h.order_id FROM order_status_history h WHERE h.status = 'COMPLETED' AND h.created_at >= ${f.from})))
      ${storeClause(f.storeIds)} ${staffClause(f.employeeId)}
  ),
  recognized AS (
    SELECT * FROM sales WHERE recognized_at >= ${f.from} AND recognized_at < ${f.to}
  )`;

const returnsCte = (f: ReportFilter) => Prisma.sql`
  returned AS (
    SELECT r.id, o.store_id, o.sales_staff_id, r.refund_amount,
      (SELECT min(h.created_at) FROM return_status_history h WHERE h.return_order_id = r.id AND h.status = 'COMPLETED') AS returned_at,
      (SELECT coalesce(sum(ri.quantity * oi.unit_cost), 0) FROM return_order_items ri
         JOIN order_items oi ON oi.id = ri.order_item_id WHERE ri.return_order_id = r.id) AS returned_cost
    FROM return_orders r JOIN orders o ON o.id = r.order_id
    WHERE r.status = 'COMPLETED'
      AND r.created_at <= ${f.to}
      ${storeClause(f.storeIds)} ${staffClause(f.employeeId)}
  )`;

@Injectable()
export class PrismaReportRepository implements IReportRepository {
  constructor(private readonly prisma: PrismaService) {}

  async revenueSeries(f: ReportFilter, granularity: 'day' | 'month'): Promise<RevenueRow[]> {
    const format = granularity === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}, ${returnsCte(f)},
      sold AS (
        SELECT to_char(s.recognized_at + interval '7 hour', ${format}) AS period,
          count(*)::int AS orders, sum(s.revenue) AS revenue,
          sum(s.discount) AS discount, sum(s.shipping) AS shipping,
          sum((SELECT coalesce(sum(oi.unit_cost * oi.quantity), 0) FROM order_items oi WHERE oi.order_id = s.id)) AS cost
        FROM recognized s GROUP BY 1
      ),
      back AS (
        SELECT to_char(r.returned_at + interval '7 hour', ${format}) AS period,
          sum(r.refund_amount) AS returns, sum(r.returned_cost) AS returned_cost
        FROM returned r WHERE r.returned_at >= ${f.from} AND r.returned_at < ${f.to} GROUP BY 1
      )
      SELECT coalesce(s.period, b.period) AS period, coalesce(s.orders, 0) AS orders,
        coalesce(s.revenue, 0)::text AS revenue, coalesce(s.discount, 0)::text AS discount,
        coalesce(s.shipping, 0)::text AS shipping, coalesce(s.cost, 0)::text AS cost,
        coalesce(b.returns, 0)::text AS returns, coalesce(b.returned_cost, 0)::text AS returned_cost
      FROM sold s FULL JOIN back b ON b.period = s.period
      ORDER BY 1`;
    return rows.map((r) => ({
      period: r.period as string,
      orders: n(r.orders),
      revenue: n(r.revenue),
      discount: n(r.discount),
      shipping: n(r.shipping),
      cost: n(r.cost),
      returns: n(r.returns),
      returnedCost: n(r.returned_cost),
    }));
  }

  async orderOutcomes(f: ReportFilter, granularity: 'day' | 'month'): Promise<OrderOutcomeRow[]> {
    const format = granularity === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT to_char(o.created_at + interval '7 hour', ${format}) AS period,
        count(*)::int AS placed,
        count(*) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled
      FROM orders o
      WHERE o.created_at >= ${f.from} AND o.created_at < ${f.to}
        ${storeClause(f.storeIds)} ${staffClause(f.employeeId)}
      GROUP BY 1 ORDER BY 1`;
    return rows.map((r) => ({
      period: r.period as string,
      placed: n(r.placed),
      cancelled: n(r.cancelled),
    }));
  }

  async revenueByChannel(f: ReportFilter): Promise<ChannelRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}
      SELECT order_type AS channel, count(*)::int AS orders, sum(revenue)::text AS revenue
      FROM recognized GROUP BY 1 ORDER BY 1`;
    return rows.map((r) => ({ channel: r.channel as string, orders: n(r.orders), revenue: n(r.revenue) }));
  }

  // Doanh thu dòng = thành tiền dòng trừ phần điểm phân bổ; giảm giá cấp đơn chưa chia về dòng
  async productSales(f: ReportFilter, limit: number): Promise<ProductSalesRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}
      SELECT oi.product_variant_id, v.product_id, v.sku, max(oi.product_name) AS product_name,
        sum(oi.quantity)::int AS quantity,
        sum(oi.total_price - oi.points_discount)::text AS revenue,
        sum(oi.unit_cost * oi.quantity)::text AS cost
      FROM recognized s
      JOIN order_items oi ON oi.order_id = s.id
      JOIN product_variants v ON v.id = oi.product_variant_id
      JOIN products p ON p.id = v.product_id
      WHERE true ${categoryClause(f.categoryId)}
      GROUP BY oi.product_variant_id, v.product_id, v.sku
      ORDER BY sum(oi.quantity) DESC, v.sku
      LIMIT ${limit}`;
    return rows.map((r) => ({
      productId: r.product_id as string,
      productVariantId: r.product_variant_id as string,
      sku: r.sku as string,
      productName: r.product_name as string,
      quantity: n(r.quantity),
      revenue: n(r.revenue),
      cost: n(r.cost),
    }));
  }

  async bundleSales(f: ReportFilter): Promise<BundleSalesRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)},
      per_sale AS (
        SELECT oi.bundle_id, oi.bundle_group, max(oi.bundle_quantity) AS bundle_quantity,
          sum(oi.total_price - oi.points_discount) AS revenue,
          sum(oi.unit_cost * oi.quantity) AS cost
        FROM recognized s
        JOIN order_items oi ON oi.order_id = s.id
        WHERE oi.bundle_id IS NOT NULL
        GROUP BY oi.bundle_id, oi.bundle_group
      )
      SELECT b.id AS bundle_id, b.code, b.name,
        sum(p.bundle_quantity)::int AS bundles_sold,
        sum(p.revenue)::text AS revenue, sum(p.cost)::text AS cost
      FROM per_sale p JOIN product_bundles b ON b.id = p.bundle_id
      GROUP BY b.id, b.code, b.name
      ORDER BY sum(p.revenue) DESC, b.code`;
    return rows.map((r) => ({
      bundleId: r.bundle_id as string,
      code: r.code as string,
      name: r.name as string,
      bundlesSold: n(r.bundles_sold),
      revenue: n(r.revenue),
      cost: n(r.cost),
    }));
  }

  // còn tồn nhưng không bán được trong khoảng gần đây
  async slowMovers(
    storeIds: string[] | undefined,
    since: Date,
    limit: number,
    categoryId?: string,
  ): Promise<SlowMoverRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH stock AS (
        SELECT i.product_variant_id, sum(i.quantity)::int AS stock
        FROM inventory i WHERE i.quantity > 0 ${storeClause(storeIds, Prisma.sql`i.store_id`)}
        GROUP BY 1
      ),
      last_sale AS (
        SELECT oi.product_variant_id, max(o.created_at) AS last_sold_at
        FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status NOT IN ('CANCELLED') ${storeClause(storeIds)}
        GROUP BY 1
      )
      SELECT st.product_variant_id, v.product_id, v.sku, p.name AS product_name, st.stock, ls.last_sold_at
      FROM stock st
      JOIN product_variants v ON v.id = st.product_variant_id
      JOIN products p ON p.id = v.product_id
      LEFT JOIN last_sale ls ON ls.product_variant_id = st.product_variant_id
      WHERE (ls.last_sold_at IS NULL OR ls.last_sold_at < ${since}) ${categoryClause(categoryId)}
      ORDER BY ls.last_sold_at NULLS FIRST, st.stock DESC
      LIMIT ${limit}`;
    return rows.map((r) => ({
      productId: r.product_id as string,
      productVariantId: r.product_variant_id as string,
      sku: r.sku as string,
      productName: r.product_name as string,
      stock: n(r.stock),
      lastSoldAt: (r.last_sold_at as Date | null) ?? null,
    }));
  }

  async staffPerformance(f: ReportFilter): Promise<StaffRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}, ${returnsCte(f)}
      SELECT e.id AS employee_id, e.employee_code, u.full_name,
        count(s.id)::int AS orders, coalesce(sum(s.revenue), 0)::text AS revenue,
        (SELECT coalesce(sum(r.refund_amount), 0) FROM returned r
           WHERE r.sales_staff_id = e.id AND r.returned_at >= ${f.from} AND r.returned_at < ${f.to})::text AS returns,
        (SELECT coalesce(sum(c.amount), 0) FROM commissions c
           WHERE c.employee_id = e.id AND c.status <> 'CANCELLED' AND c.order_id IN (SELECT id FROM recognized))::text AS commission
      FROM recognized s
      JOIN employees e ON e.id = s.sales_staff_id
      JOIN users u ON u.id = e.user_id
      GROUP BY e.id, e.employee_code, u.full_name
      ORDER BY sum(s.revenue) DESC`;
    return rows.map((r) => ({
      employeeId: r.employee_id as string,
      employeeCode: r.employee_code as string,
      fullName: r.full_name as string,
      orders: n(r.orders),
      revenue: n(r.revenue),
      returns: n(r.returns),
      commission: n(r.commission),
    }));
  }

  async customerActivity(f: ReportFilter): Promise<CustomerActivityRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}
      SELECT s.customer_id, coalesce(c.full_name, u.full_name) AS full_name, max(s.recognized_at) AS last_purchase_at,
        count(*)::int AS frequency, sum(s.revenue)::text AS monetary
      FROM recognized s
      JOIN customers c ON c.id = s.customer_id
      LEFT JOIN users u ON u.id = c.user_id
      WHERE s.customer_id IS NOT NULL
      GROUP BY s.customer_id, c.full_name, u.full_name`;
    return rows.map((r) => ({
      customerId: r.customer_id as string,
      fullName: (r.full_name as string | null) ?? null,
      lastPurchaseAt: r.last_purchase_at as Date,
      frequency: n(r.frequency),
      monetary: n(r.monetary),
    }));
  }

  async lowStockCount(storeIds: string[] | undefined) {
    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM inventory i
      WHERE i.available_quantity < i.min_quantity ${storeClause(storeIds, Prisma.sql`i.store_id`)}`;
    return rows[0]?.count ?? 0;
  }

  async newCustomers(from: Date, to: Date, storeIds: string[] | undefined) {
    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM (
        SELECT DISTINCT ON (o.customer_id) o.customer_id, o.store_id, o.created_at
        FROM orders o
        WHERE o.customer_id IS NOT NULL AND o.status <> 'CANCELLED'
          AND o.customer_id IN (
            SELECT x.customer_id FROM orders x
            WHERE x.customer_id IS NOT NULL AND x.status <> 'CANCELLED' AND x.created_at >= ${from} AND x.created_at < ${to})
        ORDER BY o.customer_id, o.created_at
      ) first_order
      WHERE first_order.created_at >= ${from} AND first_order.created_at < ${to}
        ${storeClause(storeIds, Prisma.sql`first_order.store_id`)}`;
    return rows[0]?.count ?? 0;
  }

  async pendingOrders(storeIds: string[] | undefined) {
    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM orders o WHERE o.status = 'PENDING' ${storeClause(storeIds)}`;
    return rows[0]?.count ?? 0;
  }

  async alertCounts(storeIds: string[] | undefined, now: Date, todayStart: Date, wants: AlertWants): Promise<AlertCounts> {
    const over24hAt = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const transferStores = storeIds
      ? storeIds.length
        ? Prisma.sql`AND (t.from_store_id IN (${Prisma.join(storeIds.map((id) => Prisma.sql`${id}::uuid`))})
            OR t.to_store_id IN (${Prisma.join(storeIds.map((id) => Prisma.sql`${id}::uuid`))}))`
        : Prisma.sql`AND false`
      : Prisma.empty;
    const [orders, transfers, purchaseOrders, sessions] = await Promise.all([
      wants.orders
        ? this.prisma.$queryRaw<Record<string, unknown>[]>`
            SELECT count(*) FILTER (WHERE o.created_at < ${over24hAt})::int AS over,
              count(*) FILTER (WHERE o.created_at >= ${over24hAt})::int AS under
            FROM orders o WHERE o.status = 'PENDING' ${storeClause(storeIds)}`
        : [],
      wants.transfers
        ? this.prisma.$queryRaw<Record<string, unknown>[]>`
            SELECT count(*) FILTER (WHERE t.status IN ('REQUESTED', 'APPROVED'))::int AS to_process,
              count(*) FILTER (WHERE t.status = 'SHIPPED')::int AS to_receive
            FROM inventory_transfers t WHERE t.status IN ('REQUESTED', 'APPROVED', 'SHIPPED') ${transferStores}`
        : [],
      wants.purchaseOrders
        ? this.prisma.$queryRaw<Record<string, unknown>[]>`
            SELECT count(*)::int AS awaiting FROM purchase_orders po
            WHERE po.status IN ('SENT', 'CONFIRMED', 'PARTIALLY_RECEIVED') ${storeClause(storeIds, Prisma.sql`po.store_id`)}`
        : [],
      wants.posSessions
        ? this.prisma.$queryRaw<Record<string, unknown>[]>`
            SELECT count(*)::int AS open_count, count(*) FILTER (WHERE s.opened_at < ${todayStart})::int AS stale
            FROM pos_sessions s WHERE s.status = 'OPEN' ${storeClause(storeIds, Prisma.sql`s.store_id`)}`
        : [],
    ]);
    return {
      pendingOver24h: n(orders[0]?.over),
      pendingUnder24h: n(orders[0]?.under),
      transfersToProcess: n(transfers[0]?.to_process),
      transfersToReceive: n(transfers[0]?.to_receive),
      purchaseOrdersAwaiting: n(purchaseOrders[0]?.awaiting),
      posSessionsOpen: n(sessions[0]?.open_count),
      posSessionsStale: n(sessions[0]?.stale),
    };
  }

  // Hàng trả trừ vào đúng danh mục, theo ngày hoàn tất trả như doanh thu thuần
  async categoryRevenue(f: ReportFilter): Promise<CategoryRevenueRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}, ${returnsCte(f)},
      sold AS (
        SELECT p.category_id, sum(oi.quantity)::int AS quantity,
          sum(oi.total_price - oi.points_discount) AS revenue
        FROM recognized s
        JOIN order_items oi ON oi.order_id = s.id
        JOIN product_variants v ON v.id = oi.product_variant_id
        JOIN products p ON p.id = v.product_id
        WHERE true ${categoryClause(f.categoryId)}
        GROUP BY 1
      ),
      back AS (
        SELECT p.category_id, sum(ri.quantity)::int AS quantity, sum(ri.refund_amount) AS revenue
        FROM returned r
        JOIN return_order_items ri ON ri.return_order_id = r.id
        JOIN product_variants v ON v.id = ri.product_variant_id
        JOIN products p ON p.id = v.product_id
        WHERE r.returned_at >= ${f.from} AND r.returned_at < ${f.to} ${categoryClause(f.categoryId)}
        GROUP BY 1
      )
      SELECT c.id AS category_id, c.name AS category_name,
        coalesce(s.quantity, 0) - coalesce(b.quantity, 0) AS quantity,
        (coalesce(s.revenue, 0) - coalesce(b.revenue, 0))::text AS revenue
      FROM sold s
      FULL JOIN back b ON b.category_id = s.category_id
      JOIN categories c ON c.id = coalesce(s.category_id, b.category_id)
      ORDER BY coalesce(s.revenue, 0) - coalesce(b.revenue, 0) DESC, c.name`;
    return rows.map((r) => ({
      categoryId: r.category_id as string,
      categoryName: r.category_name as string,
      quantity: n(r.quantity),
      revenue: n(r.revenue),
    }));
  }

  async categorySeries(f: ReportFilter, granularity: 'day' | 'month'): Promise<CategorySeriesRow[]> {
    const format = granularity === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM';
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}, ${returnsCte(f)},
      moves AS (
        SELECT to_char(s.recognized_at + interval '7 hour', ${format}) AS period,
          p.category_id, (oi.total_price - oi.points_discount) AS revenue
        FROM recognized s
        JOIN order_items oi ON oi.order_id = s.id
        JOIN product_variants v ON v.id = oi.product_variant_id
        JOIN products p ON p.id = v.product_id
        UNION ALL
        SELECT to_char(r.returned_at + interval '7 hour', ${format}), p.category_id, -ri.refund_amount
        FROM returned r
        JOIN return_order_items ri ON ri.return_order_id = r.id
        JOIN product_variants v ON v.id = ri.product_variant_id
        JOIN products p ON p.id = v.product_id
        WHERE r.returned_at >= ${f.from} AND r.returned_at < ${f.to}
      )
      SELECT m.period, c.id AS category_id, c.name AS category_name, sum(m.revenue)::text AS revenue
      FROM moves m JOIN categories c ON c.id = m.category_id
      GROUP BY 1, 2, 3 ORDER BY 1, sum(m.revenue) DESC`;
    return rows.map((r) => ({
      period: r.period as string,
      categoryId: r.category_id as string,
      categoryName: r.category_name as string,
      revenue: n(r.revenue),
    }));
  }

  async salesHeatmap(f: ReportFilter): Promise<HeatmapRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)}
      SELECT (extract(isodow FROM s.recognized_at + interval '7 hour')::int - 1) AS weekday,
        extract(hour FROM s.recognized_at + interval '7 hour')::int AS hour,
        count(*)::int AS orders, sum(s.revenue)::text AS revenue
      FROM recognized s GROUP BY 1, 2 ORDER BY 1, 2`;
    return rows.map((r) => ({
      weekday: n(r.weekday),
      hour: n(r.hour),
      orders: n(r.orders),
      revenue: n(r.revenue),
    }));
  }

  async listStores(storeIds: string[] | undefined): Promise<StoreRow[]> {
    if (storeIds && !storeIds.length) return [];
    const rows = await this.prisma.store.findMany({
      where: storeIds ? { id: { in: storeIds } } : undefined,
      select: { id: true, code: true, name: true, type: true, isActive: true },
      orderBy: [{ type: 'asc' }, { code: 'asc' }],
    });
    return rows;
  }

  async reportConfig(): Promise<unknown | null> {
    const row = await this.prisma.setting.findUnique({ where: { key: 'report_config' }, select: { value: true } });
    return row?.value ?? null;
  }

  async stockRows(storeIds: string[] | undefined, from: Date, to: Date, categoryId?: string): Promise<StockRow[]> {
    const from90 = new Date(to.getTime() - STORE_SALES_WINDOW_DAYS * DAY_MS);
    const f: ReportFilter = { from: from90 < from ? from90 : from, to, storeIds };
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)},
      sold AS (
        SELECT s.store_id, oi.product_variant_id,
          coalesce(sum(oi.quantity) FILTER (WHERE s.recognized_at >= ${from}), 0)::int AS qty,
          coalesce(sum(oi.quantity) FILTER (WHERE s.recognized_at >= ${from90}), 0)::int AS qty90,
          coalesce(sum(oi.total_price - oi.points_discount) FILTER (WHERE s.recognized_at >= ${from}), 0)::text AS revenue
        FROM recognized s JOIN order_items oi ON oi.order_id = s.id GROUP BY 1, 2
      ),
      xfer AS (
        SELECT t.from_store_id AS store_id, ti.product_variant_id, sum(ti.quantity_shipped)::int AS qty
        FROM inventory_transfers t JOIN inventory_transfer_items ti ON ti.transfer_id = t.id
        WHERE t.status IN ('SHIPPED', 'RECEIVED') AND t.shipped_at >= ${from} AND t.shipped_at < ${to}
        GROUP BY 1, 2
      ),
      keys AS (
        SELECT store_id, product_variant_id FROM inventory
        UNION SELECT store_id, product_variant_id FROM sold
        UNION SELECT store_id, product_variant_id FROM xfer
      ),
      last_po AS (
        SELECT DISTINCT ON (poi.product_variant_id) poi.product_variant_id, po.supplier_id
        FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.purchase_order_id
        ORDER BY poi.product_variant_id, po.created_at DESC
      )
      SELECT k.store_id, st.code AS store_code, st.name AS store_name, st.type AS store_type, k.product_variant_id, v.product_id, v.sku,
        p.name AS product_name, p.category_id, c.name AS category_name, v.cost_price::text AS cost_price,
        coalesce(i.quantity, 0) AS on_hand,
        CASE WHEN st.type = 'WAREHOUSE' THEN coalesce(xf.qty, 0) ELSE coalesce(sd.qty, 0) END AS sold_qty,
        CASE WHEN st.type = 'WAREHOUSE' THEN '0' ELSE coalesce(sd.revenue, '0') END AS sold_revenue,
        CASE WHEN st.type = 'WAREHOUSE' THEN 0 ELSE coalesce(sd.qty90, 0) END AS sold_qty_90,
        CASE WHEN st.type = 'WAREHOUSE' THEN coalesce(sd.qty, 0) ELSE 0 END AS online_qty,
        lp.supplier_id
      FROM keys k
      JOIN stores st ON st.id = k.store_id
      JOIN product_variants v ON v.id = k.product_variant_id
      JOIN products p ON p.id = v.product_id
      JOIN categories c ON c.id = p.category_id
      LEFT JOIN inventory i ON i.store_id = k.store_id AND i.product_variant_id = k.product_variant_id
      LEFT JOIN sold sd ON sd.store_id = k.store_id AND sd.product_variant_id = k.product_variant_id
      LEFT JOIN xfer xf ON xf.store_id = k.store_id AND xf.product_variant_id = k.product_variant_id
      LEFT JOIN last_po lp ON lp.product_variant_id = k.product_variant_id
      WHERE (coalesce(i.quantity, 0) > 0 OR coalesce(sd.qty, 0) > 0 OR coalesce(xf.qty, 0) > 0
          OR (st.type <> 'WAREHOUSE' AND coalesce(sd.qty90, 0) > 0))
        ${storeClause(storeIds, Prisma.sql`k.store_id`)} ${categoryClause(categoryId)}
      ORDER BY st.code, v.sku`;
    return rows.map((r) => ({
      storeId: r.store_id as string,
      storeCode: r.store_code as string,
      storeName: r.store_name as string,
      storeType: r.store_type as string,
      productId: r.product_id as string,
      productVariantId: r.product_variant_id as string,
      sku: r.sku as string,
      productName: r.product_name as string,
      categoryId: r.category_id as string,
      categoryName: r.category_name as string,
      costPrice: n(r.cost_price),
      onHand: n(r.on_hand),
      soldQty: n(r.sold_qty),
      soldRevenue: n(r.sold_revenue),
      soldQty90: n(r.sold_qty_90),
      onlineQty: n(r.online_qty),
      supplierId: (r.supplier_id as string | null) ?? null,
    }));
  }

  async displayedCounts(from: Date, to: Date): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte({ from, to })},
      moved AS (
        SELECT s.store_id, oi.product_variant_id FROM recognized s JOIN order_items oi ON oi.order_id = s.id
        UNION
        SELECT t.from_store_id, ti.product_variant_id
        FROM inventory_transfers t JOIN inventory_transfer_items ti ON ti.transfer_id = t.id
        WHERE t.status IN ('SHIPPED', 'RECEIVED') AND t.shipped_at >= ${from} AND t.shipped_at < ${to}
          AND ti.quantity_shipped > 0
      )
      SELECT store_id, count(*)::int AS qty FROM moved GROUP BY 1`;
    return new Map(rows.map((r) => [r.store_id as string, n(r.qty)]));
  }

  async chainSalesByVariant(from: Date, to: Date): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte({ from, to })}
      SELECT oi.product_variant_id, sum(oi.quantity)::int AS qty
      FROM recognized s JOIN order_items oi ON oi.order_id = s.id GROUP BY 1`;
    return new Map(rows.map((r) => [r.product_variant_id as string, n(r.qty)]));
  }

  async transferLeadTimeDays(): Promise<number | null> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT avg(extract(epoch FROM (t.received_at - t.shipped_at)) / 86400)::text AS avg_days
      FROM inventory_transfers t JOIN stores st ON st.id = t.from_store_id AND st.type = 'WAREHOUSE'
      WHERE t.status = 'RECEIVED' AND t.shipped_at IS NOT NULL AND t.received_at >= t.shipped_at`;
    const v = rows[0]?.avg_days;
    return v === null || v === undefined ? null : n(v);
  }

  async incomingQuantities(storeIds: string[] | undefined): Promise<IncomingRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT x.store_id, x.product_variant_id, sum(x.qty)::int AS qty
      FROM (
        SELECT po.store_id, poi.product_variant_id, greatest(poi.quantity_ordered - poi.quantity_received, 0) AS qty
        FROM purchase_orders po JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
        WHERE po.status IN ('SENT', 'CONFIRMED', 'PARTIALLY_RECEIVED')
        UNION ALL
        SELECT t.to_store_id, ti.product_variant_id, coalesce(ti.quantity_shipped, 0) AS qty
        FROM inventory_transfers t JOIN inventory_transfer_items ti ON ti.transfer_id = t.id
        WHERE t.status = 'SHIPPED'
      ) x
      WHERE true ${storeClause(storeIds, Prisma.sql`x.store_id`)}
      GROUP BY 1, 2`;
    return rows.map((r) => ({
      storeId: r.store_id as string,
      productVariantId: r.product_variant_id as string,
      quantity: n(r.qty),
    }));
  }

  async requestedQuantities(storeIds: string[] | undefined): Promise<IncomingRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT x.store_id, x.product_variant_id, sum(x.qty)::int AS qty
      FROM (
        SELECT po.store_id, poi.product_variant_id, poi.quantity_ordered AS qty
        FROM purchase_orders po JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
        WHERE po.status = 'DRAFT'
        UNION ALL
        SELECT t.to_store_id, ti.product_variant_id, coalesce(ti.quantity_approved, ti.quantity_requested) AS qty
        FROM inventory_transfers t JOIN inventory_transfer_items ti ON ti.transfer_id = t.id
        WHERE t.status IN ('REQUESTED', 'APPROVED')
      ) x
      WHERE true ${storeClause(storeIds, Prisma.sql`x.store_id`)}
      GROUP BY 1, 2`;
    return rows.map((r) => ({
      storeId: r.store_id as string,
      productVariantId: r.product_variant_id as string,
      quantity: n(r.qty),
    }));
  }

  async roleNameOf(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: { select: { name: true } } } });
    return user?.role?.name ?? null;
  }

  async dutyCounts(storeIds: string[] | undefined, userId: string, marks: DutyMarks): Promise<DutyCounts> {
    const at = (column: Prisma.Sql) => storeClause(storeIds, column);
    const [r] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT
        (SELECT count(*) FROM orders o WHERE o.status = 'PENDING' ${at(Prisma.sql`o.store_id`)})::int AS pending,
        (SELECT count(*) FROM orders o WHERE o.status = 'PENDING' AND o.created_at < ${marks.ordersLateBefore} ${at(Prisma.sql`o.store_id`)})::int AS pending_late,
        (SELECT count(*) FROM batches b WHERE b.is_active AND b.quantity > 0 AND b.expiry_date <= ${marks.today}::date ${at(Prisma.sql`b.store_id`)})::int AS expired,
        (SELECT count(*) FROM inventory_transfers t WHERE t.status = 'SHIPPED' ${at(Prisma.sql`t.to_store_id`)})::int AS to_receive,
        (SELECT count(*) FROM inventory_transfers t WHERE t.status = 'REQUESTED' ${at(Prisma.sql`t.from_store_id`)})::int AS to_approve,
        (SELECT count(*) FROM inventory_transfers t WHERE t.status = 'APPROVED' ${at(Prisma.sql`t.from_store_id`)})::int AS to_ship,
        (SELECT count(*) FROM pos_sessions s WHERE s.status = 'CLOSED' AND s.cashier_id <> ${userId}::uuid ${at(Prisma.sql`s.store_id`)})::int AS to_reconcile,
        (SELECT count(*) FROM pos_sessions s JOIN users u ON u.id = s.cashier_id JOIN roles ro ON ro.id = u.role_id
          WHERE s.status = 'CLOSED' AND s.cashier_id <> ${userId}::uuid
            AND (ro.name = 'store_manager' OR s.closed_at < ${marks.sessionsLateBefore}) ${at(Prisma.sql`s.store_id`)})::int AS escalated,
        (SELECT count(*) FROM purchase_orders po WHERE po.status = 'DRAFT' AND po.created_by IS DISTINCT FROM ${userId}::uuid ${at(Prisma.sql`po.store_id`)})::int AS po_draft`;
    return {
      pending: n(r.pending),
      pendingLate: n(r.pending_late),
      expiredBatches: n(r.expired),
      transfersToReceive: n(r.to_receive),
      transfersToApprove: n(r.to_approve),
      transfersToShip: n(r.to_ship),
      sessionsToReconcile: n(r.to_reconcile),
      sessionsEscalated: n(r.escalated),
      purchaseOrdersToApprove: n(r.po_draft),
    };
  }

  async latePurchaseOrders(storeIds: string[] | undefined, today: string): Promise<LatePurchaseOrderRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT po.id, po.po_number, s.name AS supplier_name, to_char(po.expected_date, 'YYYY-MM-DD') AS expected_day,
        coalesce((SELECT sum(greatest(i.quantity_ordered - i.quantity_received, 0)) FROM purchase_order_items i WHERE i.purchase_order_id = po.id), 0)::int AS waiting
      FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
      WHERE po.status IN ('CONFIRMED', 'PARTIALLY_RECEIVED') AND po.expected_date <= ${today}::date
        ${storeClause(storeIds, Prisma.sql`po.store_id`)}
      ORDER BY po.expected_date, po.po_number`;
    return rows.map((r) => ({
      id: r.id as string,
      poNumber: r.po_number as string,
      supplierName: r.supplier_name as string,
      expectedDay: r.expected_day as string,
      waiting: n(r.waiting),
    }));
  }

  async productsOnPromotion(now: Date): Promise<Set<string>> {
    const rows = await this.prisma.promotion.findMany({
      where: { isActive: true, startDate: { lte: now }, endDate: { gt: now } },
      select: { applicableProducts: true },
    });
    return new Set(rows.flatMap((r) => (Array.isArray(r.applicableProducts) ? r.applicableProducts.map(String) : [])));
  }

  async pendingByStore(lateBefore: Date): Promise<{ storeId: string; total: number; late: number }[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT o.store_id, count(*)::int AS total, count(*) FILTER (WHERE o.created_at < ${lateBefore})::int AS late
      FROM orders o WHERE o.status = 'PENDING' GROUP BY 1`;
    return rows.map((r) => ({ storeId: r.store_id as string, total: n(r.total), late: n(r.late) }));
  }

  async warehouseOnHand(): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT i.product_variant_id, sum(i.quantity)::int AS qty
      FROM inventory i JOIN stores st ON st.id = i.store_id AND st.type = 'WAREHOUSE'
      GROUP BY 1`;
    return new Map(rows.map((r) => [r.product_variant_id as string, n(r.qty)]));
  }

  async lastReceiptSuppliers(): Promise<Map<string, SupplierRef>> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT DISTINCT ON (poi.product_variant_id) poi.product_variant_id, po.supplier_id, s.name AS supplier_name
      FROM purchase_order_items poi
      JOIN purchase_orders po ON po.id = poi.purchase_order_id
      JOIN suppliers s ON s.id = po.supplier_id
      WHERE poi.quantity_received > 0
      ORDER BY poi.product_variant_id, po.received_date DESC NULLS LAST, po.created_at DESC`;
    return new Map(
      rows.map((r) => [
        r.product_variant_id as string,
        { supplierId: r.supplier_id as string, supplierName: r.supplier_name as string },
      ]),
    );
  }

  async supplierLeadTimes(): Promise<SupplierLeadTimeRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT po.supplier_id, s.name AS supplier_name,
        avg(po.received_date - (po.approved_at + interval '7 hour')::date)::text AS avg_days, count(*)::int AS samples
      FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
      WHERE po.approved_at IS NOT NULL AND po.received_date IS NOT NULL
        AND po.received_date >= (po.approved_at + interval '7 hour')::date
      GROUP BY 1, 2`;
    return rows.map((r) => ({
      supplierId: r.supplier_id as string,
      supplierName: r.supplier_name as string,
      avgDays: n(r.avg_days),
      samples: n(r.samples),
    }));
  }

  async deadStockRows(storeIds: string[] | undefined, since: Date, categoryId?: string): Promise<DeadStockRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH last_sale AS (
        SELECT o.store_id, oi.product_variant_id, max(o.created_at) AS last_sold_at
        FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status <> 'CANCELLED' ${storeClause(storeIds)}
        GROUP BY 1, 2
      )
      SELECT i.store_id, st.code AS store_code, st.name AS store_name, i.product_variant_id, v.product_id, v.sku,
        p.name AS product_name, i.quantity AS on_hand, v.cost_price::text AS cost_price, ls.last_sold_at
      FROM inventory i
      JOIN stores st ON st.id = i.store_id AND st.type <> 'WAREHOUSE'
      JOIN product_variants v ON v.id = i.product_variant_id
      JOIN products p ON p.id = v.product_id
      LEFT JOIN last_sale ls ON ls.store_id = i.store_id AND ls.product_variant_id = i.product_variant_id
      WHERE i.quantity > 0 AND (ls.last_sold_at IS NULL OR ls.last_sold_at < ${since})
        ${storeClause(storeIds, Prisma.sql`i.store_id`)} ${categoryClause(categoryId)}
      ORDER BY st.code, v.sku`;
    return rows.map((r) => ({
      storeId: r.store_id as string,
      storeCode: r.store_code as string,
      storeName: r.store_name as string,
      productId: r.product_id as string,
      productVariantId: r.product_variant_id as string,
      sku: r.sku as string,
      productName: r.product_name as string,
      onHand: n(r.on_hand),
      costPrice: n(r.cost_price),
      lastSoldAt: (r.last_sold_at as Date | null) ?? null,
    }));
  }

  async clearancePromotions(ids: string[]): Promise<ClearancePromotionRow[]> {
    if (!ids.length) return [];
    return this.prisma.promotion.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, type: true, startDate: true, endDate: true, isActive: true },
      orderBy: { startDate: 'desc' },
    });
  }

  async clearanceSales(
    promotionId: string,
    from: Date,
    to: Date,
    storeIds: string[] | undefined,
    employeeId?: string,
  ): Promise<ClearanceVariantRow[]> {
    const f: ReportFilter = { from, to, storeIds, employeeId };
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)},
      sold AS (
        SELECT oi.product_variant_id, sum(oi.quantity) AS units,
          sum(oi.total_price - oi.points_discount) AS revenue, sum(oi.unit_cost * oi.quantity) AS cost
        FROM recognized s JOIN order_items oi ON oi.order_id = s.id
        WHERE oi.promotion_id = ${promotionId}::uuid GROUP BY 1
      ),
      back AS (
        SELECT ri.product_variant_id, sum(ri.quantity) AS units,
          sum(ri.refund_amount) AS revenue, sum(ri.quantity * oi.unit_cost) AS cost
        FROM return_orders r
        JOIN orders o ON o.id = r.order_id
        JOIN return_order_items ri ON ri.return_order_id = r.id
        JOIN order_items oi ON oi.id = ri.order_item_id
        WHERE r.status = 'COMPLETED' AND oi.promotion_id = ${promotionId}::uuid
          ${storeClause(storeIds)} ${staffClause(employeeId)}
          AND (SELECT min(h.created_at) FROM return_status_history h WHERE h.return_order_id = r.id AND h.status = 'COMPLETED') >= ${from}
          AND (SELECT min(h.created_at) FROM return_status_history h WHERE h.return_order_id = r.id AND h.status = 'COMPLETED') < ${to}
        GROUP BY 1
      ),
      remain AS (
        SELECT i.product_variant_id, sum(i.quantity) AS units, sum(i.quantity * v.cost_price) AS cost
        FROM inventory i
        JOIN stores st ON st.id = i.store_id AND st.type <> 'WAREHOUSE'
        JOIN product_variants v ON v.id = i.product_variant_id
        WHERE i.quantity > 0 AND i.product_variant_id IN (SELECT product_variant_id FROM sold)
          ${storeClause(storeIds, Prisma.sql`i.store_id`)}
        GROUP BY 1
      )
      SELECT sold.product_variant_id, v.sku, p.name AS product_name,
        sold.units - coalesce(back.units, 0) AS units,
        sold.revenue - coalesce(back.revenue, 0) AS revenue,
        sold.cost - coalesce(back.cost, 0) AS cost,
        coalesce(remain.units, 0) AS remaining_units, coalesce(remain.cost, 0) AS remaining_cost
      FROM sold
      JOIN product_variants v ON v.id = sold.product_variant_id
      JOIN products p ON p.id = v.product_id
      LEFT JOIN back ON back.product_variant_id = sold.product_variant_id
      LEFT JOIN remain ON remain.product_variant_id = sold.product_variant_id
      ORDER BY sold.cost DESC, v.sku`;
    return rows.map((r) => ({
      productVariantId: r.product_variant_id as string,
      sku: r.sku as string,
      productName: r.product_name as string,
      units: n(r.units),
      netRevenue: n(r.revenue),
      cost: n(r.cost),
      remainingUnits: n(r.remaining_units),
      remainingCost: n(r.remaining_cost),
    }));
  }

  async expiringBatches(storeIds: string[] | undefined, beforeDay: string, categoryId?: string): Promise<ExpiringBatchRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT b.id AS batch_id, b.batch_number, b.store_id, st.code AS store_code, st.name AS store_name,
        b.product_variant_id, v.product_id, v.sku, p.name AS product_name, b.quantity,
        to_char(b.expiry_date, 'YYYY-MM-DD') AS expiry_day, v.cost_price::text AS cost_price
      FROM batches b
      JOIN stores st ON st.id = b.store_id
      JOIN product_variants v ON v.id = b.product_variant_id
      JOIN products p ON p.id = v.product_id
      WHERE b.is_active AND b.quantity > 0 AND b.expiry_date < ${beforeDay}::date
        ${storeClause(storeIds, Prisma.sql`b.store_id`)} ${categoryClause(categoryId)}
      ORDER BY b.expiry_date, st.code, v.sku`;
    return rows.map((r) => ({
      batchId: r.batch_id as string,
      batchNumber: r.batch_number as string,
      storeId: r.store_id as string,
      storeCode: r.store_code as string,
      storeName: r.store_name as string,
      productId: r.product_id as string,
      productVariantId: r.product_variant_id as string,
      sku: r.sku as string,
      productName: r.product_name as string,
      quantity: n(r.quantity),
      expiryDay: r.expiry_day as string,
      costPrice: n(r.cost_price),
    }));
  }

  async supplierReceipts(): Promise<SupplierReceiptRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT g.supplier_id, s.name AS supplier_name, to_char(g.received_date, 'YYYY-MM-DD') AS received_day,
        coalesce(g.invoice_amount, g.total_cost)::text AS amount
      FROM goods_receipts g JOIN suppliers s ON s.id = g.supplier_id
      ORDER BY g.received_date, g.created_at`;
    return rows.map((r) => ({
      supplierId: r.supplier_id as string,
      supplierName: r.supplier_name as string,
      receivedDay: r.received_day as string,
      amount: n(r.amount),
    }));
  }

  async supplierPaidTotals(): Promise<{ supplierId: string; amount: number }[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT supplier_id, sum(amount)::text AS amount FROM supplier_payments WHERE status = 'COMPLETED' GROUP BY 1`;
    return rows.map((r) => ({ supplierId: r.supplier_id as string, amount: n(r.amount) }));
  }

  async payrollSummary(storeIds: string[] | undefined): Promise<PayrollRow> {
    const empStore = storeClause(storeIds, Prisma.sql`e.store_id`);
    const [payroll, commission] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT count(*)::int AS employees, coalesce(sum(e.salary), 0)::text AS salary
        FROM employees e WHERE e.status = 'ACTIVE' ${empStore}`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT coalesce(sum(c.amount), 0)::text AS amount
        FROM commissions c JOIN employees e ON e.id = c.employee_id WHERE c.status = 'PENDING' ${empStore}`,
    ]);
    return {
      activeEmployees: n(payroll[0]?.employees),
      monthlySalary: n(payroll[0]?.salary),
      pendingCommission: n(commission[0]?.amount),
    };
  }

  async coPurchase(f: ReportFilter, minOrders: number, limit: number): Promise<CoPurchaseData> {
    const [total, products, pairs] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${salesCte(f)} SELECT count(*)::int AS total FROM recognized`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${salesCte(f)}, basket AS (
          SELECT DISTINCT s.id AS order_id, v.product_id
          FROM recognized s JOIN order_items oi ON oi.order_id = s.id
          JOIN product_variants v ON v.id = oi.product_variant_id
        )
        SELECT product_id, count(*)::int AS orders FROM basket GROUP BY 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        WITH ${salesCte(f)}, basket AS (
          SELECT s.id AS order_id, v.product_id, max(p.name) AS name
          FROM recognized s JOIN order_items oi ON oi.order_id = s.id
          JOIN product_variants v ON v.id = oi.product_variant_id
          JOIN products p ON p.id = v.product_id
          GROUP BY 1, 2
        )
        SELECT a.product_id AS a_id, a.name AS a_name, b.product_id AS b_id, b.name AS b_name, count(*)::int AS orders
        FROM basket a JOIN basket b ON a.order_id = b.order_id AND a.product_id < b.product_id
        GROUP BY 1, 2, 3, 4 HAVING count(*) >= ${minOrders}
        ORDER BY count(*) DESC, 2, 4 LIMIT ${limit}`,
    ]);
    return {
      totalOrders: n(total[0]?.total),
      productOrders: products.map((r) => ({ productId: r.product_id as string, orders: n(r.orders) })),
      pairs: pairs.map((r) => ({
        aId: r.a_id as string,
        aName: r.a_name as string,
        bId: r.b_id as string,
        bName: r.b_name as string,
        orders: n(r.orders),
      })),
    };
  }

  async customerGroups(f: ReportFilter): Promise<CustomerGroupRow[]> {
    const rows = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${salesCte(f)},
      per AS (
        SELECT s.customer_id, count(*)::int AS frequency FROM recognized s WHERE s.customer_id IS NOT NULL GROUP BY 1
      )
      SELECT per.customer_id, per.frequency, c.loyalty_tier_id, t.name AS tier_name, (c.user_id IS NOT NULL) AS is_member
      FROM per JOIN customers c ON c.id = per.customer_id
      LEFT JOIN loyalty_tiers t ON t.id = c.loyalty_tier_id`;
    return rows.map((r) => ({
      customerId: r.customer_id as string,
      frequency: n(r.frequency),
      tierId: (r.loyalty_tier_id as string | null) ?? null,
      tierName: (r.tier_name as string | null) ?? null,
      isMember: Boolean(r.is_member),
    }));
  }

  async hrSummary(storeIds: string[] | undefined, fromDay: string, toDay: string): Promise<HrSummaryRow> {
    const empStore = storeClause(storeIds, Prisma.sql`e.store_id`);
    const [byStatus, byDepartment, byStore, attendance] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT e.status, count(*)::int AS count FROM employees e WHERE true ${empStore} GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT coalesce(d.name, 'Chưa phân phòng ban') AS name, count(*)::int AS count
        FROM employees e LEFT JOIN departments d ON d.id = e.department_id
        WHERE e.status <> 'RESIGNED' ${empStore} GROUP BY 1 ORDER BY 2 DESC, 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT coalesce(s.name, 'Chưa gán cửa hàng') AS name, count(*)::int AS count
        FROM employees e LEFT JOIN stores s ON s.id = e.store_id
        WHERE e.status <> 'RESIGNED' ${empStore} GROUP BY 1 ORDER BY 2 DESC, 1`,
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT a.status, count(*)::int AS count
        FROM attendance a JOIN employees e ON e.id = a.employee_id
        WHERE a.date >= ${fromDay}::date AND a.date < ${toDay}::date ${empStore} GROUP BY 1`,
    ]);
    return {
      byStatus: byStatus.map((r) => ({ status: r.status as string, count: n(r.count) })),
      byDepartment: byDepartment.map((r) => ({ name: r.name as string, count: n(r.count) })),
      byStore: byStore.map((r) => ({ name: r.name as string, count: n(r.count) })),
      attendance: attendance.map((r) => ({ status: (r.status as string | null) ?? null, count: n(r.count) })),
    };
  }
}
