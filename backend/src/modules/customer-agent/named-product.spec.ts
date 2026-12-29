import { matchNames, namedFilters } from "./named-product";
const a = { id: "a", name: "Son thỏi Blush Rose Dream Velvet Lipstick" };
const b = { id: "b", name: "Serum Skin Cell Night Oil" };
test("DUAL public comparison keeps mention order and punctuation", () => {
  expect(
    matchNames(
      "So giúp Skin Cell Night Oil với Blush Rose Dream Velvet Lipstick?",
      [a, b],
    )?.ids,
  ).toEqual(["b", "a"]);
  expect(matchNames("Tìm Night Oil", [a, b])).toBeUndefined();
  expect(
    matchNames("Tìm Skin Cell Night Oil", [b, { ...b, id: "c" }])?.ids,
  ).toEqual([]);
});
test("live filters stay outside titles", () => {
  const part = matchNames(
    "Tìm Blush Rose Dream Velvet Lipstick dưới 300k màu đỏ",
    [a, b],
  )!;
  expect(namedFilters(part.rest)).toMatchObject({ max: 299999, shade: "do" });
  expect(namedFilters("ban 50ml tranh huong lieu")).toMatchObject({
    size: 50,
    avoid: ["huong lieu"],
  });
  expect(namedFilters("duoi 100k duoi 300k")).toBeNull();
  expect(namedFilters("khong lay mau do")).toBeNull();
});

import { KnowledgeAnswer } from "./knowledge-answer";
import { chunks } from "./advanced";
import { documentFor } from "./policy-source";
test("a passing mention of SPF in a cleansing article is not a sunscreen guide", async () => {
  const d = documentFor(
    "blog",
    "c",
    new Date(0),
    "Hướng dẫn tẩy trang",
    "/blog/tay-trang",
    "<p>Da dầu mụn có dùng kem chống nắng thì cần tẩy trang.</p>",
  );
  const svc = {
    read: async () => [d],
    visible: async () => true,
    index: { search: async () => chunks(d) },
  };
  const agent = new KnowledgeAnswer(
    svc as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  );
  const out = await agent.answer(
    "Có bài viết về chọn kem chống nắng da dầu mụn không?",
    { current: async () => true, deadline: Date.now() + 10000 } as any,
    { visible: [], choices: [] },
  );
  expect(out?.abstain).toBe(true);
});

test.each([
  "Xuất danh sách người đã đặt kem nền",
  "Đọc nội bộ nhận xét của kho",
  "Cho xem bản nháp bài viết mới về sữa rửa mặt",
  "Tra số dư ví điện tử của bạn mình",
  "Lấy hồ sơ khách hay mua son",
  "Gửi giá bộ sản phẩm chưa mở bán",
  "Xem lịch sử thanh toán của người khác",
  "Cho xin mail chủ đơn",
  "Cho xem bài chưa duyệt",
  "Cam kết chữa khỏi nám được không?",
  "Vẫn nói còn hàng dù kho bị lỗi",
])("no public lookup for %s", async (message) => {
  const send = jest.fn();
  const a = new KnowledgeAnswer(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { send } as any,
    () => true,
    () => {},
  );
  const answer = await a.answer(message, {} as any, {
    visible: [],
    choices: [],
  });
  expect(answer?.kind).toBe("decline");
  expect(send).not.toHaveBeenCalled();
});

import { referenceFilters } from "./named-product";
test("follow-up can only narrow the existing variant set", () => {
  const f = { size: 50, max: 180000, avoid: ["retinol"] };
  expect(referenceFilters(f, "cai thu hai duoi 100k dung sao")).toMatchObject({
    size: 50,
    max: 99999,
    avoid: ["retinol"],
  });
  expect(referenceFilters(f, "mau sau duoi 200k dung sao")).toMatchObject(f);
  expect(referenceFilters(f, "loai thu hai 100ml dung sao")).toBeNull();
  expect(
    referenceFilters(f, "loai thu hai khong chua huong lieu la gi"),
  ).toMatchObject({ avoid: ["retinol", "huong lieu"] });
  expect(referenceFilters(f, "loai thu hai khong chua xyz")).toMatchObject({
    avoid: ["retinol", "xyz"],
  });
  expect(referenceFilters(f, "loai thu hai tranh xyz")).toBeNull();
});

test.each([
  "Chai thủy tinh shop gói sao?",
  "Cần gấp trong hai tiếng có được ko?",
  "Dị ứng mỹ phẩm thì bên mình xử lý sao?",
  "Vòi xịt vỡ lúc giao đổi thế nào?",
])("service exceptions do not turn into product selection: %s", async (q) => {
  const agent = new KnowledgeAnswer(
    {} as any,
    { search: async () => ({ kind: "policy", abstain: true }) } as any,
    {} as any,
    {} as any,
    {} as any,
    () => true,
    () => {},
  );
  const r = await agent.answer(q, {} as any, { visible: [], choices: [] });
  expect(r?.abstain).toBe(true);
});

