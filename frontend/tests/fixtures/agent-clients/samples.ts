const openWish = "Mở lưu yêu thích";
const turn = { requestId: "r", threadId: "thread", version: 1 };
const next = { ...turn, version: 2 };
const expiresAt = "2031-01-01T00:05:00.000Z",
  checkedAt = "2031-01-01T00:00:00.000Z";
const base = { ...next, mode: "test", text: "Hỏi mua", expiresAt, choices: [] };
const card = {
  ref: "a",
  name: "Serum A",
  slug: "serum-a",
  variants: [{ ml: 30, priceVnd: 280000 }],
};
const row = { ref: "a", name: "Serum A", ml: 30, priceVnd: 280000, ingredients: null };
const pair = [row, { ...row, ref: "b", name: "Serum B", priceVnd: 290000 }];
const picks = [1, 2].map((i) => ({
  ref: "O" + i,
  trackChoiceId: "t" + i,
  returnChoiceId: "e" + i,
}));
const order = { ...next, checkedAt, expiresAt };
const track = {
  ...order,
  kind: "tracking",
  ref: "O1",
  choices: picks,
  status: "SHIPPING",
  shipments: [],
};
const line = {
  position: 1,
  productName: "Serum A",
  variantName: null,
  availableReturnQuantity: 0,
  isEligible: false,
  ineligibleReason: "ORDER_NOT_DELIVERED",
  allowedRules: [],
};
const cite = {
  sourceId: "faq-" + "a".repeat(64),
  sectionId: "b".repeat(64),
  version: "c".repeat(64),
  updatedAt: checkedAt,
  title: "Đổi trả",
  headingPath: ["Đổi trả"],
  text: "Giữ nguyên niêm phong.",
  url: "/faq",
};
const policy = {
  ...base,
  kind: "policy",
  text: cite.text,
  abstain: false,
  claims: [{ text: cite.text, citationIndexes: [0] }],
  citations: [cite],
};
const draftId = "aaaaaaaa-1111-4111-8111-000000000000";
const draft = {
  ...next,
  kind: "draft_wishlist",
  draftId,
  expiresAt,
  displayName: "Serum B",
  confirmLabel: "Xác nhận lưu",
  cancelLabel: "Hủy",
};
const saved = { kind: "saved", draftId, confirmedAt: checkedAt };
const cancelled = { kind: "cancelled", draftId, cancelledAt: checkedAt };
const pending = { requestId: "r", kind: "processing" };
const message = { ...turn, message: "Đổi trả thế nào?" };
const chosen = { ...turn, choiceId: "t1" };
const selection = { ref: "O1", operation: "tracking", choiceId: "t1" };
const eligible = { ...order, kind: "eligibility", choices: picks, ref: "O1", items: [line] };
const stock = {
  ...base,
  kind: "stock",
  ref: "b",
  name: "Serum B",
  ml: 30,
  priceVnd: 290000,
  city: "Đà Nẵng",
  status: "in_stock",
  checkedAt,
  text: "Còn hàng.",
};
const results = {
  ...base,
  kind: "results",
  cards: [
    card,
    {
      ...card,
      ref: "b",
      slug: "serum-b",
      name: "Serum B",
      variants: [
        { ml: 15, priceVnd: 160000 },
        { ml: 30, priceVnd: 290000 },
      ],
    },
  ],
};
const clarify = {
  ...base,
  kind: "clarify",
  field: "ml",
  choices: [
    { id: "v15", label: "15 ml" },
    { id: "v30", label: "30 ml" },
  ],
};
const comparison = { ...base, kind: "comparison", rows: pair };
const orders = {
  ...order,
  kind: "orders",
  orders: picks.map((p) => ({ ...p, status: "SHIPPING", createdAt: checkedAt })),
};
const pub = (data: unknown, body: unknown = message, status = 200) => ({
  path: "public/chat",
  body,
  data,
  status,
});
const read = (data: unknown, body: unknown = message, pick?: unknown, status = 200) => ({
  path: "chat",
  body,
  data,
  status,
  pick,
});
const wish = (data: unknown, body = message, status = 200) => ({
  path: "wishlist/chat",
  body,
  data,
  status,
});
const button = (path: string, data: unknown, status = 200) => ({
  path,
  data,
  status,
  body: { draftId },
});
export const samples = {
  multiple: pub({
    ...comparison,
    rows: [15, 30].flatMap((ml) => [
      { ...row, ml },
      { ...row, ml, name: "Serum C", ref: "c", priceVnd: 300000 },
    ]),
  }),
  staleEmpty: pub({ ...results, cards: [], choices: [{ id: "c", label: "So sánh" }] }),
  staleSingle: pub({ ...results, cards: [card], choices: [{ id: "c", label: "So sánh" }] }),
  duplicateRef: pub({ ...results, cards: [card, card] }),
  noPrices: pub({ ...results, cards: [{ ...card, variants: [] }] }),
  results: pub(results),
  empty: pub({ ...results, cards: [] }),
  single: pub({ ...results, cards: [card] }),
  comparison: pub(comparison),
  clarify: pub(clarify),
  reset: pub({
    ...base,
    kind: "clarify",
    field: "product",
    threadId: "other",
    version: 1,
    reset: true,
  }),
  stock: pub(stock),
  unknown: pub({
    ...base,
    kind: "unknown",
    reason: "UNVERIFIED",
    destination: "PRODUCT",
    slug: "serum-b",
  }),
  decline: pub({ ...base, kind: "decline", reason: "UNSUPPORTED", destination: "SEARCH" }),
  policy: pub(policy),
  help: pub(
    { ...base, kind: "navigation", action: "open_help", text: "Bạn có thể mở Trợ giúp." },
    { ...turn, message: "Mở trợ giúp" },
  ),
  pending: pub(pending, message, 202),
  odd: pub({ ...comparison, rows: [row] }),
  swapped: pub({ ...comparison, rows: [...pair, ...pair.slice().reverse()] }),
  slug: pub({ ...results, cards: [{ ...card, slug: "../cart" }] }),
  outside: pub({ ...policy, citations: [{ ...cite, url: "//bad" }] }),
  index: pub({ ...policy, claims: [{ text: cite.text, citationIndexes: [1] }] }),
  extra: pub({ ...results, userId: "X" }),
  version: pub({ ...results, version: 9 }),
  wrongId: pub({ ...results, requestId: "x" }),
  expired: pub({ ...results, expiresAt: checkedAt }),
  mixed: pub(results, { ...message, choiceId: "c" }),
  wrongHTTP: pub(pending),
  wrongKind: pub(order),
  orders: read(orders),
  tracking: read(track, chosen, selection),
  eligibility: read(
    eligible,
    { ...chosen, choiceId: "e1" },
    { ...selection, choiceId: "e1", operation: "eligibility" },
  ),
  orderClarify: read({ ...order, kind: "clarify" }),
  orderDecline: read({ ...order, kind: "decline" }),
  orderPending: read(pending, message, undefined, 202),
  unverified: read({ ...order, kind: "unverified", operation: "tracking" }, chosen, selection),
  wrongRef: read({ ...track, ref: "O2" }, chosen, selection),
  wrongOperation: read(eligible, chosen, selection),
  wrongChoice: read(track, { ...chosen, choiceId: "e1" }, selection),
  wrongSource: read({ ...order, kind: "unverified", operation: "eligibility" }, chosen, selection),
  nested: read({ ...track, shipments: [{ position: 1 }] }, chosen, selection),
  ready: wish({ ...next, kind: "ready", version: 8 }, { ...turn, message: openWish }),
  draft: wish(draft),
  wishClarify: wish({ ...next, kind: "clarify" }),
  wishDecline: wish({ ...next, kind: "decline" }),
  wishPending: wish(pending, message, 202),
  wrongReady: wish({ ...next, kind: "ready" }),
  wrongThread: wish({ ...draft, threadId: "x" }),
  wrongDraftTTL: wish({ ...draft, expiresAt: "2031-01-01T00:05:01.000Z" }),
  uppercase: wish({ ...draft, draftId: draftId.toUpperCase() }),
  saved: button("confirm", saved),
  cancelled: button("cancel", cancelled),
  wrongButton: button("confirm", cancelled),
  opposite: button("cancel", saved),
  wrongDraft: button("confirm", { ...saved, draftId: "bbbbbbbb-1111-4111-8111-000000000000" }),
  bad202: button("cancel", pending, 202),
};
