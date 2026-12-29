import React from "react";
import { it, expect } from "vitest";
import { renderToStaticMarkup as render } from "react-dom/server";
import { samples } from "../fixtures/agent-clients/samples";
import { Answer } from "@/features/customer-agent/assistant";
import { Details } from "@/features/customer-agent/private-orders";
import { DraftCard } from "@/features/customer-agent/private-wish";
const view = (component: React.ElementType, props: object) =>
  render(React.createElement(component, props)).replace(/<[^>]*>/g, "");
const answer = (reply: unknown) => view(Answer, { reply });
for (const [name, expected] of Object.entries({
  multiple: ["Serum A", "Serum C", "15 ml", "30 ml", "300.000"],
  empty: ["Không tìm thấy"],
  results: ["Serum A", "Serum B", "280.000", "290.000", "160.000"],
  comparison: ["30 ml", "290.000", "Chưa có thông tin thành phần"],
  policy: ["Đổi trả", "Giữ nguyên niêm phong.", "Phiên bản"],
  help: ["Mở Trợ giúp"],
  decline: ["Mở tìm kiếm"],
  unknown: ["Xem sản phẩm"],
  clarify: ["Hỏi mua"],
})) {
  it("UI-01 " + name, () => {
    const html = answer(samples[name as keyof typeof samples].data);
    for (const match of expected) expect(html).toContain(match);
  });
}
it("UI-02 stock status wins over contradictory text", () => {
  const html = answer({ ...(samples.stock.data as object), text: "Đã hết hàng." });
  expect(html).toContain("Còn hàng");
  expect(html).not.toContain("hết hàng");
  const partial = answer({ ...(samples.unknown.data as object), name: "B" });
  expect(partial).not.toContain(" ml");
});
it("UI-01 order states", () => {
  for (const [card, expected] of [
    [samples.orderClarify.data, "chọn"],
    [samples.orderDecline.data, "không hỗ trợ"],
    [samples.unverified.data, "Chưa xác minh"],
    [samples.tracking.data, "Chưa có dữ liệu chuyến"],
    [samples.eligibility.data, "Chưa giao hàng"],
  ]) {
    expect(view(Details, { card })).toContain(expected);
  }
});
it("UI-06 locked draft", () => {
  const html = render(
    React.createElement(DraftCard, {
      draft: samples.draft.data as never,
      busy: true,
      decide: () => {},
    }),
  );
  for (const s of ["Serum B", "Xác nhận lưu", "Hủy", "Hết hạn lúc"]) expect(html).toContain(s);
  expect(html.match(/(?:aria-)?disabled=/g)?.length).toBeGreaterThanOrEqual(2);
});
