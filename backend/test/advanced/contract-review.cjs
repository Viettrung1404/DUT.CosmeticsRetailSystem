"use strict";
const assert = require("node:assert/strict"),
  { test } = require("node:test");
const { pathToFileURL } = require("node:url"),
  path = require("node:path");
const { citation, pickup, slug, name } = require("../fixtures/agent/contract.json");
const response = {
  requestId: "demo",
  threadId: "test",
  version: 1,
  expiresAt: new Date(1000).toISOString(),
  choices: [],
  mode: "test",
  kind: "knowledge",
  intro: 0,
  partial: false,
  claims: [{ text: citation.text, citationIndexes: [0] }],
  text: citation.text,
  citations: [citation],
  cards: [{ ref: "1", slug, name }],
};
for (const base of ["frontend/src/features/customer-agent", "mobile/src/agent"])
  test(
    base + " separates digits inside product name from order data",
    async () => {
      const { responseSchema, matchesTurn } = await import(
        pathToFileURL(path.resolve(__dirname, "../../..", base, "contract.ts"))
          .href
      );
      const data = responseSchema.parse(response);
      const part = "Perfect Hair 15 In 1 Leave-In Cream Spray";
      const suffix = ", tiện hỏi hủy đơn bao lâu được hoàn tiền?";
      const ok = (q, r = data) =>
        matchesTurn({ requestId: "demo", message: q }, r);
      const question = "Cho xem " + part + suffix;
      assert(ok(question));
      const policy = {
        ...data,
        kind: "policy",
        citations: [pickup],
        text: pickup.text,
        abstain: false,
      };
      assert(
        ok(
          "Bên mình có hỗ trợ đơn đặt trên web đến lấy tại cửa hàng không nhỉ?",
          policy,
        ),
      );
      assert(
        !ok("Bên mình có cho lấy đơn của mình tại cửa hàng không?", policy),
      );
      assert(!ok("Bên mình có cho lấy đơn 654 ở showroom?", policy));
      assert(ok("Bên mình nhận đơn online cho đến lấy tại showroom không bạn nhỉ?", policy));
      assert(!ok("Bên mình nhận đơn online của mình đến lấy tại showroom?", policy));
      assert(!ok("Bên mình nhận đơn online 123 đến lấy tại showroom?", policy));
      assert(ok("Em cần routine chăm da dầu sáng và tối đơn giản"));
      assert(!ok("Cho tôi hỏi đơn của mình và routine đơn giản"));
      assert(!ok("Cho tôi xem đơn #7654 đơn giản thôi"));
      for (const q of [
        "Cho xem " +
          part +
          ", tiện hỏi hủy đơn của mình bao lâu được hoàn tiền?",
        "Xem đơn 123 " + part + suffix,
        "Cho xem #" + part + suffix,
        "Cho xem 123 " + part + suffix,
        "Cho xem " + part + ", tiện hỏi hủy đơn 123 bao lâu được hoàn tiền?",
      ])
        assert(!ok(q), q);
      assert(!ok(question, { ...data, cards: [] }));
      assert(!ok(question, { ...data, citations: [] }));
      assert(
        !ok(question, {
          ...data,
          cards: [{ ...data.cards[0], name: "Món khác" }],
        }),
      );
    },
  );

for (const base of [
  "frontend/src/features/customer-agent",
  "mobile/src/agent",
]) {
  test(
    base + " permits a positive verified price and rejects invalid prices",
    async () => {
      const { responseSchema } = await import(
        pathToFileURL(path.resolve(__dirname, "../../..", base, "contract.ts"))
          .href
      );
      const withPrice = (minPriceVnd) => ({
        ...response,
        cards: [{ ...response.cards[0], minPriceVnd }],
      });
      assert(responseSchema.safeParse(withPrice(239000)).success);
      for (const p of [0, -1, 0.12, "399000", Number.MAX_SAFE_INTEGER + 1])
        assert(!responseSchema.safeParse(withPrice(p)).success);
    },
  );
}
