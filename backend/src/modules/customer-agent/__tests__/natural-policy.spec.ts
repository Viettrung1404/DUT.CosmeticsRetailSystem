import { interpret } from "../routing";
import { Advisor } from "../advisor";
import { PolicySearch } from "../policy";
import { BedrockTurn } from "../bedrock-turn";
import { scope, harness, output, tool } from "./bedrock-lab";
import { approved, hash, revision, type Document } from "../policy-source";

const docs: Document[] = require("../../../../test/fixtures/agent/legacy-policies.json");
const versions = new Set(docs.map((d) => d.version));
function build(message: string) {
  const mock = harness((_, n) =>
    n === 1
      ? output([tool("search_policy", { query: message })])
      : output([{ text: '["s1"]' }], "end_turn"),
  );
  const port = {
    publicSources: true,
    compactQuotes: true,
    send: mock.port.send.bind(mock.port),
  };
  const turn = new BedrockTurn(port, scope());
  const policy = new PolicySearch(
    { read: async () => approved(docs, versions), visible: async () => true },
    undefined,
    undefined,
    true,
  );
  return { mock, turn, policy };
}
test("N03 old receipt must not bypass the new conditions", async () => {
  const { policy } = build("");
  const a = await policy.search("Điểm hết hạn khi nào?");
  expect(a.abstain).toBe(false);
  const snapshot = revision(approved(docs, versions));
  expect(
    await policy.current(hash(["published-rag-v2", snapshot]), a.citations),
  ).toBe(false);
});
test.each([
  ["Shop cho em hỏi xu dùng được bao lâu vậy ạ?", 18],
  ["doi tra trong bao nhieu ngay vay ah", 1],
  ["1 xu đổi ra được mấy đồng vậy shop?", 16],
  ["Em trả hàng rồi thì bao lâu tiền về lại thẻ vậy?", 14],
  ["Lỡ shop giao nhầm màu son thì đổi sao ạ?", 12],
  ["Soi da ở cửa hàng có mất phí ko?", 19],
  ["Bao bì khác trước là sao bạn?", 6],
  ["Qua showroom lấy hàng đặt online thế nào?", 22],
  ["Có được mở hộp kiểm tra trước khi trả tiền ko bạn?", 8],
  ["Hạn dùng sau khi mở nắp xem ở đâu vậy ạ?", 4],
  ["Xem giá trên web với giá tại showroom có giống nhau ko?", 21],
  ["Shop có đóng gói chống sốc không ạ?", 9],
  ["Làm sao để tích được điểm bên mình thế ạ", 15],
  ["Sao mùi hương hơi khác đợt trước thế ạ?", 6],
  ["Soi da tại showroom có bắt buộc mua hàng không bạn?", 19],
  ["Thanh toán online bao lâu mới nhận lại tiền hoàn?", 14],
  ["Tính hạn đổi trả từ khi mua hay từ lúc nhận?", 1],
  ["Các bạn đóng gói hàng thế nào để tránh vỡ?", 9],
  ["Ở đây hàng có chính hãng không shop?", 3],
] as [string, number][])(
  "N03 full verbatim policy dispatch %s",
  async (message, index) => {
    const { mock, turn, policy } = build(message);
    const expected = { tool: "search_policy", query: message };
    const ctx = { refs: [], policy: true };
    expect(interpret(message, ctx)).toEqual(expected);
    expect(await turn.route(message, ctx)).toEqual(expected);
    const a = await policy.search(message, (input, current) =>
      turn.explain(input, Date.now() + 3500, current),
    );
    expect(a.citations.map((c) => c.sourceId)).toEqual([docs[index].sourceId]);
    expect(mock.wire).toHaveLength(2);
    expect(mock.wire[1]).not.toHaveProperty("toolConfig");
  },
);
test.each([
  "Soi da có được tặng thêm điểm không bạn?",
  "Mở hộp kiểm tra rồi dùng thử trước khi trả tiền được chứ?",
  "Thử son khi shipper tới rồi mới trả tiền?",
  "Giao nhanh cam kết đúng 30 phút không?",
  "Trả hàng sau 45 ngày còn được không?",
  "Điểm có bán lấy tiền mặt không?",
  "Đổi trả khi đã bóc seal luôn được chứ?",
  "Cho chuyển quà sinh nhật sang người khác được không?",
  "Điểm bao lâu hết hạn, với có chuyển cho bạn được không?",
  "Voucher sinh nhật chuyển cho bạn bè được ko?",
  "Có thể chuyển xu cho bạn khi tích điểm không?",
  "Tích điểm có bắt buộc mua hàng online không?",
  "Có cần giấy tờ khi nhận quà sinh nhật không?",
])("N03 no inferred exception %s", async (message) => {
  const { policy } = build(message);
  const explain = jest.fn();
  expect(await policy.search(message, explain)).toMatchObject({
    abstain: true,
    citations: [],
  });
  expect(explain).not.toHaveBeenCalled();
});
test.each([
  "Tặng xu sang tài khoản khác được không?",
  "Chuyển điểm cho tài khoản 123456789 được không?",
])("N03 transfer stays local %s", async (message) => {
  const contact = jest.fn();
  const advisor = new Advisor(
    { dictionary: contact, products: contact },
    contact,
    { send: contact },
  );
  expect(
    await advisor.respond({ visible: [], choices: [] }, { message }, scope()),
  ).toMatchObject({
    kind: "policy",
    abstain: true,
    action: "open_help",
    claims: [],
    citations: [],
  });
  expect(contact).not.toHaveBeenCalled();
});
test("N03 cashback belongs to policy, not catalog", () => {
  expect(
    interpret("Có đổi xu sang tiền mặt được không ạ?", {
      refs: [],
      policy: true,
    }).tool,
  ).toBe("search_policy");
});
test.each([
  "Điểm của tôi tên là Mai",
  "Xu có hạn không, OTP 112233",
  "Đổi trả giúp số điện thoại 0901234567",
  "Đơn vừa mua của mình đổi được không?",
])("N03 private message stays local %s", async (message) => {
  const { turn, mock } = build(message);
  await turn.route(message, { refs: [], policy: true }).catch(() => undefined);
  expect(mock.wire).toHaveLength(0);
});
test.each([
  "Mình tìm son dưới 300k",
  "Gợi ý sản phẩm đóng gói mini",
  "Tìm kem dưỡng da",
  "Tìm serum chính hãng dưới 500k",
  "Tìm son màu khác",
  "Có son ở showroom Đà Nẵng không?",
])("N03 preserve catalog %s", (message) => {
  expect(interpret(message, { refs: [], policy: true }).tool).not.toBe(
    "search_policy",
  );
});
