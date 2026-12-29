import { z } from "zod";
const time = z.iso.datetime({ offset: true });
const id = z.string().regex(/^[\w-]{1,128}$/);
const ref = z.string().regex(/^O[1-5]$/);
const status = z.enum([
  "PENDING_PAYMENT",
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "SHIPPING",
  "SHIPPED",
  "PARTIALLY_SHIPPED",
  "DELIVERED",
  "PARTIALLY_DELIVERED",
  "COMPLETED",
  "CANCELLED",
  "RETURNED",
  "PARTIALLY_RETURNED",
]);
const transit = z.enum([
  "PENDING",
  "CREATED",
  "BOOKED",
  "READY_FOR_PICKUP",
  "PICKED_UP",
  "HANDED_OVER",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "FAILED",
  "DELIVERY_FAILED",
  "RETURNING",
  "RETURNED",
  "CANCELLED",
]);
const pick = z.strictObject({ ref, trackChoiceId: id, returnChoiceId: id });
const n = z.int().nonnegative();
const common = {
  requestId: id,
  threadId: id,
  version: z.int().positive(),
  expiresAt: time,
  checkedAt: time,
};
const next = { ...common, choices: z.array(pick).min(1).max(5) };
const event = z.strictObject({ status: transit, occurredAt: time });
const shipment = z.strictObject({
  position: z.int().positive(),
  status: transit,
  handedOverAt: time.nullable(),
  deliveredAt: time.nullable(),
  events: z.array(event),
});
const rule = z.strictObject({
  reasonCode: z.enum([
    "CHANGE_OF_MIND",
    "WRONG_ITEM",
    "DAMAGED_IN_TRANSIT",
    "DEFECTIVE",
    "EXPIRED",
    "ALLERGIC",
  ]),
  windowDays: n,
  daysRemaining: n,
  requiresOriginalSeal: z.boolean(),
  maxUsagePercentage: n.max(100),
  shippingFeeBearer: z.enum(["CUSTOMER", "GLOWUP"]),
  requiresEvidenceVideo: z.boolean(),
  requiresEvidenceImage: z.boolean(),
  allowStoreDropoff: z.boolean(),
  allowCarrierPickup: z.boolean(),
  requiresManualReview: z.boolean(),
});
const label = z
  .string()
  .min(1)
  .max(500)
  .refine((s) => !!s.trim() && !/https?:|\/\/|www\.|[<>\r\n]/i.test(s));
const line = z
  .strictObject({
    position: z.int().positive(),
    productName: label,
    variantName: label.nullable(),
    availableReturnQuantity: n,
    isEligible: z.boolean(),
    ineligibleReason: z
      .enum(["ORDER_NOT_DELIVERED", "DUPLICATE_RMA_PENDING", "RETURN_WINDOW_EXPIRED"])
      .optional(),
    allowedRules: z.array(rule),
  })
  .refine((v) =>
    v.isEligible
      ? v.availableReturnQuantity > 0 && v.allowedRules.length > 0 && !v.ineligibleReason
      : !!v.ineligibleReason &&
        !v.allowedRules.length &&
        (v.ineligibleReason === "RETURN_WINDOW_EXPIRED"
          ? v.availableReturnQuantity > 0
          : v.availableReturnQuantity === 0),
  );
export const orderAnswer = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("processing"), requestId: id }),
    z.strictObject({
      ...common,
      kind: z.literal("orders"),
      orders: z.array(pick.extend({ createdAt: time, status })).max(5),
    }),
    z.strictObject({
      ...next,
      kind: z.literal("tracking"),
      ref,
      status,
      shipments: z.array(shipment),
    }),
    z.strictObject({ ...next, kind: z.literal("eligibility"), ref, items: z.array(line).min(1) }),
    z.strictObject({
      ...common,
      kind: z.literal("unverified"),
      operation: z.enum(["orders", "tracking", "eligibility"]),
    }),
    z.strictObject({ ...common, kind: z.enum(["decline", "clarify"]) }),
  ])
  .refine((v) => {
    const picks = v.kind === "orders" ? v.orders : "choices" in v ? v.choices : undefined;
    if (!picks) return true;
    if ("ref" in v && !picks.some((p) => p.ref === v.ref)) return false;
    if (v.kind === "tracking" && !v.shipments.every((s, i) => s.position === i + 1)) return false;
    if (
      v.kind === "eligibility" &&
      !v.items.every(
        (s, i) =>
          s.position === i + 1 &&
          new Set(s.allowedRules.map((r) => r.reasonCode)).size === s.allowedRules.length &&
          s.allowedRules.every((r) => r.daysRemaining <= r.windowDays),
      )
    )
      return false;
    const ids = picks.flatMap((p) => [p.trackChoiceId, p.returnChoiceId]);
    return new Set(ids).size === ids.length && picks.every((p, i) => p.ref === "O" + (i + 1));
  });
export type OrderAnswer = z.infer<typeof orderAnswer>;
