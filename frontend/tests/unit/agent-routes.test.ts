import { it, expect } from "vitest";
import { urlFor } from "@/features/customer-agent/routes";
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
