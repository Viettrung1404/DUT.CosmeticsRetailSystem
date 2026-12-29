import { z } from "zod";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const requestSchema = z
  .strictObject({
    requestId: id,
    threadId: id.optional(),
    version: z.number().int().positive().optional(),
    // HTML maxLength counts UTF-16 code units, including both halves of a surrogate pair.
    message: z
      .string()
      .regex(/\S/)
      .refine((value) => value.length <= 1000)
      .optional(),
    choiceId: id.optional(),
  })
  .refine(
    (v) =>
      !!v.message !== !!v.choiceId && !!v.version === !!v.threadId && (!v.choiceId || !!v.threadId),
  );
const shared = {
  requestId: id,
  threadId: id,
  version: z.number().int().positive(),
  mode: z.enum(["test", "live"]),
  text: z.string(),
  expiresAt: z.iso.datetime(),
  choices: z.array(z.strictObject({ id, label: z.string() })),
};
const product = { ref: id, name: z.string() };
const slug = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const size = { ml: z.number().positive(), priceVnd: z.number().nonnegative() };
const stock = {
  ...product,
  ...size,
  priceVnd: size.priceVnd.nullable(),
  city: z.string(),
  overBudget: z.boolean().optional(),
};
const fallback = {
  reason: z.string(),
  destination: z.enum(["PRODUCT", "SEARCH"]),
  slug: slug.optional(),
};
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const plain = z
  .string()
  .trim()
  .min(1)
  .regex(/^(?!.*https?:\/\/)/i);
const citation = z
  .strictObject({
    sourceId: z.string().regex(/^(?:faq|page)-[a-f0-9]{64}$/),
    sectionId: digest,
    version: digest,
    updatedAt: z.iso.datetime(),
    title: plain,
    headingPath: z.array(plain).min(1),
    text: plain,
    url: z.enum(["/faq", "/chinh-sach-doi-tra", "/chinh-sach-giao-hang", "/chinh-sach-bao-mat"]),
  })
  .refine(
    (c) => c.headingPath[0] === c.title && c.sourceId.startsWith("faq-") === (c.url === "/faq"),
  );
const policy = z
  .strictObject({
    ...shared,
    kind: z.literal("policy"),
    abstain: z.boolean(),
    action: z.literal("open_help").optional(),
    claims: z
      .array(
        z.strictObject({ text: plain, citationIndexes: z.tuple([z.number().int().nonnegative()]) }),
      )
      .max(3),
    citations: z.array(citation).max(3),
  })
  .refine((r) =>
    r.abstain
      ? r.action === "open_help" &&
        !r.claims.length &&
        !r.citations.length &&
        r.text === "Mình chưa xác minh được thông tin này. Bạn có thể mở Trợ giúp."
      : !r.action &&
        r.claims.length > 0 &&
        r.citations.length === r.claims.length &&
        r.claims.every((c, i) => c.citationIndexes[0] === i && r.citations[i]?.text === c.text) &&
        r.text === r.claims.map((c) => c.text).join("\n"),
  );
const blogCitation = z
  .strictObject({
    sourceId: z.string().regex(/^blog-[a-f0-9]{64}$/),
    version: digest,
    sectionId: digest,
    updatedAt: z.iso.datetime(),
    title: plain,
    headingPath: z.array(plain).min(1),
    text: plain,
    url: z
      .string()
      .max(261)
      .regex(/^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/),
  })
  .refine((c) => c.headingPath[0] === c.title);
