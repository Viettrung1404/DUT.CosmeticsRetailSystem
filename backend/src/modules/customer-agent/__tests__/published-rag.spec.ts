import { PolicySearch, type ExplanationInput } from "../policy";
import { approved, documents, revision, type Document } from "../policy-source";
import { interpret } from "../routing";
import { Shopping } from "../shopping";
import { Conversations } from "../conversations";
import { Advisor } from "../advisor";
import { harness, output, tool } from "./bedrock-lab";

const updatedAt = new Date("2026-12-01T00:00:00Z");
function faq(question: string, answer: string, id = question) {
  return documents({
    pages: [],
    faqs: [{ question, answer, updatedAt, id, category: null }],
  })[0];
}
function page(...paragraphs: string[]) {
  return documents({
    pages: [
      {
        id: "returns",
        updatedAt,
        title: "Đổi trả",
        slug: "chinh-sach-doi-tra",
        content: paragraphs.map((x) => "<p>" + x + "</p>").join(""),
      },
    ],
    faqs: [],
  })[0];
}
const expiry = faq(
  "Điểm hết hạn khi nào?",
  "Điểm hết hạn sau 120 ngày kể từ ngày tích.",
);
const exchange = faq("Quy đổi điểm thế nào?", "Một điểm tương đương 5 VNĐ.");
const deadline = "Gửi yêu cầu đổi hàng trong vòng 9 ngày kể từ khi nhận hàng.";
const q = "Thời hạn đổi trả bao lâu?";
test("G02 usage period does not imply redeeming points", async () => {
  const { service } = fixture(expiry, exchange);
  const a = await service.search("Hạn sử dụng điểm là bao lâu?", null);
  expect(a.citations.map((p) => p.title)).toEqual([expiry.title]);
});
test("G03 trace is bounded metadata, not a copy of the question or the passages", async () => {
  const observe = jest.fn();
  const service = new PolicySearch(
    { read: async () => [expiry], visible: async () => true },
    undefined,
    undefined,
    true,
    1000,
    observe,
  );
  await service.search("Điểm hết hạn khi nào?");
  expect(observe).toHaveBeenCalledWith({
    rankedSections: [expect.stringMatching(/^[a-f0-9]{64}$/)],
    passages: 1,
    top: 1,
    intents: 1,
    citations: 1,
    bytes: Buffer.byteLength(expiry.html),
    decision: "supported",
  });
});
test.each([
  "Xu GlowUp hết hạn khi nào?",
  "Hạn sử dụng điểm là bao lâu?",
  "Điểm hết hạn khi nào và quy đổi thế nào?",
  "Điểm hết hạn OTP 123456",
])("G02 Shopping with compact mock and replay: %s", async (message) => {
  const unsafe = message.includes("OTP");
  const { service, versions } = fixture(expiry, exchange);
  let state: string | null = null;
  const sessions = new Conversations({
    read: async () => state,
    swap: async (_, old, next) => {
      if (old !== state) return false;
      state = next;
      return true;
    },
  });
  const mock = harness((body, n) => {
    if (n === 1) return output([tool("search_policy", { query: message })]);
    const { evidence } = JSON.parse(body.messages[0].content[0].text);
    return output(
      [
        {
          text: JSON.stringify(
            evidence.map((p: { sourceId: string }) => p.sourceId),
          ),
        },
      ],
      "end_turn",
    );
  });
  const port = {
    publicSources: true,
    compactQuotes: true,
    send: mock.port.send.bind(mock.port),
  };
  const forbidden = jest.fn();
  const shopping = new Shopping(
    sessions,
    { route: forbidden },
    { list: forbidden, byIds: forbidden, stock: forbidden },
    2000,
    service,
    () => ({ port, explain: true }),
  );
  shopping.advisor = new Advisor(
    { dictionary: forbidden, products: forbidden },
    forbidden,
    port,
  );
  const run = () => shopping.run("guest", { requestId: "policy1", message });
  const result = await run();
  expect(forbidden).not.toHaveBeenCalled();
  expect(mock.wire).toHaveLength(unsafe ? 0 : 2);
  if (unsafe) return;
  expect(result).toMatchObject({ kind: "policy", abstain: false });
  expect(mock.wire[1]).not.toHaveProperty("toolConfig");
  versions.clear();
  expect(await run()).toMatchObject({ abstain: true, citations: [] });
  expect(mock.wire).toHaveLength(2);
});
function fixture(...docs: Document[]) {
  const versions = new Set(docs.map((d) => d.version));
  const read = jest.fn(async () => approved(docs, versions));
  const visible = jest.fn(async () => true);
  const explain = jest.fn(async (arg: ExplanationInput) => arg.evidence);
  const service = new PolicySearch({ read, visible }, explain, undefined, true);
  return { service, read, explain, versions, visible };
}
test.each([
  "OTP: 12<strong>34</strong>56",
  "Mã xác thực là 1 2 3 4",
  "API key = DEMO_ONLY",
  "Mật khẩu: DEMO_ONLY",
  "Mã OTP &#49;23456",
  "OTP của bạn là 123456",
  "Mã xác thực của quý khách: 654321",
])("G01 excludes embedded private values %s", async (text) => {
  const { service, explain } = fixture(
    faq(expiry.title, expiry.html + "<p>" + text + "</p>"),
  );
  expect((await service.retrieve("Điểm hết hạn khi nào?")).all).toEqual([]);
  expect((await service.search("Điểm hết hạn khi nào?", null)).abstain).toBe(
    true,
  );
  expect((await service.search("Điểm hết hạn khi nào?")).abstain).toBe(true);
  expect(explain).not.toHaveBeenCalled();
});
test("G01 no sensitive values in title/category but keep generic advice", async () => {
  const safe = faq("Bảo mật", "Không chia sẻ mã xác thực hoặc mật khẩu.");
  const { read } = fixture(safe, faq("OTP 123456", "Hỗ trợ"), {
    ...expiry,
    category: "Mã xác nhận: 123456",
  });
  expect(await read()).toEqual([safe]);
});
test("G02 a late clause beats an unrelated duration and reads once", async () => {
  const { service, read } = fixture(
    page("Mở ứng dụng.", "Gửi hình ảnh.", "Đơn xử lý trong 2 ngày.", deadline),
  );
  const found = await service.retrieve(q);
  expect(read).toHaveBeenCalledTimes(1);
  expect(found.top[0].text).toBe(deadline);
  const reply = await service.answer(q, found, null);
  expect(reply.text).toBe(deadline);
  expect(reply.citations).toEqual([found.top[0]]);
});
test("G02 cover two intents once, with duplicates and no accents", async () => {
  const query = "Điểm hết hạn khi nào và quy đổi thế nào?";
  const results: unknown[] = [];
  for (const docs of [
    [expiry, exchange, expiry],
    [exchange, expiry],
  ]) {
    const { service } = fixture(...docs);
    const found = await service.retrieve(query);
    const a = await service.answer(query, found, null);
    expect(a.abstain).toBe(false);
    expect(a.citations).toHaveLength(2);
    expect(a.citations.every((c) => found.top.includes(c))).toBe(true);
    expect(a.claims.map((c) => c.citationIndexes)).toEqual([[0], [1]]);
    expect(
      (await service.search("Diem het han khi nao va quy doi the nao?", null))
        .citations,
    ).toEqual(a.citations);
    results.push(a.citations);
  }
  expect(results[0]).toEqual(results[1]);
});
test.each([
  "Giao hàng mất bao lâu?",
  "Đồng kiểm khi nhận hàng?",
  "Xu GlowUp hết hạn khi nào?",
])("G02 route %s without relaxing private guards", (message) => {
  expect(interpret(message, { refs: [], policy: true })).toEqual({
    tool: "search_policy",
    query: message,
  });
  expect(
    interpret("Đơn của tôi " + message, { refs: [], policy: true }).tool,
  ).toBe("navigation");
});
test("G03 citation outside supplied top is never sent", async () => {
  const { service, explain } = fixture(expiry);
  const query = "Điểm hết hạn khi nào?";
  const found = await service.retrieve(query);
  expect((await service.answer(query, { ...found, top: [] })).abstain).toBe(
    true,
  );
  expect(explain).not.toHaveBeenCalled();
});
test.each([
  ["missing intent", "Điểm hết hạn khi nào và quy đổi thế nào?", [expiry]],
  [
    "unsubstantiated expiry",
    "Điểm hết hạn khi nào?",
    [faq(expiry.title, "Xin chào.")],
  ],
  [
    "private benefit",
    "VIP tích điểm thế nào?",
    [faq("Cách tích điểm", "Tích điểm 2% khi mua hàng.")],
  ],
  ["specific period", "Đổi trả sau 18 ngày?", [page(deadline)]],
  [
    "outside cutoff",
    q,
    [
      page(
        deadline,
        deadline,
        deadline,
        "Gửi yêu cầu trong vòng 9 ngày kể từ ngày mua.",
      ),
    ],
  ],
  ["missing anchor", q, [page("Yêu cầu đổi trả trong vòng 8 ngày.")]],
  ["budget", q, [page(deadline + "ộ".repeat(1400))]],
  [
    "COD is not inspection",
    "Phụ phí COD?",
    [faq("Đồng kiểm", "Mở hộp trước khi nhận hàng COD.")],
  ],
  [
    "shipping fees",
    "Phí giao hàng?",
    [
      faq("Phí giao hàng", "Phí giao hàng 20.000 đồng."),
      faq("Phí vận chuyển", "Phí vận chuyển 30.000 đồng."),
    ],
  ],
  ["mixed fee and expiry", "Điểm hết hạn và phí giao hàng?", [expiry]],
  [
    "condition after deadline",
    q,
    [page(deadline, "Ngoại trừ hàng khuyến mãi.")],
  ],
  [
    "cross-source conflict",
    q,
    [
      page(deadline),
      faq(
        "Thời hạn đổi trả là bao lâu?",
        "Đổi hàng trong 14 ngày kể từ khi nhận hàng.",
      ),
    ],
  ],
  [
    "missing general anchor",
    "Chính sách đổi trả thế nào?",
    [page("Yêu cầu đổi hàng trong vòng 9 ngày.")],
  ],
  [
    "unsupported qualification",
    "Đổi hàng không cần hóa đơn có được không?",
    [page(deadline)],
  ],
  [
    "separate condition",
    "Đổi trả khi còn niêm phong trong mấy ngày?",
    [page(deadline)],
  ],
  [
    "overbroad disclosure",
    "Hạng Vàng được tích điểm thế nào?",
    [faq("Cách tích điểm", "Tích điểm 2% khi mua hàng.")],
  ],
  [
    "threshold without amount",
    "Freeship từ bao nhiêu?",
    [faq("Phí giao hàng", "Phí giao hàng tiêu chuẩn 20.000 đồng.")],
  ],
] as [string, string, Document[]][])(
  "G03 abstain before explanation for %s",
  async (_, question, docs) => {
    const { service, explain } = fixture(...docs);
    expect(await service.search(question)).toMatchObject({
      abstain: true,
      citations: [],
      claims: [],
      action: "open_help",
    });
    expect(explain).not.toHaveBeenCalled();
  },
);
test("G03 current rejects old retrieval receipts and revocation", async () => {
  const { service, versions } = fixture(expiry);
  const answer = await service.search("Điểm hết hạn khi nào?");
  expect(answer.abstain).toBe(false);
  expect(await service.current(revision([expiry]), answer.citations)).toBe(
    false,
  );
  if (!("mark" in answer)) throw Error("missing mark");
  expect(await service.current(answer.mark, answer.citations)).toBe(true);
  versions.clear();
  expect(await service.current(answer.mark, answer.citations)).toBe(false);
});
