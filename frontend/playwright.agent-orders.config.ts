import { defineConfig } from "@playwright/test";
import config from "./playwright.agent.config";
export default defineConfig({
  ...config,
  use: { ...config.use, actionTimeout: 20000 },
  webServer: undefined,
  testMatch: "customer-order-tools.spec.ts",
  timeout: 180000,
  expect: { timeout: 15000 },
});