const knowledge = z
  .strictObject({
    ...shared,
    kind: z.literal("knowledge"),
    intro: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    partial: z.boolean(),
    claims: z
      .array(
        z.strictObject({ text: plain, citationIndexes: z.tuple([z.number().int().nonnegative()]) }),
      )
      .min(1)
      .max(3),
    citations: z
      .array(z.union([citation, blogCitation]))
      .min(1)
      .max(3),
    cards: z
      .array(
        z.strictObject({
          ...product,
          minPriceVnd: z.number().int().positive().optional(),
          slug: slug.refine((s) => !Object.hasOwn(Object.prototype, s)),
        }),
      )
      .max(3),
  })
  .refine(
    (r) =>
      r.claims.length === r.citations.length &&
      r.claims.every((c, i) => c.citationIndexes[0] === i && c.text === r.citations[i]?.text) &&
      (!r.intro || r.citations.every((c) => c.url.startsWith("/blog/"))) &&
      r.text ===
        [
          [
            "",
            "Bạn có thể tham khảo hướng dẫn sau từ GlowUp.",
            "Mình tìm được hướng dẫn này trên blog GlowUp.",
          ][r.intro],
          ...r.claims.map((c) => c.text),
          r.partial ? "Mình chưa xác minh được phần còn lại. Bạn có thể hỏi riêng phần đó." : "",
        ]
          .filter(Boolean)
          .join("\n"),
  );
export const responseSchema = z
  .discriminatedUnion("kind", [
    policy,
    knowledge,
    z.strictObject({
      ...shared,
      kind: z.literal("advisor"),
      action: z.enum([
        "search_products",
        "get_product_details",
        "get_product_variants",
        "recommend_products",
        "compare_products",
        "check_stock",
        "refine_search",
        "clarify",
      ]),
      filters: z.array(z.string()),
      stock: z
        .strictObject({
          city: z.string(),
          checkedAt: z.iso.datetime(),
          status: z.enum(["in_stock", "out_of_stock", "unknown"]),
        })
        .optional(),
      cards: z
        .array(
          z.strictObject({
            ...product,
            slug,
            brand: z.string(),
            image: z.string().url().startsWith("https://").optional(),
            reason: z.string(),
            ingredients: z.array(z.string()).optional(),
            how: z.string().optional(),
            about: z.string().optional(),
            variants: z
              .array(
                z.strictObject({
                  ml: size.ml.optional(),
                  label: z.string(),
                  priceVnd: size.priceVnd,
                  attributes: z.array(z.strictObject({ name: z.string(), value: z.string() })),
                }),
              )
              .min(1),
          }),
        )
        .max(3),
    }),
    z.strictObject({
      ...shared,
      kind: z.literal("navigation"),
      action: z.enum(["open_help", "open_cart", "open_order_tracking"]),
    }),
    z.strictObject({ kind: z.literal("processing"), requestId: id }),
    z.strictObject({
      ...shared,
      kind: z.literal("results"),
      cards: z.array(z.strictObject({ ...product, slug, variants: z.array(z.strictObject(size)) })),
    }),
    z.strictObject({
      ...shared,
      kind: z.literal("comparison"),
      rows: z.array(
        z.strictObject({
          ...product,
          ...size,
          ingredients: z.array(z.string()).nullable(),
          overBudget: z.boolean().optional(),
        }),
      ),
    }),
    z.strictObject({
      ...shared,
      kind: z.literal("clarify"),
      field: z.enum(["product", "city", "ml", "variant"]),
      reset: z.boolean().optional(),
    }),
    z.strictObject({
      ...shared,
      kind: z.literal("stock"),
      ...stock,
      status: z.enum(["in_stock", "out_of_stock"]),
      checkedAt: z.iso.datetime(),
    }),
    z.strictObject({
      ...shared,
      kind: z.literal("unknown"),
      ...fallback,
      ...z.object(stock).partial().shape,
    }),
    z.strictObject({ ...shared, kind: z.literal("decline"), ...fallback }),
  ])
  .refine((reply) => !("destination" in reply) || reply.destination !== "PRODUCT" || !!reply.slug);
export type ChatRequest = z.infer<typeof requestSchema>;
export type Reply = Exclude<z.infer<typeof responseSchema>, { kind: "processing" }>;

