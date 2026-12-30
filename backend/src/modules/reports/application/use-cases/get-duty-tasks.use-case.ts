import { Inject, Injectable } from '@nestjs/common';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../services/report-scope.service';
import { CoverageItem, StockAnalysisService } from '../services/stock-analysis.service';
import { addDays, toVnDay, vnDayStart } from '../utils/report-calculations';
import { formatMoney } from '../utils/report-explanations';
import {
  Duty,
  dutyOf,
  isShort,
  ORDER_ESCALATE_HOURS,
  ORDER_LATE_HOURS,
  RESTOCK_MIN_CHAIN_UNITS,
  SESSION_ESCALATE_HOURS,
  SHORTAGE_MIN_UNITS,
  storeShortageState,
  SURPLUS_MIN_UNITS,
  surplusByPlace,
} from '../utils/role-duties';
import {
  batchUrgencyOf,
  daysBetween,
  NEAR_EXPIRY_DAYS,
  SOON_EXPIRY_DAYS,
  STOCK_WINDOW_DAYS,
  storeAdviceOf,
  STORE_SALES_WINDOW_DAYS,
  URGENT_EXPIRY_DAYS,
} from '../utils/stock-calculations';
import { GetCashOutflowUseCase } from './get-cash-outflow.use-case';

export interface DutyTaskItem {
  key: string;
  title: string;
  sub?: string;
  lines: string[];
  productId?: string;
  productVariantId?: string;
  sku?: string;
  storeId?: string;
  link?: string;
  // Kho tổng đã hết thì chưa lập được phiếu xin
  noTransfer?: boolean;
}

export interface DutyTask {
  code: string;
  level: 'GAP' | 'CHU_Y';
  count: number;
  label: string;
  detail: string;
  inProgress?: number;
  // Có link: mở trang đã lọc; có items: danh sách mở ngay tại chỗ
  link?: string;
  items?: DutyTaskItem[];
}

export interface StoreWatchRow {
  storeId: string;
  storeName: string;
  isWarehouse: boolean;
  shortage: number;
  urgentBatches: number;
  pendingOrders: number | null;
  // Số mã đang bày (có bán, kho tổng có xuất, trong 90 ngày)
  displayed: number;
  expiringSoon: number;
  lateOrders: number;
}

const HOUR_MS = 60 * 60 * 1000;
const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

type Supplied = CoverageItem & { incomingQty: number; requestedQty: number; warehouseOnHand: number };

type SupplyOf = (row: { storeId: string; productVariantId: string }) => { incomingQty: number; requestedQty: number; warehouseOnHand: number };

