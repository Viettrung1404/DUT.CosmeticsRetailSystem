import { defineConfig } from "@playwright/test";
import agent from "./playwright.agent.config";

const keyed = process.env.P08_BFF_TEST === "1";
const server = agent.webServer!;
if (Array.isArray(server)) throw Error("One isolated Next server required");
export default defineConfig({
  ...agent,
  testMatch: "agent-disabled.spec.ts",
  webServer: {
    ...server,
    env: { ...server.env, AGENT_TEST_KEY: keyed ? process.env.AGENT_TEST_KEY! : "" },
  },
});
