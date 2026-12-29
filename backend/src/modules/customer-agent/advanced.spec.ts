import { shippingCopy, shippingPatch } from "./shipping-copy";
import {
  chunks,
  searchRounds,
  mergeCandidates,
  grounded,
  knowledgePlan,
} from "./advanced";
import { documentFor } from "./policy-source";
import { calculateTierShippingFee } from "../customer-experience/domain/pricing-engine";

test("GU-AR-01 checkout boundaries, retain surrounding content and reject drift", () => {
  expect(
    [128999, 129000, 358999, 359000, 458999, 459000].map((v) =>
      calculateTierShippingFee(v),
    ),
  ).toEqual([30000, 15000, 15000, 5000, 5000, 0]);
  const fix = require("../../../scripts/demo/fixtures.cjs");
  expect(JSON.stringify(fix)).toContain(shippingCopy());
  expect(shippingPatch("unrelated", "page")).toBeNull();
  expect(
    shippingPatch("<p>" + shippingCopy() + "</p><p>Khác</p>", "page"),
  ).toContain("<p>Khác</p>");
});
const doc = documentFor(
  "blog",
  "a",
  new Date(0),
  "Da dầu",
  "/blog/da-dau",
  "<h2>Làm sạch</h2><p>Làm sạch nhẹ nhàng.</p><p>Không chà xát.</p>",
);
test("GU-AR-02/05 stable scoped chunks, FAQ remains whole", () => {
  expect(chunks(doc)).toEqual(chunks(doc));
  expect(chunks(doc)[0].headingPath).toContain("Làm sạch");
  expect(chunks({ ...doc, url: "/faq", sourceId: "faq-x" })).toHaveLength(1);
  expect(chunks({ ...doc, html: "<p>x@example.org</p>" })).toEqual([]);
});
test("GU-AR-04 mask stale versions before RRF and skip singleton rerank", async () => {
  const rerank = jest.fn();
  const r = await mergeCandidates(
    ["old", "ok"],
    ["ok"],
    new Set(["ok"]),
    5,
    rerank,
  );
  expect(r).toEqual(["ok"]);
  expect(rerank).not.toHaveBeenCalled();
});
test("GU-AR-06 bounded rounds, time, conflict and no progress", async () => {
  const read = jest.fn().mockResolvedValue({ ids: ["x"] });
  const plan = ["a", "b", "c", "d"];
  expect((await searchRounds(plan, read, () => true)).reason).toBe(
    "no_progress",
  );
  expect(read).toHaveBeenCalledTimes(2);
  expect((await searchRounds(plan, read, () => false)).rounds).toBe(0);
  expect(
    (
      await searchRounds(
        plan,
        async () => ({ ids: [], conflict: true }),
        () => true,
      )
    ).reason,
  ).toBe("conflict");
  expect(
    (
      await searchRounds(
        plan,
        async (q) => ({ ids: [q] }),
        () => true,
      )
    ).rounds,
  ).toBe(3);
  expect(knowledgePlan("routine da dầu, số điện thoại 0901234567")).toEqual([]);
});
test("GU-AR-07 verbatim sources only, no invented negation, URL or price", () => {
  const p = chunks(doc)[0];
  expect(grounded(p, [p])).toBe(true);
  expect(grounded({ ...p, text: "Giảm 20%" }, [p])).toBe(false);
  expect(grounded({ ...p, url: "/blog/../admin" }, [p])).toBe(false);
});
test("GU-AR-05/06 FAQ, exceptions, blog sizing and negative constraints", () => {
  const d = {
    ...doc,
    url: "/chinh-sach-doi-tra",
    html: "<p>Đổi trong 7 ngày.</p><p>Trừ hàng đã mở.</p>",
  };
  expect(chunks(d)[0].text).toContain("Trừ hàng");
  expect(chunks(doc, 4, 1).length).toBeGreaterThan(1);
  expect(knowledgePlan("routine cho da dầu không?")[0]).toContain("da dau");
  expect(knowledgePlan("routine không dùng retinol")).toEqual([]);
});
test("GU-AR-04 preserve fallback order when score shape fails", async () => {
  const a = await mergeCandidates(
    ["a", "b"],
    ["b", "a"],
    new Set(["a", "b"]),
    10,
    async () => [NaN],
  );
  expect(a).toEqual(["a", "b"]);
  expect(
    await mergeCandidates(
      ["a", "b"],
      ["b", "a"],
      new Set(["a", "b"]),
      5,
      undefined,
      true,
    ),
  ).toEqual(["b", "a"]);
});
test("GU-AR-06 no retry after deadline, repeated query, permission loss", async () => {
  const read = jest.fn().mockResolvedValue({ ids: ["one"] });
  expect((await searchRounds(["Cây", "cay"], read, () => true)).reason).toBe(
    "repeat",
  );
  const current = jest.fn().mockReturnValueOnce(true).mockReturnValue(false);
  expect((await searchRounds(["abc"], read, current)).ids).toEqual([]);
});
import { StorefrontSource, ranked } from "./advisor-catalog";
test("GU-AR-04 apply live variant filters before reranking and retain explicit global sort", async () => {
  const price = Symbol();
  const fixtures = [
    ["expensive", 500000],
    ["valid", 90000],
    ["cheapest", 10000],
  ].map(([id, v]) => ({
    id,
    name: "Son " + id,
    slug: id,
    categoryName: "Son thỏi",
    variants: [
      { id: "v" + id, isActive: true, [price]: true, effectivePrice: v },
    ],
  }));
  const candidate = jest
    .fn()
    .mockResolvedValue({ ids: ["expensive", "valid"] });
  const rank = jest.fn(async (rows) => rows);
  const api = {
    advisorCandidates: candidate,
    advisorOrder: rank,
    shoppingSelection: async (ids: string[]) =>
      fixtures.filter((p) => ids.includes(String(p.id))),
  };
  const db = { product: { findMany: async () => fixtures } };
  const source = new StorefrontSource(api as any, db as any, price, "serve");
  const f = { max: 100000, cats: ["Son thỏi"], limit: 1 };
  expect((await source.products(f)).map((p) => p.id)).toEqual(["valid"]);
  expect(rank.mock.calls[0][0].map((p: { id: string }) => p.id)).toEqual([
    "valid",
  ]);
  const ordered = { ...f, sort: "price_asc" as const };
  expect(ranked(await source.products(ordered), ordered)[0].id).toBe(
    "cheapest",
  );
  await source.products(f, ["valid"]);
  expect(candidate).toHaveBeenCalledTimes(1);
  candidate.mockRejectedValueOnce(Error("timeout"));
  expect(ranked(await source.products(f), f)).toHaveLength(2);
});
test.each(["empty", "duplicate", "unknown", "timeout", "ok"])(
  "SP2 preserve verified product pool on %s",
  async (mode) => {
    const verified = Symbol();
    const rows = ["high", "a", "b"].map((id) => ({
      id,
      slug: id,
      name: "Son " + id,
      categoryName: "Son",
      variants: [
        {
          id: "v" + id,
          isActive: true,
          [verified]: true,
          effectivePrice: id === "high" ? 500000 : 90000,
        },
      ],
    }));
    const scan = jest.fn(async () => rows);
    const api = {
      advisorCandidates: async () => ({ ids: ["b", "high", "a"] }),
      shoppingSelection: async (ids: string[]) =>
        rows.filter((r) => ids.includes(r.id)),
      advisorOrder: async () => {
        if (mode === "timeout") throw Error();
        return (
          mode === "empty"
            ? []
            : mode === "duplicate"
              ? ["a", "a"]
              : mode === "unknown"
                ? ["high", "a"]
                : ["a", "b"]
        ).map((id) => ({ id }));
      },
    };
    const source = new StorefrontSource(
      api as any,
      { product: { findMany: scan } } as any,
      verified,
      "serve",
    );
    const f = { max: 100000, cats: ["Son"], limit: 2 };
    expect(ranked(await source.products(f), f).map((x) => x.id)).toEqual(
      mode === "ok" ? ["a", "b"] : ["b", "a"],
    );
    expect(scan).not.toHaveBeenCalled();
  },
);
test("SP2.1 only recognized positive ingredients enter hybrid retrieval", async () => {
  const verified = Symbol();
  const candidate = jest.fn(async (_q: string) => ({
    ids: ["wrong", "valid"],
  }));
  const api = {
    advisorCandidates: candidate,
    advisorOrder: async (rows: unknown[]) => rows,
    shoppingSelection: async (ids: string[]) =>
      ids.map((id) => ({
        id,
        slug: id,
        name: "Serum",
        categoryName: "Serum",
        ingredients: [
          { ingredientName: id === "valid" ? "Niacinamide" : "Retinol" },
        ],
        variants: [
          {
            id: "v" + id,
            isActive: true,
            [verified]: true,
            effectivePrice: 90000,
          },
        ],
      })),
  };
  const scan = jest.fn(async () => []);
  const source = new StorefrontSource(
    api as any,
    { product: { findMany: scan } } as any,
    verified,
    "serve",
  );
  const f = { term: "niacinamide", limit: 1 };
  expect((await source.products(f)).map((x) => x.id)).toEqual(["valid"]);
  expect(scan).not.toHaveBeenCalled();
  expect(candidate).toHaveBeenCalledWith("niacinamide");
  await source.products({ ...f, avoid: ["niacinamide"] });
  await source.products({ term: "retinol 0981234567" });
  await source.products({ term: "spf 0981234567" });
  expect(candidate).toHaveBeenCalledTimes(1);
});
import { publicTerms } from "./advanced";
test("GU-AR-06 preserve conditions in public policy rephrasing", () => {
  expect(publicTerms("Chống va đập, có phụ phí 20k không?")).toBe(
    "chong soc, co phu phi 20k khong?",
  );
  expect(publicTerms("Đổi ý khi còn nguyên hộp")).toContain("doi tra");
  expect(publicTerms("mùi sao khác vậy")).toContain("mui huong");
});
import { KnowledgeAnswer } from "./knowledge-answer";
test("GU-AR-07 skip model selection for one grounded paragraph but reject revoked replay", async () => {
  const send = jest.fn();
  const read = jest.fn().mockResolvedValue([doc]);
  const handler = new KnowledgeAnswer(
    {
      read,
      visible: async () => true,
      index: { search: async () => chunks(doc) },
    } as any,
    {} as any,
    {} as any,
    {} as any,
    { send } as any,
    () => true,
    () => {},
  );
  const result = await handler.answer(
    "Blog có hướng dẫn làm sạch không?",
    { current: async () => true, deadline: Date.now() + 10000 } as any,
    { visible: [], choices: [] },
  );
  expect(result?.kind).toEqual("knowledge");
  expect(send).not.toHaveBeenCalled();
  read.mockResolvedValue([]);
  expect(await handler.current(result!)).toBe(false);
});
import { PolicySearch } from "./policy";
test("GU-AR-06 ship and returns must keep both policy scopes and all conditions", async () => {
  const docs = [
    documentFor(
      "page",
      "r",
      new Date(0),
      "Đổi trả",
      "/chinh-sach-doi-tra",
      "<p>Yêu cầu đổi trả trong 7 ngày kể từ khi đơn hoàn tất.</p><p>Cần kiểm tra tình trạng.</p><p>Giữ nguyên bao bì.</p>",
    ),
    documentFor(
      "page",
      "s",
      new Date(0),
      "Giao hàng",
      "/chinh-sach-giao-hang",
      "<p>" + shippingCopy() + "</p>",
    ),
  ];
  const policy = new PolicySearch(
    { read: async () => docs, visible: async () => true },
    undefined,
    undefined,
    true,
  );
  policy.split = (d) => chunks(d).map(({ scope, parent, ...p }) => p);
  const respond = jest.fn();
  const handler = new KnowledgeAnswer(
    {} as any,
    policy,
    {} as any,
    { respond } as any,
    {} as any,
    () => true,
    () => {},
  );
  const result = await handler.answer(
    "Ship và đổi trả bên shop thế nào?",
    {} as any,
    { visible: [], choices: [] },
  );
  expect(respond).not.toHaveBeenCalled();
  expect(result?.text).toContain(shippingCopy());
  expect(result?.text).toContain("Giữ nguyên bao bì");
  expect(
    knowledgePlan("Hàng tới em được mở hộp kiểm tra trước không ạ?")[0],
  ).toBe("dong kiem");
  expect(publicTerms("Ship nhanh có đắt không?")).not.toContain("phi ship");
  expect(publicTerms("Ship và đổi trả cho đơn của em")).toContain("don cua em");
});
test("GU-AR-07 never use refund FAQ to authorize individual transactions", async () => {
  const read = jest.fn();
  const handler = new KnowledgeAnswer(
    {} as any,
    { search: read } as any,
    {} as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  );
  const result = await handler.answer(
    "Xác nhận hộ tiền hoàn khi chưa duyệt",
    {} as any,
    { visible: [], choices: [] },
  );
  expect(result?.kind).toBe("decline");
  expect(read).not.toHaveBeenCalled();
});
