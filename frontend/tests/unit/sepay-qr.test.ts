import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { SepayQr } from "@/features/checkout/sepay-qr";
import { parseSepayTransfer } from "@/features/checkout/sepay-transfer";

const demo = {
  hostedTest: true,
  mode: "sandbox",
  amount: 319000,
  content: "GU" + "A".repeat(32),
};
const raw = JSON.stringify({
  ...demo,
  bank: "ACB",
  accountNumber: "0123456789",
  imageUrl: "https://example.invalid/qr",
});
function render(data: string, remaining = 90000) {
  return renderToStaticMarkup(
    React.createElement(SepayQr, {
      raw: data,
      expiresAt: new Date(Date.now() + remaining).toISOString(),
    }),
  );
}

it("renders hosted SePay Test as VietQR for the exact sandbox destination", () => {
  const url = new URL(parseSepayTransfer(raw)!.imageUrl);
  expect(url.origin + url.pathname).toBe("https://vietqr.app/img");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    bank: "ACB",
    acc: "0123456789",
    amount: "319000",
    des: demo.content,
    template: "compact",
  });
  const html = render(raw);
  expect(html).toContain('alt="Mã VietQR thử nghiệm SePay"');
  expect(html).toContain("không chuyển tiền thật");
  expect(html).toContain("Mở dashboard SePay");
  expect(html).not.toContain("example.invalid");
  expect(html).not.toContain("Giao dịch mô phỏng");
});

it("keeps manual simulation for old instructions and hides expired or invalid test QR", () => {
  expect(render(JSON.stringify(demo))).toContain("Giao dịch mô phỏng");
  expect(render(raw, -1000)).not.toContain("<img");
  expect(render(raw.replace("sandbox", "live"))).not.toContain("<img");
});
