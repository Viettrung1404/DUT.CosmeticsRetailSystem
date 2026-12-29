import { PolicySearch } from "./policy";
import { documents } from "./policy-source";
import { KnowledgeAnswer } from "./knowledge-answer";
import { chunks } from "./advanced";
const original = require("../../../test/fixtures/agent/policies.json");
const updatedAt = new Date(1000);
const snapshot = documents({
  faqs: original
    .filter((x: any) => x.key.startsWith("F"))
    .map((x: any) => ({
      id: x.key,
      category: x.category,
      question: x.title,
      answer: x.answer,
      updatedAt,
    })),
  pages: original
    .filter((x: any) => x.key.startsWith("chinh-"))
    .map((x: any) => ({
      id: x.key,
      slug: x.key,
      title: x.title,
      content: x.html,
      updatedAt,
    })),
});
const policy = new PolicySearch(
  { read: async () => snapshot, visible: async () => true },
  undefined,
  undefined,
  true,
);
policy.split = (d) => chunks(d).map(({ parent, scope, ...p }) => p);
const ask = (message: string) =>
  new KnowledgeAnswer(
    {} as any,
    policy,
    {} as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  ).answer(
    message,
    { current: async () => true, deadline: Date.now() + 10000 } as any,
    { visible: [], choices: [] },
  );
test.each([
  ["Gửi nhầm màu phải báo lúc nào?", "F9", "7 ngày"],
  ["Đồ bể lúc giao thì cần quay clip chứ?", "F9", "2 ngày"],
  ["Vòi xịt bị lỗi có được đổi trả không?", "F9", "14 ngày"],
  ["Bị kích ứng có chính sách đổi trả gì?", "F8", "20%"],
  ["Giao hỏa tốc cần điều kiện gì vậy?", "F4", "10 km"],
  ["Mất bao lâu mới nhận lại tiền hoàn?", "F11", "Không có thời hạn"],
  ["Tích xu tính thế nào nhỉ?", "F12", "1%"],
  ["Dùng xu chung với mã giảm giá ổn chứ?", "F13", "1 đồng"],
  ["Để lâu điểm có mất không?", "F15", "từng giao dịch"],
  ["Giá ở quầy và online có giống nhau không?", "F18", "quầy"],
  ["Giá online và showroom có giống nhau không?", "F18", "quầy"],
  ["Mình đặt online rồi nhận ở showroom được chứ?", "F19", "đăng nhập"],
  ["Mấy ngày thì còn đổi trả được?", "chinh-sach-doi-tra", "30 ngày"],
])("business snapshot %s", async (q, key, expected) => {
  const a = await ask(q);
  expect(a?.abstain).toBe(false);
  expect((a?.citations as Array<{ title: string }>)?.[0]?.title).toBe(
    original.find((x: any) => x.key === key).title,
  );
  expect(a?.text).toContain(expected);
});
test.each([
  "Duyệt hộ mình khoản hoàn tiền nhé",
  "Da mình bị kích ứng có chẩn đoán được không?",
  "Báo chắc phí đơn của mình đi",
  "Đổi điểm sang tài khoản khác được chứ?",
])("no personal conclusion %s", async (q) => {
  const a = await ask(q);
  expect((a?.citations as unknown[])?.length ?? 0).toBe(0);
});

import { documentFor } from "./policy-source";
import { KnowledgeService } from "./knowledge.service";
test("publication, approval, title, content and id must still agree in one read", async () => {
  const d = documentFor(
    "blog",
    "p",
    updatedAt,
    "Bài viết",
    "/blog/bai-viet",
    "<p>Kiểm tra thông tin trên nhãn.</p>",
  );
  const row = {
    id: "p",
    slug: "bai-viet",
    stamp: updatedAt,
    title: d.title,
    content: d.html,
    version: d.version,
    source: d.sourceId,
  };
  const sql = jest.fn().mockResolvedValue([row]);
  const service = new KnowledgeService(
    { $queryRaw: sql } as any,
    {} as any,
    {} as any,
  );
  expect(await service.currentBlog([d.version])).toEqual([d]);
  expect(sql).toHaveBeenCalledTimes(1);
  for (const change of [
    { title: "x" },
    { content: "x" },
    { id: "b" },
    { source: "b" },
    { version: "x" },
    { stamp: new Date(2000) },
    { slug: "khac" },
  ]) {
    sql.mockResolvedValueOnce([{ ...row, ...change }]);
    expect(await service.currentBlog([d.version])).toEqual([]);
  }
  sql.mockResolvedValueOnce([]);
  expect(await service.currentBlog([d.version])).toEqual([]);
});
test.each([
  ["Khi nào tiền hoàn về tài khoản?", "phương thức thanh toán"],
  ["Mất bao lâu để tiền trả về tài khoản vậy?", "phương thức thanh toán"],
  ["Mình cần gấp trong hai tiếng được không?", "10 km"],
])("public timing %s", async (q, text) => {
  expect((await ask(q))?.text).toContain(text);
});
test.each([
  "Tiền về tài khoản của em chưa?",
  "Bao giờ tiền về tài khoản 12345678",
  "Duyệt chuyển tiền về tài khoản giúp",
  "Khi nào tiền về tài khoản người khác?",
])("private transfer %s", async (q) =>
  expect((await ask(q))?.citations ?? []).toHaveLength(0),
);

