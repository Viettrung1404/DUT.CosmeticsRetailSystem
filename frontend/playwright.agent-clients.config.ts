import { defineConfig } from "@playwright/test";
import config from "./playwright.agent-wishlist.config";
export default defineConfig({ ...config, testMatch: "agent-clients.spec.ts", workers: 1 });