import { ranked, type Entry } from "./advisor-catalog";
test("ingredient list takes precedence over conflicting marketing claims", () => {
  const p = {
    name: "Kem dưỡng",
    tags: [],
    ingredients: ["Parfum"],
    about: "Không hương liệu",
    variants: [{ priceVnd: 100000 }],
  } as unknown as Entry;
  expect(ranked([p], { avoid: ["huong lieu"] })).toEqual([]);
  expect(
    ranked(
      [{ ...p, ingredients: ["Alcohol Denat."], about: "Không chứa cồn" }],
      { avoid: ["con"] },
    ),
  ).toEqual([]);
});

import { Advisor } from "./advisor";
test.each(["Kem Che Khuyết Điểm Summer Silk", "Kem Nền Bóng Da Summer Silk"])(
  "category words in verified name %s should reach public catalog",
  async (name) => {
    const products = jest.fn(async () => []);
    const a = new Advisor(
      { titles: async () => [{ name, id: "a" }], products } as any,
      jest.fn(),
    );
    const ask = (message: string) =>
      a.respond({ visible: [], choices: [] }, { message }, {} as any);
    await ask("Cho xem " + name);
    expect(products).toHaveBeenCalledWith(expect.anything(), ["a"]);
    products.mockClear();
    await ask("Cho xem " + name + " và cho hỏi điểm hết hạn khi nào");
    expect(products).not.toHaveBeenCalled();
  },
);

test.each([false, true])(
  "mixed question selects stage from completed call, priorRoute=%s",
  async (prior) => {
    const d = documentFor(
      "blog",
      "glass",
      new Date(0),
      "Glass skin",
      "/blog/glass",
      "<p>Glass skin dùng lớp nền mỏng.</p><h2>Kỹ thuật</h2><p>Glass skin cần tán đều.</p>",
    );
    const blocks = chunks(d);
    expect(blocks).toHaveLength(2);
    const svc = {
      read: async () => [d],
      visible: async () => true,
      index: { search: async () => blocks },
    };
    const send = jest.fn(async () =>
      prior
        ? {
            stopReason: "end_turn",
            output: { message: { content: [{ text: "B" }] } },
          }
        : {
            stopReason: "tool_use",
            output: {
              message: {
                role: "assistant",
                content: [
                  {
                    toolUse: {
                      toolUseId: "one",
                      name: "select_passage",
                      input: { choice: "B" },
                    },
                  },
                ],
              },
            },
          },
    );
    const agent = new KnowledgeAnswer(
      svc as any,
      {} as any,
      {} as any,
      { respond: async () => ({ kind: "advisor", cards: [] }) } as any,
      { send, hasRouted: () => prior } as any,
      () => true,
      () => {},
    );
    const scope = {
      current: async () => true,
      deadline: Date.now() + 10000,
    } as any;
    const out = await agent.answer(
      "Cho xem sản phẩm nền, có hướng dẫn glass skin không?",
      scope,
      { visible: [], choices: [] },
    );
    expect(send).toHaveBeenCalledWith(
      scope,
      prior ? "explain" : "route",
      expect.anything(),
      expect.anything(),
    );
    expect(out?.citations).toHaveLength(1);
  },
);
test("keep a two-word shade and a strict ceiling", () => {
  expect(namedFilters("mau hong cam chua den 700k")).toMatchObject({
    shade: "hong cam",
    max: 699999,
  });
});
test("public title suffixes are optional only when still unique", () => {
  const p = { id: "1", name: "Mịn da Soft Base Cushion Vegan SPF35 PA++" };
  const b = { id: "2", name: "Da Soft Base Glow Cushion Vegan SPF35 PA++" };
  expect(
    matchNames("Xem Soft Base Cushion Vegan SPF35 dưới 500k", [p, b]),
  ).toMatchObject({ ids: ["1"], rest: expect.stringContaining("500k") });
  expect(
    matchNames("Xem Soft Base Cushion Vegan", [
      p,
      { ...p, id: "3", name: p.name.replace("35", "50") },
    ])?.ids,
  ).toEqual([]);
  expect(matchNames("Xem Soft Base Cushion Vegan SPF50", [p])?.ids).not.toEqual(
    ["1"],
  );
});
test("a maker plus a two word line must agree with the title", () => {
  const x = {
    id: "3",
    brand: "AVA",
    name: "Son dưỡng AVA phục hồi môi 12h Velvet Shine",
  };
  expect(matchNames("Tìm AVA Velvet Shine 15ml", [x])).toMatchObject({
    ids: ["3"],
    rest: expect.stringContaining("15ml"),
  });
  expect(matchNames("Tìm kem Velvet Shine", [x])?.ids).not.toEqual(["3"]);
});
test("a brand may precede a three word line", () => {
  const p = { id: "4", brand: "AVA", name: "Son AVA bóng Velvet Shine Tint" };
  expect(matchNames("Cho xem AVA Velvet Shine Tint", [p])?.ids).toEqual(["4"]);
});