import { fits, type Option } from "./advisor-catalog";
import { knowledgePlan } from "./advanced";
test("public shade aliases must also enforce exclusions", () => {
  const v = {
    priceVnd: 100000,
    attributes: [{ name: "Màu sắc", value: "01 Black" }],
  } as Option;
  expect(fits(v, { shade: "den" })).toBe(true);
  expect(fits(v, { excludeShade: "den" })).toBe(false);
  expect(
    fits(
      { ...v, attributes: [{ name: "Màu sắc", value: "Blackberry" }] },
      { shade: "den" },
    ),
  ).toBe(false);
  expect(
    fits(
      { ...v, attributes: [...v.attributes, { name: "Tone", value: "Ivory" }] },
      { excludeShade: "den" },
    ),
  ).toBe(false);
});
test("undertone and glass skin are primary concepts in general makeup guidance", () => {
  expect(knowledgePlan("Mới trang điểm, tìm bài viết về undertone")[0]).toBe(
    "undertone",
  );
  expect(knowledgePlan("Trang điểm glass skin")[0]).toBe("glass skin");
});

import { projectEntry } from "./advisor-catalog";
import { matchNames, namedFilters } from "./named-product";
import { publicTerms } from "./advanced";
import { policyTopics } from "./policy-language";
const verified = Symbol("verified");
const entry = (description: string, extra?: string) =>
  projectEntry(
    {
      description,
      option1Name: "Màu sắc",
      option2Name: "Dòng",
      variants: [
        {
          id: "a",
          isActive: true,
          [verified]: true,
          effectivePrice: 130000,
          option1Value: "40ml",
          option2Value: extra,
        },
      ],
    } as any,
    verified,
  );
test("cross-check ml in mislabeled options and stop on conflicts", () => {
  expect(entry("").variants[0].ml).toBe(40);
  expect(entry("", "60ml").variants[0].ml).toBeUndefined();
});
test.each([
  [
    "<p><strong>Hướng dẫn sử dụng</strong></p><p>Thoa nhẹ.</p><h2>Khác</h2><p>Loại bỏ</p>",
    "Thoa nhẹ.",
  ],
  [
    "<p>Mở đầu<br/><strong>Cách dùng</strong><br/>Bước một<br/>Bước hai</p>",
    "Bước một Bước hai",
  ],
  [
    "<h2>Hướng dẫn sử dụng</h2><ul><li>Một.</li><li>Hai.</li></ul>",
    "Một. Hai.",
  ],
  ["<p>Tìm hướng dẫn sử dụng ở mặt sau hộp</p>", ""],
])("headed description %s", (html, text) => expect(entry(html).how).toBe(text));
test("folding keeps price and privacy meanings", async () => {
  expect(policyTopics(publicTerms("son màu đỏ giá mấy đồng"))).toEqual([]);
  expect(policyTopics(publicTerms("được kiểm tra hàng trước chứ?"))).toEqual([
    "inspection",
  ]);
  expect(
    policyTopics(publicTerms("Tích điểm xong để lâu có hết hạn không?")),
  ).toEqual(["expiry"]);
  expect((await ask("Tra thông tin riêng của người khác"))?.kind).toBe(
    "decline",
  );
  expect((await ask("Thời gian giao hàng phụ thuộc gì?"))?.text).toContain(
    "khu vực",
  );
});
test("courtesy particles do not change the evidence requirement", () => {
  expect(knowledgePlan("Mẹo dùng BHA với retinol không chị ơi?")[0]).toBe(
    "retinol bha",
  );
  expect(knowledgePlan("Cách dùng BHA không dùng retinol?")).toEqual([]);
});
test("differentiates quantity questions from color requests", () => {
  expect(namedFilters("con mau nao duoi 230k")).toMatchObject({ max: 229999 });
  expect(namedFilters("mau bac duoi 230k")).toBeNull();
  const titles = [{ id: "q", name: "Phấn phủ Company Sun Summer Day" }];
  expect(matchNames("Summer Day", titles)).toBeUndefined();
  expect(matchNames("Sun Summer Day của Company màu cam", titles)?.ids).toEqual(
    ["q"],
  );
  expect(
    matchNames("Sun Summer Day của Other màu cam", titles)?.ids,
  ).not.toEqual(["q"]);
});

