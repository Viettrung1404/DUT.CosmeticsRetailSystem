import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

if (
  [".env", ".env.local", ".env.development", ".env.development.local"].some((file) =>
    existsSync(file),
  ) ||
  process.env.DATABASE_URL
)
  throw Error("Use a clean isolated test copy");
process.env.AGENT_TEST_KEY ??= randomBytes(32).toString("hex");
const baseURL = "http://127.0.0.1:3118";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "assisted-shopping.spec.ts",
  workers: 1,
  timeout: 90000,
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  use: { baseURL, trace: "off", viewport: { width: 1280, height: 850 } },
  webServer: {
    command: "node node_modules/next/dist/bin/next dev --webpack -H 127.0.0.1 -p 3118",
    port: 3118,
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_DIST_DIR: ".next-e2e",
      SITE_URL: baseURL,
      BACKEND_API_BASE_URL: "http://127.0.0.1:3117/api/v1",
      NEXT_FONT_GOOGLE_MOCKED_RESPONSES: resolve("tests/fixtures/agent-fonts.cjs"),
      AGENT_TEST_KEY: process.env.AGENT_TEST_KEY,
    },
  },
});