export function matchesTurn(input: ChatRequest, result: z.infer<typeof responseSchema>) {
  if (result.requestId !== input.requestId) return false;
  if (result.kind === "processing") return true;
  if (result.kind === "knowledge" || result.kind === "policy" || result.kind === "navigation") {
    if (!input.message) return false;
    const s = input.message
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/đ/g, "d")
      .replace(/\s+/g, " ")
      .trim();
    const tracking =
      /^(?:cho (?:minh|toi) )?mo (?:trang |bieu mau )?(?:tra|tra cuu|theo doi) don\b/.test(s);
    const cart =
      /^(?:(?:mo|xem) (?:trang )?gio|(?:them|cho)\b.*\bvao gio)(?: hang)?(?: cua (?:toi|minh))?(?: nhe)?[.!?]?$/.test(
        s,
      );
    const help = /^(?:mo |xem )?(?:trung tam )?tro giup[.!?]?$/.test(s);
    // A number in a verified product name is not an order reference.
    // Match the whole public clause, including its FAQ, before exempting any digits.
    const publicRefund = () => {
      if (
        result.kind !== "knowledge" ||
        result.partial ||
        result.cards.length !== 1 || !result.cards[0] ||
        result.citations.length !== 1 ||
        result.citations[0]?.url !== "/faq" ||
        !/hoàn tiền|tiền hoàn/iu.test(result.citations[0].title)
      )
        return false;
      const part = /^(?:cho xem|xem|tim) ([^#,;]+)[,;]\s*tien hoi huy don bao lau (?:duoc |thi )?hoan tien[?!. ]*$/.exec(s)?.[1];
      if (!part || part.split(" ").length < 4 || /\bdon\b/.test(part)) return false;
      const title = result.cards[0].name.toLowerCase().normalize("NFD")
        .replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
      return title === part || title.endsWith(" " + part);
    };
    // "Bên mình" can address the shop. Only remove this greeting for
    // a verified public pickup FAQ, retaining all order identifiers.
    const ownership = result.kind === "policy" && !result.abstain &&
      result.citations.length === 1 && result.citations[0]?.url === "/faq" &&
      /showroom|cửa hàng/iu.test(result.citations[0].title) &&
      /\b(lay|nhan) (?:hang )?(tai|o) (?:cua hang|showroom)\b/.test(s)
        ? s.replace(/^ben minh (?:co |cho |(?=nhan don (?:online|tren web) ))/, "")
        : s;
    const personal =
      /\bdon\b(?! gian\b)/.test(s) &&
      !publicRefund() &&
      !(result.kind === "knowledge" && result.cards.length === 1 && result.citations.length === 1 &&
        result.citations[0]?.url === "/faq" && /đồng kiểm/iu.test(result.citations[0].text) &&
        /^bao gia [a-z .'-]+[,;]\s*(?:cho (?:minh|em|toi) hoi )?don cod co duoc kiem hang khi nhan khong[?!. ]*$/.test(s)
        && !/\bdon\b/.test(s.split(/[,;]/)[0] ?? "")) &&
      /\b(minh|toi|vua mua|vua dat|da dat|cua em|da mua|cua ban|cua anh|cua chi)\b|#|\d/.test(ownership);
    if (result.kind === "navigation") {
      if (tracking) {
        if (
          result.action !== "open_order_tracking" ||
          result.text !== "Bạn có thể mở biểu mẫu tra đơn công khai."
        )
          return false;
      } else if (cart) {
        if (
          result.action !== "open_cart" ||
          result.text !== "Bạn có thể mở giỏ hàng. Mình chưa thêm sản phẩm nào."
        )
          return false;
      } else if (
        result.action !== "open_help" ||
        !(help || personal) ||
        result.text !==
          (help
            ? "Bạn có thể mở Trợ giúp."
            : "Mình chưa xác minh được thông tin đơn riêng. Bạn có thể mở Trợ giúp.")
      )
        return false;
    } else if (tracking || cart || help || personal) return false;
  }
  if (result.kind === "clarify" && result.reset) {
    return (
      !!input.threadId &&
      result.threadId !== input.threadId &&
      result.version === 1 &&
      result.field === "product" &&
      result.choices.length === 0
    );
  }
  return (
    result.version === (input.version ?? 0) + 1 &&
    (!input.threadId || result.threadId === input.threadId)
  );
}
