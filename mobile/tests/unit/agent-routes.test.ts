import { it, expect } from "vitest";
import { urlFor } from "@/agent/routes";
it("UI-04 closed routes", () => {
  for (const [key, path] of Object.entries({
    SEARCH: "/search",
    open_help: "/help",
    open_cart: "/cart",
    open_order_tracking: "/order-tracking",
    ORDERS: "/account/orders",
    LOGIN: "/login",
    WISH: "/wishlist",
  }))
    expect(urlFor(key)).toBe(path);
  for (const path of [
    "/faq",
    "/chinh-sach-doi-tra",
    "/chinh-sach-giao-hang",
    "/chinh-sach-bao-mat",
  ])
    expect(urlFor(path)).toBe(path);
  for (const bad of [
    "constructor",
    "toString",
    "/faq?q",
    "//x",
    "https://x",
    "/faq#x",
    "/faq/..",
    "a/b",
    "a%2fb",
    "a\\b",
    "..",
    "",
  ]) {
    expect(urlFor(bad)).toBeUndefined();
    expect(urlFor("PRODUCT", bad)).toBeUndefined();
  }
  expect(urlFor("PRODUCT", "serum-b")).toBe("/products/serum-b");
});
import { agentPost, openAgent } from "@/api/agentApi";
import { vi } from "vitest";
it("UI-04 no native origin fallback or private store", () => {
  const nav = vi.fn(),
    web = vi.fn();
  for (const key of [
    "WISH",
    "ORDERS",
    "open_order_tracking",
    "/faq",
    "https://x",
    "PRODUCT",
  ])
    expect(openAgent(key, undefined, nav, web, undefined)).toBe(false);
  expect(web).not.toHaveBeenCalled();
  expect(nav).not.toHaveBeenCalled();
  openAgent("PRODUCT", "serum-b", nav, web, undefined);
  openAgent("open_cart", undefined, nav, web, undefined);
  openAgent("LOGIN", undefined, nav, web, undefined);
  expect(nav.mock.calls).toEqual([
    ["ProductDetail", { slug: "serum-b" }],
    ["MainTabs", { screen: "Giỏ hàng" }],
    ["AuthStack", { screen: "Login" }],
  ]);
  expect(openAgent("/faq", undefined, nav, web, "http://localhost:3000")).toBe(
    false,
  );
  expect(openAgent("/faq", undefined, nav, web, "http://127.0.0.1:3118")).toBe(
    true,
  );
  expect(web.mock.calls).toEqual([["/faq"]]);
});
it("UI-03/05 closed transport outside lab origin", () => {
  const send = vi.fn();
  expect(agentPost("https://x", send)).toBeUndefined();
  expect(agentPost(undefined, send)).toBeUndefined();
  expect(agentPost("http://127.0.0.1:3118", send)).toBe(send);
  expect(send).not.toHaveBeenCalled();
});
