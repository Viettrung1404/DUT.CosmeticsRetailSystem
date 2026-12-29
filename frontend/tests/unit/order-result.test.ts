import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { OrderResult } from "@/features/checkout/order-result";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

function receipt(hostedTest: boolean) {
  const client = new QueryClient();
  client.setQueryData(["order", "test-order"], {
    id: "test-order",
    orderNumber: "TEST",
    status: "PENDING",
    isGuest: true,
    totalAmount: 205000,
    shippingFee: 10000,
    subtotal: 195000,
    discountAmount: 0,
    items: [],
    payments: [{ id: "test-payment", paymentMethod: "SEPAY", status: "COMPLETED" }],
  });
  client.setQueryData(["payment", "test-payment"], {
    hostedTest,
    method: "SEPAY",
    paymentId: "test-payment",
    paymentStatus: "COMPLETED",
    orderStatus: "PENDING",
  });
  return renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(OrderResult, { id: "test-order" }),
    ),
  );
}

it("labels simulated receipts and omits delivery tracking", () => {
  const result = receipt(true);
  expect(result).toContain("Đã xác minh giao dịch SePay Test");
  expect(result).toContain("không thu tiền và không giao hàng");
  expect(result).not.toContain("/order-tracking");
  expect(result).not.toContain("Đơn hàng đang chờ xác nhận");
});

it("keeps delivery tracking for normal guest orders", () => {
  const result = receipt(false);
  expect(result).toContain("Đơn hàng đang chờ xác nhận");
  expect(result).toContain("/order-tracking");
  expect(result).not.toContain("SePay Test");
});
