import { defineConfig } from "@playwright/test";
import config from "./playwright.agent-orders.config";
export default defineConfig({
  ...config,
  testMatch: "wishlist-confirmation.spec.ts",
  timeout: 240000,
});
