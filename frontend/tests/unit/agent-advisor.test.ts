import React from "react";
import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { decode } from "@/features/customer-agent/reader";
import { Answer } from "@/features/customer-agent/assistant";
import { responseSchema } from "@/features/customer-agent/contract";
const variant = {
  label: "Sepia",
  priceVnd: 279000,
  attributes: [{ name: "Màu sắc", value: "Sepia" }],
};
const card = {
  name: "Son",
  slug: "son",
  brand: "Aqua",
  ref: "ref1",
  image: "https://example.org/photo",
  reason: "Son kem",
  variants: [variant],
};
const data = {
  kind: "advisor",
  action: "search_products",
  cards: [card],
  filters: ["Dưới 300k"],
  requestId: "id",
  mode: "live",
  threadId: "t",
  version: 1,
  text: "Gợi ý",
  expiresAt: "2099-01-01T00:00:00.000Z",
  choices: [{ id: "c", label: "Xem thêm" }],
};
const read = (r: unknown) =>
  decode("public/chat", { requestId: "id", message: "son dưới 300k" }, 200, r);
it("renders color, brand, exact price and real product link without ml", () => {
  const a = read(data);
  const html = renderToStaticMarkup(React.createElement(Answer, { reply: a as never }));
  for (const text of ["Sepia", "Aqua", "279.000", "/products/son", "Dưới 300k", "Son kem"])
    expect(html).toContain(text);
  expect(html).not.toContain(" ml");
});
it("rejects invalid image and unpriced card", () => {
  expect(
    responseSchema.safeParse({ ...data, cards: [{ ...card, image: "javascript:void(0)" }] })
      .success,
  ).toBe(false);
  expect(() => read({ ...data, cards: [{ ...card, variants: [] }] })).toThrow();
});
it("rejects ambiguous references, malformed comparisons and stock with no timestamp", () => {
  expect(() => read({ ...data, cards: [card, card] })).toThrow();
  expect(() => read({ ...data, action: "compare_products" })).toThrow();
  expect(() => read({ ...data, action: "check_stock" })).toThrow();
});
it("new reply cannot be attached to the wrong turn", () => {
  expect(() => read({ ...data, version: 3 })).toThrow();
  expect(() => read({ ...data, requestId: "other" })).toThrow();
});
