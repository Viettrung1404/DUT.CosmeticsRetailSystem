import { publishedRank, publishedSupport } from "../published-policy";
import { documents, sourceSections } from "../policy-source";
import { interpret } from "../routing";
const source = (slug: string, text: string) =>
  sourceSections(
    documents({
      pages: [
        {
          id: slug,
          slug,
          title: slug,
          content: text,
          updatedAt: new Date("2026-12-28"),
        },
      ],
      faqs: [],
    })[0],
    true,
  );

test("expiry retrieval does not mistake hang/thanh-vien for the word han", () => {
  const all = documents({
    pages: [],
    faqs: [
      {
        id: "earn",
        question: "Cách thức tích lũy điểm thưởng và các hạng thành viên?",
        answer: "Tích lũy theo hạng.",
        category: "Điểm",
        updatedAt: new Date("2026-12-28"),
      },
      {
        id: "expiry",
        question: "Điểm tích lũy có bị hết hạn sử dụng không?",
        answer: "Điểm có thời hạn công bố.",
        category: "Điểm",
        updatedAt: new Date("2026-12-28"),
      },
    ],
  }).flatMap((d) => sourceSections(d, true));
  expect(
    publishedRank("Điểm tích lũy hết hạn khi nào?", all).map((p) => p.title),
  ).toEqual(["Điểm tích lũy có bị hết hạn sử dụng không?"]);
  // The right topic alone does not establish a duration or its starting point.
  expect(publishedSupport("Điểm tích lũy hết hạn khi nào?", all)).toEqual([]);
});
test("published returns quote keeps real conditions rather than imposing fixture seal/invoice", () => {
  const all = source(
    "chinh-sach-doi-tra",
    "<p>Yêu cầu trong vòng bảy ngày kể từ khi đơn hoàn tất.</p><p>Tình trạng thực nhận quyết định phương án xử lý.</p>",
  );
  expect(publishedSupport("Chính sách đổi trả thế nào?", all)).toHaveLength(2);
});

test("return duration question retrieves the deadline paragraph without unrelated refund paragraphs", () => {
  const all = source(
    "chinh-sach-doi-tra",
    "<p>Yêu cầu trong vòng bảy ngày kể từ khi đơn hoàn tất.</p><p>Tình trạng thực nhận quyết định phương án xử lý.</p><p>Số tiền theo phần thực trả sau ưu đãi.</p>",
  );
  expect(
    publishedSupport("Thời hạn đổi trả bao lâu?", all).map((p) => p.text),
  ).toEqual([all[0].text]);
});
test("published shipping thresholds conflict and cannot be selected as truth", () => {
  const all = source(
    "chinh-sach-giao-hang",
    "<p>Phí 30.000 đồng cho đơn dưới 500.000 đồng.</p>",
  );
  const faq = documents({
    pages: [],
    faqs: [
      {
        id: "f",
        question: "Phí giao hàng",
        answer: "Đơn từ 299.000đ miễn phí giao hàng tiêu chuẩn.",
        category: "Giao hàng",
        updatedAt: new Date(),
      },
    ],
  }).flatMap((d) => sourceSections(d, true));
  expect(publishedSupport("Phí giao hàng thế nào?", [...all, ...faq])).toEqual(
    [],
  );
});
test("published paragraph ids are distinct and legacy section ids stay stable", () => {
  const d = documents({
    pages: [
      {
        id: "p",
        slug: "chinh-sach-doi-tra",
        title: "Đổi trả",
        content: "<p>A.</p><p>B.</p>",
        updatedAt: new Date(),
      },
    ],
    faqs: [],
  })[0];
  expect(sourceSections(d)).toHaveLength(1);
  expect(new Set(sourceSections(d, true).map((p) => p.sectionId)).size).toBe(2);
});

test.each([
  "Không tìm hai serum dưới 500k",
  "Tìm hai serum dưới 500k nhưng tối đa 300k",
  "Tìm serum cho da dầu dưới 500k",
  "Tìm serum dưới 500k rồi thanh toán giúp tôi",
])(
  "unsupported or conflicting search constraints are not silently dropped: %s",
  (message) => {
    expect(interpret(message, { refs: [], policy: true })).toEqual({
      tool: "decline",
    });
  },
);
