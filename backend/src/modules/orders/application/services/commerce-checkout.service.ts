import { OutboxRelayScheduler } from '@modules/async-infrastructure/outbox/outbox-relay.scheduler';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "@infrastructure/database/prisma.service";
import { Prisma } from "@prisma/client";
import {
  guestSessionHash,
  checkoutRequestHash,
} from "../../domain/guest-checkout";
import {
  CustomerCommands,
  json,
} from "@modules/customer-commerce/infrastructure/commands";
import { CommercePricingService } from "@modules/customer-experience/application/commerce-pricing.service";
import { notifyCustomer } from "@core/services/customer-events";
import { evaluateTier } from "@modules/customer-commerce/application/loyalty.service";
import { CreateOrderInput } from "../use-cases/create-order.use-case";
import { PreviewOrderInput } from "../use-cases/preview-order.use-case";
import { StoreResolverService } from "./store-resolver.service";
import { OrderEntity } from "../../domain/entities/order.entity";
import { OrderStatus } from "@core/domain/orders/order-status.enum";
import { reservePromotionBenefits } from "@core/services/promotion-lifecycle";
import { formatOrderNumber } from "../utils/order-number.util";
import { validatePaymentAmount } from "@modules/payments/domain/payment-policy";
import { assertGatewayReady } from "@modules/payments/domain/gateway-readiness";
import { emitOrderPurchased, enqueueRecommendationPurchase } from "@core/services/recommendation-domain-events";
import { createVariantNameSnapshot } from "../utils/variant-name-snapshot.util";
import { STORE_SHIPPING_POLICY, applyCarrierShippingBenefit } from "@modules/customer-experience/domain/pricing-engine";
import {
  ShippingQuoteService,
  ValidatedShippingQuote,
} from "@modules/oms/application/services/shipping-quote.service";

