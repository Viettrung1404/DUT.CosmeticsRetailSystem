import { matchesTurn, requestSchema, responseSchema } from "./contract";
import { orderAnswer } from "./order-contract";
import { openWish, wishChat, wishButton, wishAnswer } from "./wishlist-contract";
import { z } from "zod";
const selection = z.strictObject({
  ref: z.string(),
  operation: z.enum(["tracking", "eligibility"]),
  choiceId: z.string(),
});
export type Selection = z.infer<typeof selection>;
function requireMatch(condition: unknown): asserts condition {
  if (!condition) throw Error("Invalid agent exchange");
}
export function validateInput(path: string, body: unknown, pick?: unknown) {
  if (path === "confirm" || path === "cancel") {
    const { draftId } = wishButton.parse(body);
    requireMatch(draftId === draftId.toLowerCase());
  } else if (path === "wishlist/chat") wishChat.parse(body);
  else {
    requireMatch(path === "public/chat" || path === "chat");
    const input = requestSchema.parse(body);
    if (path === "chat")
      requireMatch(input.choiceId ? selection.parse(pick).choiceId === input.choiceId : !pick);
  }
}
export function decode(
  path: string,
  body: unknown,
  status: number,
  data: unknown,
  pick?: unknown,
  now = Date.now(),
) {
  validateInput(path, body, pick);
  function checked<T extends { kind: string; expiresAt?: string }>(r: T) {
    requireMatch(status === (r.kind === "processing" ? 202 : 200));
    if (r.expiresAt) requireMatch(Date.parse(r.expiresAt) > now);
    return r;
  }
  if (path === "public/chat") {
    const r = checked(responseSchema.parse(data));
    requireMatch(matchesTurn(requestSchema.parse(body), r));
    if (r.kind !== "processing")
      requireMatch(new Set(r.choices.map((c) => c.id)).size === r.choices.length);
    if (r.kind === "advisor") {
      requireMatch(new Set(r.cards.map((c) => c.ref)).size === r.cards.length);
      requireMatch(r.action !== "compare_products" || r.cards.length === 2);
      requireMatch((r.action === "check_stock") === !!r.stock);
      if (r.stock) requireMatch(r.cards.length === 1 && r.cards[0]!.variants.length === 1);
    }
    if (r.kind === "results") {
      requireMatch(new Set(r.cards.map((c) => c.ref)).size === r.cards.length);
      requireMatch(r.cards.every((c) => c.variants.length > 0));
      requireMatch(!r.choices.length || r.cards.length === 2);
    }
    if (r.kind === "comparison") {
      const rows = r.rows;
      requireMatch(
        rows.length >= 2 &&
          rows.length % 2 === 0 &&
          rows[0]?.ref !== rows[1]?.ref &&
          rows.every((row, i) => row.ref === rows[i % 2]?.ref && row.ml === rows[i - (i % 2)]?.ml),
      );
    }
    return r;
  }
  if (path === "chat") {
    const input = requestSchema.parse(body),
      r = checked(orderAnswer.parse(data));
    requireMatch(r.requestId === input.requestId);
    if (r.kind === "processing") return r;
    requireMatch(
      (!input.threadId || input.threadId === r.threadId) && r.version === (input.version ?? 0) + 1,
    );
    if (input.choiceId) {
      const expected = selection.parse(pick);
      requireMatch(
        r.kind === "unverified"
          ? r.operation === expected.operation
          : r.kind === expected.operation && r.ref === expected.ref,
      );
    } else requireMatch(!("ref" in r) && (r.kind !== "unverified" || r.operation === "orders"));
    return r;
  }
  const r = checked(wishAnswer.parse(data));
  if (path !== "wishlist/chat") {
    requireMatch(
      (r.kind === "saved" || r.kind === "cancelled") &&
        r.draftId === wishButton.parse(body).draftId &&
        (path === "confirm") === (r.kind === "saved"),
    );
    return r;
  }
  const input = wishChat.parse(body);
  requireMatch("requestId" in r && input.requestId === r.requestId);
  if (r.kind === "processing") return r;
  requireMatch(
    r.threadId === input.threadId &&
      (input.message === openWish
        ? r.kind === "ready"
        : r.kind !== "ready" && r.version === input.version + 1),
  );
  if (r.kind === "draft_wishlist") {
    validateInput("confirm", { draftId: r.draftId });
    requireMatch(Date.parse(r.expiresAt) <= now + 300000);
  }
  return r;
}
