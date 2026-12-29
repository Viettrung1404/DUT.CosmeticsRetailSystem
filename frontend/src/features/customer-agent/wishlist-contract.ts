import { z } from "zod";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const common = { requestId: id, threadId: id, version: z.number().int().positive() };
export const openWish = "Mở lưu yêu thích";
export const wishChat = z.strictObject({ ...common, message: z.string().regex(/\S/).max(1000) });
export const wishButton = z.strictObject({ draftId: z.uuidv4() });
export const wishAnswer = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.enum(["ready", "clarify", "decline"]) }),
  z.strictObject({ requestId: id, kind: z.literal("processing") }),
  z.strictObject({
    ...common,
    ...wishButton.shape,
    kind: z.literal("draft_wishlist"),
    expiresAt: z.iso.datetime(),
    displayName: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^(?!.*(?:[a-z]+:|\/\/|[\r\n])).+$/i),
    confirmLabel: z.literal("Xác nhận lưu"),
    cancelLabel: z.literal("Hủy"),
  }),
  wishButton.extend({ kind: z.literal("saved"), confirmedAt: z.iso.datetime() }),
  wishButton.extend({ kind: z.literal("cancelled"), cancelledAt: z.iso.datetime() }),
]);
export type WishReply = z.infer<typeof wishAnswer>;
export type WishAction = "wishlist/chat" | "confirm" | "cancel";