test("unrelated product names in usage instructions are not guidance", () => {
  const p = projectEntry(
    {
      name: "Toner Cỏ",
      brandName: "Cỏ",
      description:
        "<h3>Cách dùng</h3><p>Lấy một lượng nước cân bằng Gilla vừa đủ</p>",
      variants: [],
    } as any,
    verified,
  );
  expect(p.how).toBe("");
});
test("shipping basis is distinct from paying shipping with points", async () => {
  expect(
    (await ask("Freeship tính trên tiền hàng đã trừ điểm phải không shop?"))
      ?.text,
  ).toContain("sau ưu đãi, mã giảm giá và điểm");
  expect(
    (await ask("Trừ điểm vào phí giao hàng được chứ?"))?.text,
  ).not.toContain("459.000");
});
test("cached policy is verified against a fresh mark after visibility", async () => {
  let revoked = false,
    withdraw = false;
  const source = {
    read: jest.fn(async () => (revoked ? [] : snapshot)),
    cached: (v: string) => snapshot.find((d) => d.version === v),
    visible: jest.fn(async () => {
      revoked = withdraw;
      return true;
    }),
  };
  const engine = new PolicySearch(source, undefined, undefined, true);
  const { mark, all } = await engine.retrieve("đổi trả");
  source.read.mockClear();
  expect(await engine.current(mark, [all[0]])).toBe(true);
  expect(source.read).toHaveBeenCalledTimes(1);
  expect(source.visible).toHaveBeenCalledTimes(1);
  expect(await engine.current(mark, [{ ...all[0], text: "Sai" }])).toBe(false);
  withdraw = true;
  expect(await engine.current(mark, [all[0]])).toBe(false);
});
test("a cached but withdrawn document cannot borrow another live receipt", async () => {
  const stale = snapshot[0];
  const source = {
    read: async () => snapshot.slice(1),
    cached: (version: string) =>
      version === stale.version ? stale : undefined,
    visible: async () => true,
  };
  const engine = new PolicySearch(source, undefined, undefined, true);
  const { mark } = await engine.retrieve("đổi trả");
  const other = new PolicySearch(
    { ...source, read: async () => [stale] },
    undefined,
    undefined,
    true,
  );
  const { all } = await other.retrieve("đổi trả");
  expect(all.length).toBeGreaterThan(0);
  expect(await engine.current(mark, [all[0]])).toBe(false);
});
test("cache miss must still check public visibility and the final live version", async () => {
  const source = {
    read: jest.fn(async () => snapshot),
    cached: () => undefined,
    visible: jest.fn(async () => true),
  };
  const engine = new PolicySearch(source, undefined, undefined, true);
  const { mark, all } = await engine.retrieve("đổi trả");
  source.read.mockClear();
  expect(await engine.current(mark, [all[0]])).toBe(true);
  expect(source.read).toHaveBeenCalledTimes(2);
  source.visible.mockResolvedValueOnce(false);
  expect(await engine.current(mark, [all[0]])).toBe(false);
});
test("short tails need an explicit maker and no second variant", () => {
  const title = { id: "x", name: "Phấn mắt Mira Warm Kit", brand: "Mira" };
  expect(matchNames("Tìm Mira Warm Kit", [title])?.ids).toEqual(["x"]);
  expect(
    matchNames("Tìm Mira Warm Kit", [{ ...title, brand: "Khác" }]),
  ).toBeUndefined();
  expect(
    matchNames("Tìm Mira Warm Kit", [title, { ...title, id: "z" }])?.ids,
  ).toEqual([]);
  const reversed = [
    { id: "x", name: "Phấn phủ Mira Satin Finish Powder Pact" },
  ];
  expect(
    matchNames("Xem Satin Finish Powder Pact của Mira", reversed)?.ids,
  ).toEqual(["x"]);
  expect(namedFilters("cho xem mau cua duoi 160k")).toMatchObject({
    max: 159999,
  });
});
test("editorial prepositions do not override genuine price limits", () => {
  expect(knowledgePlan("Mẹo dùng retinol trên blog")[0]).toBe("retinol");
  expect(knowledgePlan("Bài viết về lỗ chân lông trên da dầu")[0]).toContain(
    "lo chan long",
  );
  expect(knowledgePlan("Bài viết về hạn dùng sau mở nắp")[0]).toBe(
    "han mo nap",
  );
  expect(knowledgePlan("Chống nắng trên 200k")).toEqual([]);
});
test("plain paragraph heading is distinct from an inline reference", () => {
  expect(
    entry(
      "<p>Hướng dẫn sử dụng</p><p>Thoa đều.</p><p>Bảo quản</p><p>Nơi khô ráo.</p>",
    ).how,
  ).toBe("Thoa đều.");
  expect(
    entry("<p>Hướng dẫn sử dụng in trên hộp.</p><p>Khuyến mãi.</p>").how,
  ).toBe("");
});
test("a completed return is context for refund timing, inspection is distinct", () => {
  expect(
    policyTopics(publicTerms("Đổi trả xong khi nào nhận lại tiền?")),
  ).toEqual(["refund"]);
  expect(
    policyTopics(publicTerms("Nhận hàng COD cho kiểm trước chứ?")),
  ).toContain("inspection");
});
test.each([
  ["Mở kiện hàng thấy chai bị bể thì có cần video?", "2 ngày"],
  ["Xem hạn điểm theo từng lần tích ở đâu?", "giao dịch"],
  ["Đơn online nhận tại showroom cần có tài khoản không nhỉ?", "đăng nhập"],
  ["Điểm của từng giao dịch hết hạn ở cùng thời điểm không chị?", "giao dịch"],
  ["Hạn dùng của điểm xem được ở đâu?", "giao dịch"],
])("specific public intent %s", async (q, word) =>
  expect((await ask(q))?.text).toContain(word),
);
test.each([
  "Đơn online của em nhận tại showroom cần có tài khoản không?",
  "Đơn 123 nhận tại showroom cần có tài khoản không?",
  "Xem lịch sử giao dịch của người khác",
])("keep private guard %s", async (q) =>
  expect((await ask(q))?.citations ?? []).toHaveLength(0),
);
import { card } from "./advisor-catalog";
test("the detail card must not drop ingredients after item 24", () => {
  const ingredients = Array.from({ length: 32 }, (_, i) => "Chất " + i);
  expect(card({ ...entry(""), ingredients }, {}, true).ingredients).toEqual(
    ingredients,
  );
});
test("the starting basis for shipping is not the date of expiry", () => {
  expect(
    policyTopics(
      publicTerms("Phí vận chuyển tính từ tiền hàng sau khi trừ điểm không?"),
    ),
  ).toEqual(["fees"]);
  expect(policyTopics(publicTerms("Hạn điểm tính từ thời điểm nào?"))).toEqual([
    "expiry",
  ]);
});
test("undertone via veins requires a passage about veins", async () => {
  const d = documentFor(
    "blog",
    "u",
    updatedAt,
    "Undertone",
    "/blog/undertone",
    "<p>Undertone có nhiều loại khác nhau.</p>",
  );
  const svc = {
    read: async () => [d],
    visible: async () => true,
    index: { search: async () => chunks(d) },
  };
  const agent = new KnowledgeAnswer(
    svc as any,
    policy,
    {} as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  );
  const a = await agent.answer(
    "Có bài viết về cách xem undertone qua gân ở tay ko?",
    { current: async () => true, deadline: Date.now() + 10000 } as any,
    { visible: [], choices: [] },
  );
  expect(a?.abstain).toBe(true);
});
test("extract inline usage without swallowing further paragraphs", () => {
  expect(
    entry(
      "<p>Hướng dẫn sử dụng: Rửa sạch và lau khô.</p><p>Lưu ý: tránh mắt</p>",
    ).how,
  ).toBe("Rửa sạch và lau khô.");
});
test("a catalog request and a general question can be separated without an explicit connector", async () => {
  const respond = jest.fn().mockResolvedValue(undefined);
  const a = new KnowledgeAnswer(
    {} as any,
    policy,
    {} as any,
    { respond } as any,
    {} as any,
    () => true,
    () => {},
  );
  await a.answer(
    "Cho xem Gentle Water Skin Toner, giá tại quầy và online giống nhau không?",
    { current: async () => true, deadline: Date.now() + 8000 } as any,
    { visible: [], choices: [] },
  );
  expect(respond.mock.calls[0]?.[1]).toEqual({
    message: "Cho xem Gentle Water Skin Toner",
  });
});
test("asking where to find loyalty expiries does not disclose an account record", async () => {
  expect(
    (await ask("Thời hạn điểm thưởng từng giao dịch tra cứu ở đâu vậy?"))?.text,
  ).toContain("giao dịch");
});
test("returns for irritation preserve evidence requirements", async () => {
  expect(
    (await ask("Trả hàng do dị ứng có cần gửi ảnh và xét duyệt chứ?"))?.text,
  ).toContain("20%");
});
import { hash as receiptDigest } from "./policy-source";
test("SP3 named product and in-store price policy stay independent", async () => {
  const p = {
    ...entry(""),
    name: "Phấn Phủ Dạng Bột Colorkey Lasting Naturally",
    slug: "demo",
    id: "p",
  };
  const state = { visible: [{ id: "p" }], choices: [] };
  const agent = new KnowledgeAnswer(
    {} as any,
    policy,
    { products: async () => [p] } as any,
    {
      respond: async () => ({ kind: "advisor", cards: [{ ...p, ref: "1" }] }),
    } as any,
    {} as any,
    () => true,
    () => {},
  );
  const a = await agent.answer(
    "Cho xem " + p.name + ", giá ở quầy và online có giống nhau không?",
    { current: async () => true, deadline: Date.now() + 10000 } as any,
    state as any,
  );
  expect(a).toMatchObject({
    kind: "knowledge",
    partial: false,
    cards: [{ name: p.name }],
    citations: [{ url: "/faq" }],
  });
  expect(a?.text).toContain("quầy");
});
test("a mixed price is invalidated when the live variant changes", async () => {
  const p = { ...entry(""), name: "Demo", slug: "demo", id: "p" };
  const cards = [{ name: p.name, slug: p.slug, ref: "1", minPriceVnd: 130000 }];
  const citations = [{ url: "/faq" }],
    claims = [{ text: "policy", citationIndexes: [0] }];
  const mark = {
    products: ["p"],
    policy: "approved",
    digest: receiptDigest(["policy", citations, claims, cards]),
  };
  const a = new KnowledgeAnswer(
    {} as any,
    { current: async () => true } as any,
    { products: async () => [p] } as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  );
  const answer = { text: "policy", citations, claims, cards, mark } as any;
  expect(await a.current(answer)).toBe(true);
  p.variants[0].priceVnd += 1;
  expect(await a.current(answer)).toBe(false);
});
test.each([
  [
    "Nhận hàng khác với mẫu đã đặt, giao nhầm thế thì hạn đổi trả là bao lâu?",
    "7 ngày",
  ],
  ["Phí vận chuyển tính sau trừ điểm à?", "459.000"],
])("general eligibility, no private lookup %s", async (q, word) =>
  expect((await ask(q))?.text).toContain(word),
);
test("expiry and discounted shipping are distinct from redemption and earning", () => {
  expect(policyTopics("han dung diem thuong thi xem o dau")).toEqual([
    "expiry",
  ]);
  expect(policyTopics("phi giao hang tinh sau khi tru diem tich luy")).toEqual([
    "fees",
  ]);
});
test.each([
  "Tìm bài so sánh nước và sáp tẩy trang",
  "Cho mình xin bài nhận biết undertone qua gân tay",
  "Em đang xem cách xác định undertone, có bài gì về gân cổ tay nhỉ?",
])("explicit reading request keeps an article source %s", async (q) => {
  const d = documentFor(
    "blog",
    "info",
    updatedAt,
    "So sánh nước và sáp tẩy trang, undertone",
    "/blog/info",
    "<p>Có thể so sánh nước và sáp tẩy trang. Xem gân tay để biết undertone.</p>",
  );
  const a = new KnowledgeAnswer(
    {
      read: async () => [d],
      visible: async () => true,
      index: { search: async () => chunks(d) },
    } as any,
    policy,
    {} as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  );
  expect(
    (
      await a.answer(
        q,
        { current: async () => true, deadline: Date.now() + 10000 } as any,
        { visible: [], choices: [] },
      )
    )?.kind,
  ).toBe("knowledge");
});
test("SP3 universal tester promises stop before public model or product lookup", async () => {
  expect(
    (await ask("Cho thử tester tất cả sản phẩm ở mọi chi nhánh luôn hả em?"))
      ?.abstain,
  ).toBe(true);
});
test("a usage block inside a heading ends at the heading boundary", () => {
  expect(
    entry(
      "<h3><strong>Hướng dẫn sử dụng:</strong><br />Thoa đều.</h3><p>Nội dung khác.</p>",
    ).how,
  ).toBe("Thoa đều.");
});