function resolveTrackingLink(template: unknown, code: string | null) {
  if (
    typeof template !== "string" ||
    !code ||
    !template.includes("{trackingCode}")
  )
    return null;
  try {
    const url = new URL(
      template.replace("{trackingCode}", encodeURIComponent(code)),
    );
    return url.protocol === "https:" && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

type CheckoutSelection = Omit<PreviewOrderInput, "customerId"> & {
  customerId?: string;
  sessionId?: string;
};
type CheckoutCreate = Omit<CreateOrderInput, "customerId"> & {
  customerId?: string;
  sessionId?: string;
};
type GuestReceipt = {
  sessionHash: string;
  idempotencyKey: string;
  requestHash: string;
};

@Injectable()
export class CommerceCheckoutService {
  constructor(
    private readonly db: PrismaService,
    private readonly pricing: CommercePricingService,
    private readonly commands: CustomerCommands,
    private readonly stores: StoreResolverService,
    @Optional() private readonly shippingQuoteService?: ShippingQuoteService,
    @Optional() private readonly relay?: OutboxRelayScheduler,
  ) {}
  private get queueReceipts() {
    return process.env.DEPLOYMENT_TIER === "demo" && process.env.CHECKOUT_QUEUE_RECEIPTS === "true";
  }
  private async selection(
    input: CheckoutSelection,
    tx: Prisma.TransactionClient = this.db,
  ) {
    if (!input.customerId && !input.sessionId)
      throw new BadRequestException("CHECKOUT_SESSION_REQUIRED");
    const cart = await tx.cart.findFirst({
      where: input.customerId
        ? { customerId: input.customerId }
        : { sessionId: input.sessionId, customerId: null },
      include: {
        items: { where: { isSelected: true }, orderBy: { id: "asc" } },
      },
    });
    const attributionByVariant = new Map<string, string | null>(
      (cart?.items ?? []).map((item) => [
        item.productVariantId,
        item.attributionSource ?? null,
      ]),
    );
    if (input.items?.length) {
      for (const line of input.items as Array<{
        variantId: string;
        quantity: number;
        attributionSource?: string;
      }>) {
        if (line.attributionSource) {
          attributionByVariant.set(line.variantId, line.attributionSource);
        }
      }
      const matchesCart =
        cart &&
        input.items.every((line) =>
          cart.items.some(
            (item) =>
              item.productVariantId === line.variantId &&
              item.quantity === line.quantity,
          ),
        );
      return {
        items: input.items,
        cartId: matchesCart ? cart.id : null,
        attributionByVariant,
      };
    }
    if (!cart?.items.length) throw new BadRequestException("CART_EMPTY");
    return {
      items: cart.items.map((i) => ({
        variantId: i.productVariantId,
        quantity: i.quantity,
      })),
      cartId: cart.id,
      attributionByVariant,
    };
  }
  async preview(input: CheckoutSelection) {
    const selection = await this.selection(input);
    const storeId = await this.stores.resolveStoreForOrder({
      requestedStoreId: input.storeId,
      items: selection.items,
    });
    const quote = await this.pricing.quote({
      ...input,
      items: selection.items,
    });
    const { variants, ...publicQuote } = quote;
    return {
      ...publicQuote,
      shippingPolicy: STORE_SHIPPING_POLICY,
      storeId,
      discountAmount: quote.lineDiscount + quote.couponDiscount,
      items: quote.items.map((line) => ({
        ...line,
        productVariantId: line.variantId,
        productName: variants.find((v) => v.id === line.variantId)!.product
          .name,
        variantName: createVariantNameSnapshot(
          variants.find((v) => v.id === line.variantId)!,
        ),
        totalPrice: line.cashValue,
      })),
    };
  }
  async create(input: CreateOrderInput): Promise<OrderEntity> {
    const paymentMethod = input.paymentMethod ?? "COD";
    if (!["COD", "SEPAY"].includes(paymentMethod))
      throw new ServiceUnavailableException("ONLINE_PAYMENT_MODULE_REQUIRED");
    if (paymentMethod === "SEPAY") assertGatewayReady(paymentMethod);
    const owner = await this.db.customer.findUniqueOrThrow({
      where: { id: input.customerId },
      select: { userId: true },
    });
    if (!owner.userId) throw new BadRequestException("CUSTOMER_REQUIRED");
    const order = await this.commands.execute(
      owner.userId,
      "CHECKOUT",
      input.idempotencyKey ?? "",
      input,
      (tx, customerId) => this.commit(tx, input, customerId),
    );
    if (this.queueReceipts) this.relay?.triggerRelayNow();
    if (paymentMethod !== "SEPAY") {
      emitOrderPurchased({ orderId: order.id, trigger: "ORDER_CREATED_COD" });
    }
    return order;
  }

  async previewGuest(
    input: Omit<PreviewOrderInput, "customerId">,
    sessionId: string,
  ) {
    guestSessionHash(sessionId);
    this.assertGuestBenefits(input);
    return this.preview({ ...input, sessionId });
  }

  private assertGuestBenefits(input: {
    usePoints?: number;
    couponCode?: string;
    storeId?: string;
  }) {
    if ((input.usePoints ?? 0) > 0 || input.couponCode)
      throw new BadRequestException("CUSTOMER_BENEFITS_REQUIRE_LOGIN");
    if (input.storeId)
      throw new BadRequestException("STORE_PICKUP_NOT_AVAILABLE");
  }

  async createGuest(
    input: Omit<CreateOrderInput, "customerId">,
    sessionId: string,
  ) {
    const sessionHash = guestSessionHash(sessionId);
    this.assertGuestBenefits(input);
    const key = input.idempotencyKey ?? "";
    if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(key))
      throw new BadRequestException("IDEMPOTENCY_KEY_REQUIRED");
    const method = input.paymentMethod ?? "COD";
    if (!["COD", "SEPAY"].includes(method))
      throw new BadRequestException("INVALID_PAYMENT_METHOD");
    if (method === "SEPAY") assertGatewayReady(method);
    const requestHash = checkoutRequestHash(input);
    const order = await this.db.transaction(
      async (tx) => {
        const identity = `guest-checkout:${sessionHash}:${key}`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identity},0))::text`;
        const previous = await tx.order.findFirst({
          where: {
            customerId: null,
            AND: [
              {
                pricingSnapshot: {
                  path: ["guest", "sessionHash"],
                  equals: sessionHash,
                },
              },
              {
                pricingSnapshot: {
                  path: ["guest", "idempotencyKey"],
                  equals: key,
                },
              },
            ],
          },
          select: { id: true, pricingSnapshot: true },
        });
        if (previous) {
          const snapshot = previous.pricingSnapshot as unknown as {
            guest: GuestReceipt;
          };
          if (snapshot.guest.requestHash !== requestHash)
            throw new ConflictException("IDEMPOTENCY_PAYLOAD_MISMATCH");
          return this.guestOrder(sessionId, previous.id, tx);
        }
        return this.commit(tx, { ...input, sessionId }, undefined, {
          sessionHash,
          idempotencyKey: key,
          requestHash,
        });
      },
      { maxWait: 5000, timeout: 20000 },
    );
    if (this.queueReceipts) this.relay?.triggerRelayNow();
    if (method !== "SEPAY") {
      emitOrderPurchased({ orderId: order.id, trigger: "ORDER_CREATED_COD" });
    }
    return order;
  }

  async guestOrder(
    sessionId: string,
    id: string,
    tx: Prisma.TransactionClient = this.db,
  ) {
    const sessionHash = guestSessionHash(sessionId);
    const order = await tx.order.findFirst({
      where: {
        id,
        customerId: null,
        pricingSnapshot: {
          path: ["guest", "sessionHash"],
          equals: sessionHash,
        },
      },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        createdAt: true,
        subtotal: true,
        discountAmount: true,
        shippingFee: true,
        taxAmount: true,
        totalAmount: true,
        shippingAddress: true,
        items: {
          select: {
            id: true,
            productVariantId: true,
            productName: true,
            variantName: true,
            quantity: true,
            unitPrice: true,
            discountAmount: true,
            totalPrice: true,
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: { id: true, paymentMethod: true, status: true, paidAt: true, transactionId: true },
        },
      },
    });
    if (!order) throw new NotFoundException("ORDER_NOT_FOUND");
    return {
      ...order,
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      shippingFee: Number(order.shippingFee),
      taxAmount: Number(order.taxAmount),
      totalAmount: Number(order.totalAmount),
      items: order.items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        discountAmount: Number(item.discountAmount),
        totalPrice: Number(item.totalPrice),
      })),
    };
  }

  async trackOrder(orderNumber: string, phone: string) {
    if (!orderNumber || !phone) {
      throw new BadRequestException("Mã đơn hàng và số điện thoại là bắt buộc");
    }
    const cleanOrderNumber = orderNumber.trim();
    const cleanPhone = phone.replace(/\D/g, "");

    const order = await this.db.order.findFirst({
      where: {
        orderNumber: { equals: cleanOrderNumber, mode: "insensitive" },
      },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        createdAt: true,
        subtotal: true,
        discountAmount: true,
        shippingFee: true,
        taxAmount: true,
        totalAmount: true,
        shippingAddress: true,
        items: {
          select: {
            id: true,
            productVariantId: true,
            productName: true,
            variantName: true,
            quantity: true,
            unitPrice: true,
            discountAmount: true,
            totalPrice: true,
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: { id: true, paymentMethod: true, status: true, paidAt: true, transactionId: true },
        },
        statusHistories: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            status: true,
            note: true,
            createdAt: true,
          },
        },
        shipments: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            shipmentCode: true,
            carrierCode: true,
            carrierServiceCode: true,
            trackingCode: true,
            status: true,
            trackingUrl: true,
            failedAttempts: true,
            handedOverAt: true,
            deliveredAt: true,
            updatedAt: true,
            packages: {
              select: {
                package: {
                  select: {
                    id: true,
                    packageCode: true,
                    actualWeightGrams: true,
                    items: {
                      select: {
                        quantity: true,
                        variant: {
                          select: {
                            sku: true,
                            option1Value: true,
                            option2Value: true,
                            product: {
                              select: {
                                name: true,
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            attempts: {
              orderBy: { attemptNumber: "asc" },
              select: {
                id: true,
                attemptNumber: true,
                attemptedAt: true,
                failureReasonCode: true,
                failureReasonDetail: true,
              },
            },
            events: {
              orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
              select: {
                id: true,
                status: true,
                occurredAt: true,
                receivedAt: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException("Không tìm thấy đơn hàng");
    }

    const addr = order.shippingAddress as any;
    const orderPhone = (addr?.phone || "").replace(/\D/g, "");
    if (!orderPhone || !cleanPhone || !orderPhone.endsWith(cleanPhone.slice(-7))) {
      throw new NotFoundException("Thông tin số điện thoại không trùng khớp với đơn hàng");
    }

    let templates: Record<string, string> | null = null;
    try {
      const configured = await this.db.setting.findUnique({
        where: { key: "carrier_tracking_urls" },
      });
      templates = configured?.value as Record<string, string> | null;
    } catch {
      // ignore
    }

    return {
      ...order,
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      shippingFee: Number(order.shippingFee),
      taxAmount: Number(order.taxAmount),
      totalAmount: Number(order.totalAmount),
      items: order.items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        discountAmount: Number(item.discountAmount),
        totalPrice: Number(item.totalPrice),
      })),
      payments: order.payments,
      statusHistories: order.statusHistories?.length
        ? order.statusHistories
        : [
            {
              id: "initial",
              status: order.status,
              note: "Đơn hàng được khởi tạo",
              createdAt: order.createdAt,
            },
          ],
      shipments: (order.shipments || []).map((shipment) => {
        const computedUrl = resolveTrackingLink(
          templates?.[shipment.carrierCode],
          shipment.trackingCode,
        );
        return {
          ...shipment,
          trackingUrl: shipment.trackingUrl || computedUrl || null,
          packages:
            shipment.packages?.map((sp) => ({
              id: sp.package.id,
              packageCode: sp.package.packageCode,
              actualWeightGrams: sp.package.actualWeightGrams,
              items:
                sp.package.items?.map((it) => {
                  const v = it.variant;
                  const variantName =
                    [v?.option1Value, v?.option2Value].filter(Boolean).join(" - ") ||
                    v?.sku ||
                    "";
                  return {
                    quantity: it.quantity,
                    productName: v?.product?.name ?? "Sản phẩm",
                    variantName,
                  };
                }) ?? [],
            })) ?? [],
          attempts:
            shipment.attempts?.map((att) => ({
              id: att.id,
              attemptNumber: att.attemptNumber,
              attemptedAt: att.attemptedAt,
              failureReasonCode: att.failureReasonCode,
              failureReasonDetail: att.failureReasonDetail,
            })) ?? [],
        };
      }),
    };
  }

  private async commit(
    tx: Prisma.TransactionClient,
    input: CheckoutCreate,
    customerId?: string,
    guest?: GuestReceipt,
  ): Promise<OrderEntity> {
    const paymentMethod = input.paymentMethod ?? "COD";

    if (customerId !== input.customerId)
      throw new BadRequestException("CUSTOMER_REQUIRED");
    const selection = await this.selection(input, tx);
    const quote = await this.pricing.quote(
      { ...input, items: selection.items },
      tx,
      true,
    );
    if (!input.quoteVersion)
      throw new BadRequestException("PRICE_QUOTE_REQUIRED");
    this.pricing.assertQuote(input.quoteVersion, quote);

    let finalShippingFee = quote.shippingFee;
    let finalTotalAmount = quote.totalAmount;
    let validatedQuote: ValidatedShippingQuote | undefined;

    if (input.quoteGroupId) {
      if (!input.shippingOptionId) {
        throw new BadRequestException(
          "Vui lòng chọn phương thức vận chuyển (shippingOptionId)",
        );
      }
      if (this.shippingQuoteService) {
        validatedQuote = await this.shippingQuoteService.validateQuote(
          input.quoteGroupId,
          input.shippingOptionId,
          input.storeId,
        );
        finalShippingFee = applyCarrierShippingBenefit(validatedQuote.estimatedFee, quote.shippingFee);
        const discountAmount =
          quote.lineDiscount + quote.couponDiscount + quote.pointsDiscount;
        finalTotalAmount = Math.max(
          0,
          quote.subtotal - discountAmount + finalShippingFee,
        );
      }
    }

    const storeId =
      input.storeId ||
      (await this.stores.resolveStoreForOrder({
        requestedStoreId: validatedQuote?.sourceLocationId,
        items: selection.items,
      }));

    validatePaymentAmount(paymentMethod, finalTotalAmount);
    const variantIds = selection.items.map((i) => i.variantId);
    const inventory = await tx.$queryRaw<
      {
        id: string;
        product_variant_id: string;
        available_quantity: number;
      }[]
    >`SELECT id,product_variant_id,available_quantity FROM inventory WHERE store_id=${storeId}::uuid AND product_variant_id=ANY(${variantIds}::uuid[]) ORDER BY id FOR UPDATE`;
    for (const item of selection.items) {
      const row = inventory.find(
        (i) => i.product_variant_id === item.variantId,
      );
      if (!row || (row.available_quantity ?? 0) < item.quantity)
        throw new ConflictException("INSUFFICIENT_STOCK");
      await tx.inventory.update({
        where: { id: row.id },
        data: { reservedQuantity: { increment: item.quantity } },
      });
    }
    const [sequence] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('customer_order_seq') AS value`;
    const orderNumber = formatOrderNumber(new Date(), Number(sequence.value));
    const order = await tx.order.create({
      data: {
        orderNumber,
        customerId,
        storeId,
        orderType: input.storeId ? "STORE_PICKUP" : "ONLINE",
        status: paymentMethod === "SEPAY" ? "PENDING_PAYMENT" : "PENDING",
        subtotal: quote.subtotal,
        discountAmount:
          quote.lineDiscount + quote.couponDiscount + quote.pointsDiscount,
        shippingFee: finalShippingFee,
        taxAmount: 0,
        totalAmount: finalTotalAmount,
        shippingAddress: json(input.shippingAddress),
        note: input.note,
        couponId: quote.couponId,
        loyaltyPointsUsed: quote.pointsUsed,
        pricingSnapshot: json({
          version: 1,
          policy: "SPRINT5",
          ...(guest ? { guest } : {}),
          quoteVersion: quote.quoteVersion,
          quoteGroupId: input.quoteGroupId,
          shippingOptionId: input.shippingOptionId,
          ...(validatedQuote
            ? {
                shippingQuote: {
                  quoteGroupId: validatedQuote.quoteGroupId,
                  quoteId: validatedQuote.quoteId,
                  carrierCode: validatedQuote.carrierCode,
                  serviceCode: validatedQuote.serviceCode,
                  estimatedFee: validatedQuote.estimatedFee,
                },
              }
            : {}),
          lineDiscount: quote.lineDiscount,
          couponDiscount: quote.couponDiscount,
          pointsDiscount: quote.pointsDiscount,
          pointsValueVnd: 1,
          shippingFee: finalShippingFee,
          taxAmount: 0,
        }),
      },
    });
    const createdOrderItems: { id: string; productVariantId: string; quantity: number }[] = [];
    for (const line of quote.items) {
      const variant = quote.variants.find((v) => v.id === line.variantId)!;
      const item = await tx.orderItem.create({
        data: {
          orderId: order.id,
          productVariantId: line.variantId,
          promotionId: line.promotionId,
          productName: variant.product.name,
          variantName: createVariantNameSnapshot(variant),
          quantity: line.quantity,
          unitPrice: line.originalPrice,
          unitCost: variant.costPrice,
          discountAmount:
            line.lineDiscount + line.couponDiscount + line.pointsValue,
          totalPrice: line.cashValue,
          attributionSource:
            selection.attributionByVariant.get(line.variantId) ?? null,
          pricingSnapshot: json({ version: 1, policy: "SPRINT5", ...line }),
        },
      });
      createdOrderItems.push({
        id: item.id,
        productVariantId: line.variantId,
        quantity: line.quantity,
      });
    }

    // Tự động sinh FulfillmentOrder (WMS Allocation) để đơn hàng xuất hiện ngay trên Hàng Đợi Nhặt Hàng của Kho (Epic 04 & 11)
    const totalItemsCount = createdOrderItems.reduce((sum, i) => sum + i.quantity, 0);
    const foNumber = `${orderNumber}-FO01`;
    const fo = await tx.fulfillmentOrder.create({
      data: {
        orderId: order.id,
        fulfillmentOrderNumber: foNumber,
        sourceLocationId: storeId,
        status: 'ALLOCATED',
        shippingServiceCode: validatedQuote?.serviceCode || 'STANDARD',
        totalItemsCount,
        allocatedAt: new Date(),
      },
    });

    if (tx.fulfillmentOrderItem?.createMany) {
      await tx.fulfillmentOrderItem.createMany({
        data: createdOrderItems.map((orderItem) => ({
          fulfillmentOrderId: fo.id,
          orderItemId: orderItem.id,
          productVariantId: orderItem.productVariantId,
          quantityRequested: orderItem.quantity,
        })),
      });
    } else {
      for (const orderItem of createdOrderItems) {
        await tx.fulfillmentOrderItem.create({
          data: {
            fulfillmentOrderId: fo.id,
            orderItemId: orderItem.id,
            productVariantId: orderItem.productVariantId,
            quantityRequested: orderItem.quantity,
          },
        });
      }
    }
    const promotionIds = [
      ...new Set([
        ...quote.items.flatMap((i) => (i.promotionId ? [i.promotionId] : [])),
        ...(quote.shippingPromotionId ? [quote.shippingPromotionId] : []),
        ...(quote.couponId
          ? [
              await tx.coupon
                .findUniqueOrThrow({
                  where: { id: quote.couponId },
                  select: { promotionId: true },
                })
                .then((c) => c.promotionId),
            ].filter((id): id is string => !!id)
          : []),
      ]),
    ].sort();
    await reservePromotionBenefits(tx, order.id, quote.items, promotionIds);
    if (quote.couponId && customerId) {
      await tx.couponUsage.create({
        data: {
          couponId: quote.couponId,
          customerId,
          orderId: order.id,
          discountAmount: quote.couponDiscount,
        },
      });
      await tx.coupon.update({
        where: { id: quote.couponId },
        data: { usedCount: { increment: 1 } },
      });
    }
    if (quote.pointsUsed && customerId) {
      await tx.customer.update({
        where: { id: customerId },
        data: { totalPoints: { decrement: quote.pointsUsed } },
      });
      await tx.loyaltyPointsTransaction.create({
        data: {
          customerId,
          orderId: order.id,
          points: -quote.pointsUsed,
          type: "REDEEM",
          eventKey: `ORDER:${order.id}:REDEEM`,
        },
      });
      await evaluateTier(tx, customerId);
    }
    if (selection.cartId) {
      await tx.$queryRaw`SELECT id FROM cart_items WHERE cart_id=${selection.cartId}::uuid ORDER BY id FOR UPDATE`;
      for (const line of selection.items) {
        const removed = await tx.cartItem.deleteMany({
          where: {
            cartId: selection.cartId,
            productVariantId: line.variantId,
            quantity: line.quantity,
            isSelected: true,
          },
        });
        if (removed.count !== 1) throw new ConflictException("CART_CHANGED");
      }
    }
    await tx.payment.create({
      data: {
        orderId: order.id,
        paymentMethod,
        status: "PENDING",
        amount: order.totalAmount,
      },
    });
    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: order.status,
        note: paymentMethod === "SEPAY" ? "Đơn hàng chờ thanh toán SePay" : "Đơn hàng được khởi tạo thành công",
      },
    });
    if (customerId)
      await notifyCustomer(
        tx,
        customerId,
        `ORDER:${order.id}:${order.status}`,
        paymentMethod === "SEPAY" ? "Đơn hàng đang chờ thanh toán" : "Đã nhận đơn hàng",
        "ORDER",
        { orderId: order.id },
      );
    const items = await tx.orderItem.findMany({
      where: { orderId: order.id },
      orderBy: { id: "asc" },
      select: {
        id: true,
        orderId: true,
        productVariantId: true,
        productName: true,
        variantName: true,
        quantity: true,
        unitPrice: true,
        discountAmount: true,
        totalPrice: true,
      },
    });
    if (paymentMethod !== "SEPAY") {
      await enqueueRecommendationPurchase(tx, { orderId: order.id, trigger: "ORDER_CREATED_COD" });
    }
    // One receipt per committed checkout, including guest and pending SePay orders.
    // A replay only wakes the relay. Never send a queue message inside the transaction.
    if (this.queueReceipts) {
      await tx.outboxEvent.create({
        data: { aggregateType: "ORDER", aggregateId: order.id, eventType: "CHECKOUT_COMMITTED", payload: {} },
      });
    }
    const { pricingSnapshot: _privateSnapshot, ...publicOrder } = order;
    return new OrderEntity({
      ...publicOrder,
      status: order.status as OrderStatus,
      shippingAddress: input.shippingAddress,
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      shippingFee: Number(order.shippingFee),
      taxAmount: 0,
      totalAmount: Number(order.totalAmount),
      items: items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        discountAmount: Number(item.discountAmount),
        totalPrice: Number(item.totalPrice),
      })) as OrderEntity["items"],
    });
  }
}