// "Việc của tôi": mỗi vai trò chỉ nhận việc mình làm được bước kế tiếp, làm xong thì việc biến mất
@Injectable()
export class GetDutyTasksUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
    private readonly analysis: StockAnalysisService,
    private readonly cashOutflow: GetCashOutflowUseCase,
  ) {}

  async execute(userId: string, now = new Date()): Promise<{ duty: Duty | null; tasks: DutyTask[]; stores: StoreWatchRow[] }> {
    const duty = dutyOf(await this.repository.roleNameOf(userId));
    if (!duty) return { duty, tasks: [], stores: [] };
    const jobs = { ADMIN: this.admin, MANAGER: this.manager, WAREHOUSE: this.warehouse, ACCOUNTANT: this.accountant };
    const { tasks, stores = [] } = await jobs[duty].call(this, userId, now);
    return { duty, tasks, stores };
  }

  private async supplied(userId: string, now: Date, wholeChain = false): Promise<{ rows: Supplied[]; supplyOf: SupplyOf }> {
    const { items, storeIds } = await this.analysis.coverage(userId, { wholeChain }, now);
    const supplyOf = await this.analysis.supply(storeIds);
    return { rows: items.map((i) => ({ ...i, ...supplyOf(i) })), supplyOf };
  }

  // Mã cửa hàng đang thiếu mà kho tổng không đủ và không có hàng đang về. Kho hết hẳn thì mã không còn dòng tồn ở kho,
  // nên hàng về và đơn nháp phải tra theo kho chứ không đọc từ các dòng tồn
  private withoutSource(rows: Supplied[], supplyOf: SupplyOf, warehouseIds: Set<string>, discontinued: (variantId: string) => boolean) {
    const short = new Map<string, Supplied[]>();
    rows
      .filter((r) => r.storeType !== 'WAREHOUSE' && isShort(r.status) && !discontinued(r.productVariantId))
      .forEach((r) => short.set(r.productVariantId, [...(short.get(r.productVariantId) ?? []), r]));
    const atWarehouse = (id: string) => [...warehouseIds].map((storeId) => supplyOf({ storeId, productVariantId: id }));
    const empty = [...short.entries()].filter(([id, list]) => {
      const need = list.reduce((s, r) => s + Math.max(1, r.shortageQty), 0);
      return list[0].warehouseOnHand < need && !list.some((r) => r.incomingQty > 0) && !atWarehouse(id).some((s) => s.incomingQty > 0);
    });
    const drafted = empty.filter(([id]) => atWarehouse(id).some((s) => s.requestedQty > 0)).map(([, list]) => list);
    const noSource = empty.map(([, list]) => list).filter((list) => !drafted.includes(list));
    return { noSource, drafted };
  }

  private storeLinesOf(list: Supplied[]) {
    return list.map((r) => `${r.storeName}: ${r.onHand <= 0 ? 'đã hết' : `còn ${r.onHand}`}, bán ${r.soldQty} trong 28 ngày`);
  }

  // Mã chuỗi đã ngừng nhập (bán quá ít trong 90 ngày)
  private async discontinuedOf(now: Date): Promise<(variantId: string) => boolean> {
    const today = toVnDay(now);
    const sold = await this.repository.chainSalesByVariant(vnDayStart(addDays(today, -STORE_SALES_WINDOW_DAYS)), vnDayStart(today));
    return (variantId) => (sold.get(variantId) ?? 0) < RESTOCK_MIN_CHAIN_UNITS;
  }

  private countsOf(userId: string, storeIds: string[] | undefined, now: Date) {
    return this.repository.dutyCounts(storeIds, userId, {
      today: toVnDay(now),
      ordersLateBefore: new Date(now.getTime() - ORDER_LATE_HOURS * HOUR_MS),
      sessionsLateBefore: new Date(now.getTime() - SESSION_ESCALATE_HOURS * HOUR_MS),
    });
  }

  private expiredTask(count: number): DutyTask {
    return {
      code: 'EXPIRED_BATCHES',
      level: 'GAP',
      count,
      label: 'Lô đã hết hạn, phải ngừng bán',
      detail: 'Khóa lô để không ai bán nhầm. Khóa xong thì lô rời danh sách.',
      link: '/admin/batches?expired=true&isActive=true',
    };
  }

  private pendingOrdersTask(c: { pending: number; pendingLate: number }, label: string): DutyTask {
    return {
      code: 'PENDING_ORDERS',
      level: c.pendingLate > 0 ? 'GAP' : 'CHU_Y',
      count: c.pending,
      label,
      detail: c.pendingLate > 0 ? `${c.pendingLate} đơn đã chờ quá ${ORDER_LATE_HOURS} giờ.` : `Chưa đơn nào chờ quá ${ORDER_LATE_HOURS} giờ.`,
      link: '/admin/orders?status=PENDING',
    };
  }

  private async manager(userId: string, now: Date) {
    const storeIds = await this.scope.stores(userId);
    const [c, { rows }, discontinued] = await Promise.all([this.countsOf(userId, storeIds, now), this.supplied(userId, now), this.discontinuedOf(now)]);
    const states = rows
      .filter((r) => r.warehouseOnHand > 0 || !discontinued(r.productVariantId))
      .map((r) => ({ r, state: storeShortageState(r) }));
    const todo = states.filter((s) => s.state === 'TODO').map((s) => s.r);
    const tasks: DutyTask[] = [
      this.pendingOrdersTask(c, 'Đơn chờ xác nhận'),
      {
        code: 'STORE_SHORTAGE',
        level: 'CHU_Y',
        count: todo.length,
        inProgress: states.filter((s) => s.state === 'IN_PROGRESS').length,
        label: 'Mã sắp hết, cần xin hàng',
        detail: 'Hàng đang có và đang về không đủ tới sau chuyến hàng kế tiếp.',
        items: todo
          .sort((a, b) => Number(b.warehouseOnHand > 0) - Number(a.warehouseOnHand > 0) || b.soldQty - a.soldQty)
          .map((r) => ({
            ...this.itemOf(r),
            noTransfer: r.warehouseOnHand <= 0,
            lines: [
              r.onHand <= 0 ? 'Cửa hàng đã hết' : `Cửa hàng còn ${r.onHand}${r.daysOfCover === null ? '' : `, đủ ${r.daysOfCover} ngày`}`,
              `Bán ${r.soldQty} trong 28 ngày`,
              r.warehouseOnHand > 0 ? `Kho tổng còn ${r.warehouseOnHand}` : 'Kho tổng đã hết, chưa xin được',
              storeAdviceOf({ ...r, coming: r.incomingQty + r.requestedQty, windowDays: STOCK_WINDOW_DAYS, today: toVnDay(now) }) as string,
            ],
          })),
      },
      this.expiredTask(c.expiredBatches),
      {
        code: 'TRANSFERS_TO_RECEIVE',
        level: 'CHU_Y',
        count: c.transfersToReceive,
        label: 'Phiếu chuyển chờ nhận',
        detail: 'Kho tổng đã xuất. Đếm hàng rồi bấm nhận để cộng vào tồn.',
        link: '/admin/inventory/transfers?status=SHIPPED',
      },
      {
        code: 'SESSIONS_TO_RECONCILE',
        level: 'CHU_Y',
        count: c.sessionsToReconcile,
        label: 'Ca bán hàng chờ bạn chốt',
        detail: 'Thu ngân đã đóng ca. Ca do chính bạn đứng quầy sẽ do kế toán chốt.',
        link: '/admin/pos/sessions?status=CLOSED',
      },
    ];
    return { tasks };
  }

  private async warehouse(userId: string, now: Date) {
    const storeIds = await this.scope.stores(userId);
    const [c, { rows, supplyOf }, stores, discontinued, chain, late] = await Promise.all([
      this.countsOf(userId, storeIds, now),
      this.supplied(userId, now, true),
      this.repository.listStores(undefined),
      this.discontinuedOf(now),
      this.repository.chainSalesByVariant(vnDayStart(addDays(toVnDay(now), -STOCK_WINDOW_DAYS)), vnDayStart(toVnDay(now))),
      this.repository.latePurchaseOrders(storeIds, toVnDay(now)),
    ]);
    // Cửa hàng bán chạy mà kho tổng đã cạn thì kho không còn xuất, nên phải nhìn cả sức bán của chuỗi
    const warehouseIds = new Set(stores.filter((s) => s.type === 'WAREHOUSE' && (!storeIds || storeIds.includes(s.id))).map((s) => s.id));
    const need = rows
      .filter((r) => warehouseIds.has(r.storeId))
      .map((r) => ({ r, chainSold: chain.get(r.productVariantId) ?? 0 }))
      .filter(({ r, chainSold }) => (isShort(r.status) && r.soldQty >= SHORTAGE_MIN_UNITS) || (r.onHand <= 0 && chainSold >= SHORTAGE_MIN_UNITS));
    const waiting = need.filter(({ r }) => r.requestedQty > 0 || (r.incomingQty > 0 && r.incomingQty >= r.shortageQty));
    const todo = need.filter((x) => !waiting.includes(x));
    // Bán ít nhưng cửa hàng đang thiếu và kho không có để giao: vẫn là việc của kho, khớp với số Admin thấy
    const seen = new Set(need.map(({ r }) => r.productVariantId));
    const notSeen = (list: Supplied[]) => !seen.has(list[0].productVariantId);
    const source = this.withoutSource(rows, supplyOf, warehouseIds, discontinued);
    const extra = source.noSource.filter(notSeen);
    const tasks: DutyTask[] = [
      this.pendingOrdersTask(c, 'Đơn online chờ xác nhận'),
      {
        code: 'TRANSFERS_TO_APPROVE',
        level: 'GAP',
        count: c.transfersToApprove,
        label: 'Phiếu xin hàng chờ duyệt',
        detail: 'Cửa hàng đang chờ kho trả lời.',
        link: '/admin/inventory/transfers?status=REQUESTED',
      },
      {
        code: 'TRANSFERS_TO_SHIP',
        level: 'CHU_Y',
        count: c.transfersToShip,
        label: 'Phiếu đã duyệt chờ xuất',
        detail: 'Bấm xuất kho khi hàng rời kho tổng.',
        link: '/admin/inventory/transfers?status=APPROVED',
      },
      {
        code: 'WAREHOUSE_REORDER',
        level: 'CHU_Y',
        count: todo.length + extra.length,
        inProgress: waiting.length + source.drafted.filter(notSeen).length,
        label: 'Mã kho tổng cần đặt thêm',
        detail: 'Chưa có đơn mua nào đang mở cho các mã này.',
        items: [
          ...todo
            .sort((a, b) => b.chainSold - a.chainSold)
            .map(({ r, chainSold }) => ({
              ...this.itemOf(r),
              lines: [
                r.onHand <= 0 ? 'Kho tổng đã hết' : `Kho tổng còn ${r.onHand}`,
                `Cả chuỗi bán ${chainSold} trong 28 ngày`,
                `Nhà cung cấp giao sau khoảng ${r.leadTimeDays} ngày`,
              ],
            })),
          ...extra.map((list) => ({
            ...this.itemOf(list[0]),
            storeId: undefined,
            lines: [list[0].warehouseOnHand <= 0 ? 'Kho tổng đã hết' : `Kho tổng còn ${list[0].warehouseOnHand}`, ...this.storeLinesOf(list)],
          })),
        ],
      },
      {
        code: 'PURCHASE_ORDERS_DUE',
        level: 'CHU_Y',
        count: late.length,
        label: 'Đơn mua tới hẹn chưa nhận đủ',
        detail: 'Đã tới ngày hẹn giao: nhận hàng hoặc gọi nhà cung cấp.',
        items: late.map((p) => ({
          key: p.id,
          title: p.poNumber,
          sub: p.supplierName,
          lines: [`Hẹn giao ${dayMonth(p.expectedDay)}`, `Còn chờ ${p.waiting} sản phẩm`],
          link: `/admin/purchase-orders?search=${encodeURIComponent(p.poNumber)}`,
        })),
      },
      this.expiredTask(c.expiredBatches),
    ];
    return { tasks };
  }

  private async accountant(userId: string, now: Date) {
    const [c, outflow] = await Promise.all([
      this.countsOf(userId, undefined, now),
      this.cashOutflow.execute(userId, { horizonDays: 1 }, now),
    ]);
    const debt = outflow.supplierDebt;
    const tasks: DutyTask[] = [
      {
        code: 'SUPPLIER_DEBT_OVERDUE',
        level: 'GAP',
        count: debt?.overdueSuppliers ?? 0,
        label: 'Nhà cung cấp có nợ quá hạn',
        detail: debt?.overdue ? `Tổng ${formatMoney(debt.overdue)}. Hạn trả tính 30 ngày từ ngày nhận hàng.` : 'Không có khoản nào quá hạn.',
        link: '/admin/reports/cash-outflow',
      },
      {
        code: 'PURCHASE_ORDERS_TO_APPROVE',
        level: 'CHU_Y',
        count: c.purchaseOrdersToApprove,
        label: 'Đơn mua nháp chờ duyệt',
        detail: 'Duyệt xong thì đơn được gửi cho nhà cung cấp.',
        link: '/admin/purchase-orders?status=DRAFT',
      },
      {
        code: 'SESSIONS_ESCALATED',
        level: 'CHU_Y',
        count: c.sessionsEscalated,
        label: 'Ca bán hàng chờ kế toán chốt',
        detail: `Ca do quản lý đứng quầy, hoặc đã đóng quá ${SESSION_ESCALATE_HOURS} giờ mà chưa ai chốt.`,
        link: '/admin/pos/sessions?status=CLOSED',
      },
    ];
    return { tasks };
  }

  private async admin(userId: string, now: Date) {
    const today = toVnDay(now);
    const [{ rows, supplyOf }, batches, stores, onPromotion, pending, displayed, discontinued] = await Promise.all([
      this.supplied(userId, now),
      this.repository.expiringBatches(undefined, addDays(today, SOON_EXPIRY_DAYS + 1)),
      this.repository.listStores(undefined),
      this.repository.productsOnPromotion(now),
      this.repository.pendingByStore(new Date(now.getTime() - ORDER_ESCALATE_HOURS * HOUR_MS)),
      this.repository.displayedCounts(vnDayStart(addDays(today, -STORE_SALES_WINDOW_DAYS)), vnDayStart(today)),
      this.discontinuedOf(now),
    ]);
    const nameOf = new Map(stores.map((s) => [s.id, s.name]));
    const warehouseIds = new Set(stores.filter((s) => s.type === 'WAREHOUSE').map((s) => s.id));
    const rateOf = new Map(rows.map((r) => [`${r.storeId}|${r.productVariantId}`, r.dailyRate]));

    const onlineOf = new Map(rows.map((r) => [`${r.storeId}|${r.productVariantId}`, r.onlineDailyRate ?? 0]));

    const byVariant = new Map<string, typeof batches>();
    batches.forEach((b) => byVariant.set(b.productVariantId, [...(byVariant.get(b.productVariantId) ?? []), b]));
    const surplus = [...byVariant.values()]
      .map((lots) => {
        const rates = new Map(stores.map((s) => [s.id, rateOf.get(`${s.id}|${lots[0].productVariantId}`) ?? 0]));
        const left = surplusByPlace(
          lots.map((l) => ({ storeId: l.storeId, quantity: l.quantity, daysToExpiry: daysBetween(today, l.expiryDay) })),
          rates,
          warehouseIds,
          new Map(stores.map((s) => [s.id, onlineOf.get(`${s.id}|${lots[0].productVariantId}`) ?? 0])),
        );
        return { lots, total: [...left.values()].reduce((s, v) => s + v, 0) };
      })
      .filter((x) => x.total >= SURPLUS_MIN_UNITS)
      .sort((a, b) => a.lots[0].expiryDay.localeCompare(b.lots[0].expiryDay));
    const clearing = surplus.filter((x) => onPromotion.has(x.lots[0].productId));
    const toDecide = surplus.filter((x) => !clearing.includes(x));

    const { noSource, drafted } = this.withoutSource(rows, supplyOf, warehouseIds, discontinued);
    const lateStores = pending.filter((p) => p.late > 0);

    const tasks: DutyTask[] = [
      {
        code: 'CLEARANCE_DECISION',
        level: 'GAP',
        count: toDecide.length,
        inProgress: clearing.length,
        label: 'Mặt hàng không kịp bán trước hạn',
        detail: `Lô còn tới ${SOON_EXPIRY_DAYS} ngày hạn, dự kiến dư từ ${SURPLUS_MIN_UNITS} sản phẩm. Cân nhắc mở ưu đãi hoặc thanh lý; lô còn dưới ${NEAR_EXPIRY_DAYS} ngày chỉ bán tại quầy. Khuyến mãi áp dụng cho cả lô mới và đơn online.`,
        items: toDecide.map(({ lots, total }) => ({
          key: lots[0].productVariantId,
          title: lots[0].productName,
          sub: lots[0].sku,
          productId: lots[0].productId,
          productVariantId: lots[0].productVariantId,
          sku: lots[0].sku,
          lines: [
            `Dự kiến còn dư ${total} khi hết hạn`,
            ...lots.map((l) => `${l.storeName}: ${l.quantity}, hạn ${dayMonth(l.expiryDay)} (còn ${daysBetween(today, l.expiryDay)} ngày)`),
          ],
        })),
      },
      {
        code: 'NO_SOURCE',
        level: 'GAP',
        count: noSource.length,
        inProgress: drafted.length,
        label: 'Mặt hàng thiếu mà cả chuỗi không còn nguồn',
        detail: 'Kho tổng không đủ, không có hàng đang về và kho chưa lập đơn mua.',
        items: noSource.map((list) => ({
          ...this.itemOf(list[0]),
          storeId: undefined,
          lines: [`Kho tổng còn ${list[0].warehouseOnHand}`, ...this.storeLinesOf(list)],
        })),
      },
      {
        code: 'STORES_LATE_ORDERS',
        level: 'GAP',
        count: lateStores.length,
        label: `Nơi để đơn chờ quá ${ORDER_ESCALATE_HOURS} giờ`,
        detail: 'Nơi phụ trách chưa xác nhận. Nhắc họ hoặc xử lý thay.',
        items: lateStores.map((p) => ({
          key: p.storeId,
          title: nameOf.get(p.storeId) ?? 'Cửa hàng',
          lines: [`${p.late} đơn chờ quá ${ORDER_ESCALATE_HOURS} giờ, trong ${p.total} đơn đang chờ`],
          link: `/admin/orders?status=PENDING&storeId=${p.storeId}`,
        })),
      },
    ];

    const pendingOf = new Map(pending.map((p) => [p.storeId, p.total]));
    const watch = stores
      .filter((s) => s.isActive)
      .map((s) => {
        const isWarehouse = warehouseIds.has(s.id);
        return {
          storeId: s.id,
          storeName: s.name,
          isWarehouse,
          shortage: rows.filter((r) => r.storeId === s.id && isShort(r.status)).length,
          urgentBatches: batches.filter((b) => {
            const days = daysBetween(today, b.expiryDay);
            return b.storeId === s.id && days < NEAR_EXPIRY_DAYS && batchUrgencyOf(days, b.quantity, rateOf.get(`${b.storeId}|${b.productVariantId}`) ?? 0) !== 'CHU_Y';
          }).length,
          pendingOrders: pendingOf.get(s.id) ?? (isWarehouse ? null : 0),
          displayed: displayed.get(s.id) ?? 0,
          expiringSoon: batches.filter((b) => {
            const days = daysBetween(today, b.expiryDay);
            return b.storeId === s.id && days > 0 && days <= URGENT_EXPIRY_DAYS;
          }).length,
          lateOrders: pending.find((p) => p.storeId === s.id)?.late ?? 0,
        };
      })
      .sort((a, b) => Number(a.isWarehouse) - Number(b.isWarehouse));
    return { tasks, stores: watch };
  }

  private itemOf(r: Supplied) {
    return {
      key: `${r.storeId}-${r.productVariantId}`,
      title: r.productName,
      sub: r.sku,
      productId: r.productId,
      productVariantId: r.productVariantId,
      sku: r.sku,
      storeId: r.storeId,
    };
  }
}
