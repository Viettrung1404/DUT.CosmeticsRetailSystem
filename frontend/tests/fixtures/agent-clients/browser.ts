import { test, expect, type BrowserContext, type Page } from "@playwright/test";

import { randomUUID } from "node:crypto";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
const disabled = process.env.WISH_WEB_DISABLED === "1";
const origin = "http://127.0.0.1:3118";

let nest: ChildProcess, next: ChildProcess;
let leaked = false;
const dist = ".next-e2e/wishes-" + randomUUID();
function observe(child: ChildProcess) {
  for (const stream of [child.stdout, child.stderr]) {
    let tail = "";
    stream?.on("data", (chunk) => {
      const text = tail + String(chunk);
      if (
        /CANARY|draftId|agent:[a-f0-9-]{36}|0900000234|trackChoiceId|returnChoiceId|Bearer |redis:\/\//i.test(
          text,
        )
      )
        leaked = true;
      tail = text.slice(-40);
    });
  }
}
let accounts: { x: string; y: string; password: string };
async function ready(child: ChildProcess) {
  const [result] = await Promise.race([once(child, "message"), once(child, "exit")]);
  if (!result?.ready) throw Error("Isolated server failed to start");
  return result;
}
async function control(command: string) {
  const reply = once(nest, "message");
  nest.send(command);
  return (await reply)[0];
}
test.beforeAll(async () => {
  if (!process.env.AGENT_TEST_KEY) throw Error("Use playwright.agent-wishlist.config.ts");
  nest = fork(disabled ? "test/order-server.ts" : "test/wishlist-server.ts", [], {
    silent: true,
    cwd: resolve("../backend"),
    execArgv: ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"],
    env: { ...process.env, NODE_ENV: "test" },
  });
  observe(nest);
  const setup = await ready(nest);
  accounts = setup.accounts;
  if (disabled && process.env.WISH_WITH_ORDERS !== "1") await control("disable");
  next = fork("tests/fixtures/order-next.cjs", [], {
    silent: true,
    env: {
      ...process.env,
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_DIST_DIR: dist,
      SITE_URL: origin,
      BACKEND_API_BASE_URL: "http://127.0.0.1:3117/api/v1",
      NEXT_FONT_GOOGLE_MOCKED_RESPONSES: resolve("tests/fixtures/agent-fonts.cjs"),
      AGENT_ORDER_LAB: process.env.WISH_WITH_ORDERS ?? "0",
      AGENT_WISHLIST_LAB: disabled ? "0" : "1",
      P08_LOCAL_PASS: undefined,
      PGPASSWORD: undefined,
      SESSION_REDIS_URL: setup.redis,
      SESSION_KEY_PREFIX: setup.prefix,
      SESSION_MAX_AGE_SECONDS: "900",
    },
  });
  observe(next);
  await ready(next);
});
test.afterAll(async () => {
  for (const child of [next, nest])
    if (child?.connected) {
      const exit = once(child, "exit");
      child.disconnect();
      await exit;
    }
});
const post = (c: BrowserContext, url: string, data: object) =>
  c.request.post(origin + url, { headers: { origin }, data });
async function login(c: BrowserContext, email: string) {
  const res = await post(c, "/api/auth/login", { email, password: accounts.password });
  expect(res.status()).toBe(200);
}
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });

export { accounts, origin, login, button, post, control, disabled, leaked };
