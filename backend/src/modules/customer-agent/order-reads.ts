import type { GetCustomerOrdersUseCase } from '../orders/application/use-cases/get-customer-orders.use-case';
import type { TrackingService } from '../customer-commerce/application/tracking.service';
import type { RmaEligibilityService } from '../returns/application/services/rma-eligibility.service';
import { ReturnReasonCode } from '../returns/domain/entities/return-policy.entity';

const orders = new Set(
  'PENDING_PAYMENT PENDING CONFIRMED PROCESSING SHIPPING SHIPPED PARTIALLY_SHIPPED DELIVERED PARTIALLY_DELIVERED COMPLETED CANCELLED RETURNED PARTIALLY_RETURNED'.split(
    ' ',
  ),
);
const shipping = new Set(
  'PENDING CREATED BOOKED READY_FOR_PICKUP PICKED_UP HANDED_OVER IN_TRANSIT OUT_FOR_DELIVERY DELIVERED FAILED DELIVERY_FAILED RETURNING RETURNED CANCELLED'.split(
    ' ',
  ),
);
function valid(ok: unknown): asserts ok {
  if (!ok) throw Error('UNVERIFIED');
}
const date = (d: Date | null) => (d === null ? null : d.toISOString());

export async function listOrders(source: GetCustomerOrdersUseCase, customerId: string) {
  valid(customerId);
  const { orders: rows } = await source.execute({ customerId, page: 1, limit: 5 });
  valid(rows.length <= 5 && new Set(rows.map((r) => r.id)).size === rows.length);
  return rows.map(({ id, status, createdAt, customerId: owner }) => {
    valid(id && customerId === owner && orders.has(status));
    return { id, status, createdAt: createdAt.toISOString() };
  });
}
export async function trackOrder(source: TrackingService, customerId: string, orderId: string) {
  valid(customerId && orderId);
  const result = await source.get(customerId, orderId);
  valid(result.id === orderId && orders.has(result.status));
  return {
    status: result.status,
    shipments: result.shipments.map((s, i) => {
      valid(shipping.has(s.status));
      return {
        position: i + 1,
        status: s.status,
        handedOverAt: date(s.handedOverAt),
        deliveredAt: date(s.deliveredAt),
        events: s.events.map((e) => {
          valid(shipping.has(e.status));
          return { status: e.status, occurredAt: e.occurredAt.toISOString() };
        }),
      };
    }),
  };
}
const count = (x: number) => Number.isSafeInteger(x) && x >= 0;
function name(text: string) {
  valid(
    typeof text === 'string' &&
      text.trim().length > 0 &&
      text.length <= 500 &&
      !/https?:|\/\/|www\.|[<>\r\n]/i.test(text),
  );
  return text;
}
export async function eligibleOrder(
  source: RmaEligibilityService,
  customerId: string,
  orderId: string,
  now = new Date(),
) {
  valid(customerId && orderId);
  const { data, lineIds } = await source.checkOwned(orderId, customerId, now);
  const byId = new Map(data.items.map((i) => [i.orderItemId, i]));
  valid(
    data.orderId === orderId &&
      lineIds.length &&
      lineIds.length === new Set(lineIds).size &&
      byId.size === lineIds.length &&
      data.items.length === lineIds.length,
  );
  return {
    items: lineIds.map((id, i) => {
      const row = byId.get(id);
      valid(row);
      const { availableReturnQuantity, isEligible, ineligibleReason } = row;
      valid(
        count(availableReturnQuantity) &&
          availableReturnQuantity <= row.purchasedQuantity &&
          isEligible === row.allowedRules.length > 0,
      );
      valid(
        isEligible
          ? !ineligibleReason && availableReturnQuantity > 0
          : ['DUPLICATE_RMA_PENDING', 'RETURN_WINDOW_EXPIRED', 'ORDER_NOT_DELIVERED'].includes(
              ineligibleReason ?? '',
            ),
      );
      const { purchasedQuantity, alreadyReturnedQuantity } = row;
      valid(count(purchasedQuantity) && count(alreadyReturnedQuantity));
      if (ineligibleReason === 'ORDER_NOT_DELIVERED') {
        valid(availableReturnQuantity === 0);
      } else {
        valid(availableReturnQuantity === Math.max(0, purchasedQuantity - alreadyReturnedQuantity));
        valid((ineligibleReason === 'DUPLICATE_RMA_PENDING') === (availableReturnQuantity === 0));
      }
      valid(
        new Set(row.allowedRules.map((rule) => rule.reasonCode)).size === row.allowedRules.length,
      );
      const allowedRules = row.allowedRules.map(
        ({
          reasonCode,
          windowDays,
          daysRemaining,
          requiresOriginalSeal,
          maxUsagePercentage,
          shippingFeeBearer,
          requiresEvidenceVideo,
          requiresEvidenceImage,
          allowStoreDropoff,
          allowCarrierPickup,
          requiresManualReview,
        }) => {
          valid(
            Object.values(ReturnReasonCode).some((c) => c === reasonCode) &&
              count(windowDays) &&
              count(daysRemaining) &&
              daysRemaining <= windowDays &&
              count(maxUsagePercentage) &&
              maxUsagePercentage <= 100,
          );
          valid(
            ['CUSTOMER', 'GLOWUP'].includes(shippingFeeBearer) &&
              [
                requiresOriginalSeal,
                requiresEvidenceVideo,
                requiresEvidenceImage,
                allowStoreDropoff,
                allowCarrierPickup,
                requiresManualReview,
              ].every((v) => typeof v === 'boolean'),
          );
          return {
            reasonCode,
            windowDays,
            daysRemaining,
            requiresOriginalSeal,
            maxUsagePercentage,
            shippingFeeBearer,
            requiresEvidenceVideo,
            requiresEvidenceImage,
            allowStoreDropoff,
            allowCarrierPickup,
            requiresManualReview,
          };
        },
      );
      return {
        position: i + 1,
        productName: name(row.productName),
        variantName: row.variantName ? name(row.variantName) : null,
        availableReturnQuantity,
        isEligible,
        ineligibleReason,
        allowedRules,
      };
    }),
  };
}
