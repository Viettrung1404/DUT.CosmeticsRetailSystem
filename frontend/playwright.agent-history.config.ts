import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "agent-history.spec.ts",
  workers: 1,
  timeout: 30_000,
  use: { headless: true },
  reporter: "list",
});
