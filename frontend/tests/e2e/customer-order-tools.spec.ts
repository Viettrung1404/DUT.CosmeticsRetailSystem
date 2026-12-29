import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
const origin = "http://127.0.0.1:3118";
const path = "/api/agent/chat";
let nest: ChildProcess, next: ChildProcess;
let leaked = false;
const dist = ".next-e2e/orders-" + randomUUID();
function observe(child: ChildProcess) {
  for (const stream of [child.stdout, child.stderr]) {
    let tail = "";
    stream?.on("data", (chunk) => {
      const text = tail + String(chunk);
      if (/CANARY|0900000234|trackChoiceId|returnChoiceId|Bearer |redis:\/\//i.test(text))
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
  if (!process.env.AGENT_TEST_KEY) throw Error("Use playwright.agent-orders.config.ts");
  nest = fork("test/order-server.ts", [], {
    silent: true,
    cwd: resolve("../backend"),
    execArgv: ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"],
    env: { ...process.env, NODE_ENV: "test" },
  });
  observe(nest);
  const setup = await ready(nest);
  accounts = setup.accounts;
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
      AGENT_ORDER_LAB: "1",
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
const list = "Xem đơn hàng của tôi";
const track = "Theo dõi O1";
test("ORD-01–06 two customers, independent tabs, logout during tracking", async ({ browser }) => {
  const x = await browser.newContext(),
    y = await browser.newContext();
  let guest = 0;
  for (const c of [x, y]) {
    await c.route("**/*", (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    c.on("request", (r) => {
      if (r.method() === "POST" && r.url().includes("/agent/public/chat")) guest++;
    });
  }
  const start = { message: list, requestId: "same" };
  expect((await post(x, path, start)).status()).toBe(401);
  const guestPage = await x.newPage();
  await guestPage.goto(origin + "/assisted-shopping");
  await expect(guestPage.getByRole("textbox")).toBeVisible();
  await expect(button(guestPage, list)).toHaveCount(0);
  await guestPage.close();
  await login(x, accounts.x);
  const rejected = await post(x, path + "?x=ORDER_CANARY", start);
  expect(rejected.status()).toBe(400);
  expect(await rejected.json()).toEqual({ code: "INVALID_INPUT" });
  expect(rejected.headers()["cache-control"]).toContain("no-store");
  await login(y, accounts.y);
  const [a, b, tab] = await Promise.all([x.newPage(), y.newPage(), x.newPage()]);
  for (const page of [a, b, tab]) {
    await page.goto(origin + "/assisted-shopping");
    await expect(button(page, list)).toBeVisible();
    if (page === a) await page.route("**/api/agent/chat", (r) => r.abort(), { times: 1 });
    await button(page, list).click();
    if (page === a) await button(page, "Thử lại").click();
    await expect(button(page, track)).toBeVisible();
  }
  await expect(a.getByRole("region", { name: "Đơn hàng riêng" })).toContainText("Đã giao");
  await expect(b.getByRole("region", { name: "Đơn hàng riêng" })).toContainText("Đang giao");
  const first = await (await post(x, path, start)).json();
  const stale = {
    choiceId: first.orders[0].trackChoiceId,
    requestId: "choose",
    threadId: first.threadId,
    version: first.version,
  };
  const invalid = await post(y, path, stale);
  expect(invalid.status()).toBe(404);
  expect(await invalid.json()).toEqual({ code: "ORDER_UNAVAILABLE" });
  expect(invalid.headers()["cache-control"]).toContain("no-store");
  await button(a, track).click();
  await expect(a.getByText(/Chuyến 2/)).toBeVisible();
  await button(a, "Điều kiện trả O1").click();
  await expect(a.getByText(/Đổi ý/)).toBeVisible();
  await expect(a.getByText(/Hết hạn/)).toBeVisible();
  await expect(a.getByText(/Đã yêu cầu trả hết/)).toBeVisible();
  await control("hold");
  await button(tab, track).click();
  await control("entered");
  expect(await control("index")).toEqual([1, 1]);
  const logout = await post(x, "/api/auth/logout", {});
  expect(await logout.json()).toEqual({ revoked: false });
  expect(await control("keys")).toEqual([0, 2]);
  expect(await control("index")).toEqual([0, 1]);
  expect(await control("stale")).toBe(401);
  expect(await control("index")).toEqual([0, 1]);
  for (const request of [start, stale, { ...stale, choiceId: first.orders[0].returnChoiceId }]) {
    const guestResponse = await post(x, path, request);
    expect(guestResponse.status()).toBe(401);
    expect(await guestResponse.json()).toEqual({ code: "SESSION_EXPIRED" });
    expect(guestResponse.headers()["cache-control"]).toBe("private, no-store");
  }
  await login(x, accounts.y);
  await control("release");
  await expect(a.getByText(/Đổi ý/)).toHaveCount(0);
  await expect(button(tab, track)).toHaveCount(0);
  await button(tab, list).click();
  await expect(tab.getByRole("region", { name: "Đơn hàng riêng" })).toContainText("Đang giao");
  await expect(tab.getByText(/Chuyến 2/)).toHaveCount(0);
  expect((await post(x, path, stale)).status()).toBe(404);
  await tab.goto("about:blank");
  await tab.goBack();
  await expect(button(tab, list)).toBeVisible();
  await expect(button(tab, track)).toHaveCount(0);
  expect(
    await tab.evaluate(() =>
      [...Object.values(localStorage), ...Object.values(sessionStorage)].some((v) =>
        /CANARY|trackChoiceId|returnChoiceId/.test(v),
      ),
    ),
  ).toBe(false);
  await control("revoke");
  await button(b, track).click();
  await expect(b.getByText(/Vui lòng đăng nhập lại/)).toBeVisible();
  await expect(button(b, track)).toHaveCount(0);
  // An APIRequestContext doesn't abort on the tab's login change. Check
  // the response itself as well as the absence of stale browser content.
  await login(x, accounts.x);
  const again = await (await post(x, path, start)).json();
  await control("hold");
  const pending = post(x, path, {
    ...stale,
    choiceId: again.orders[0].trackChoiceId,
    threadId: again.threadId,
    version: again.version,
  });
  await control("entered");
  expect(await (await post(x, "/api/auth/logout", {})).json()).toEqual({ revoked: false });
  await control("release");
  const expired = await pending;
  expect(expired.status()).toBe(401);
  expect(await expired.json()).toEqual({ code: "SESSION_EXPIRED" });
  await login(x, accounts.x);
  expect(await control("counts")).toMatchObject({ track: 3, rma: 1, public: 0, sdk: [0, 0, 0] });
  // Replace X directly with a fresh login of X. Do not log out, or the
  // missing-cookie path would hide errors in session replacement.
  const old = await (await post(x, path, start)).json();
  const pick = {
    requestId: "rotate",
    threadId: old.threadId,
    version: old.version,
    choiceId: old.orders[0].trackChoiceId,
  };
  await control("hold");
  const inFlight = post(x, path, pick);
  await control("entered");
  await login(x, accounts.x);
  await control("release");
  const stopped = await inFlight;
  expect(stopped.status()).toBe(401);
  expect(await stopped.json()).toEqual({ code: "SESSION_EXPIRED" });
  for (const choiceId of [old.orders[0].trackChoiceId, old.orders[0].returnChoiceId, "unknown"]) {
    const denied = await post(x, path, { ...pick, choiceId });
    expect(denied.status()).toBe(404);
    expect(await denied.json()).toEqual({ code: "ORDER_UNAVAILABLE" });
    for (const name of ["cache-control", "vary", "referrer-policy", "content-type"])
      expect(denied.headers()[name]).toBe(invalid.headers()[name]);
  }
  const fresh = await post(x, path, start);
  expect(fresh.status()).toBe(200);
  expect((await fresh.json()).threadId === old.threadId).toBe(false);
  await control("disable");
  const off = await post(x, path, start);
  expect(off.status()).toBe(503);
  expect(await off.json()).toEqual({ code: "AGENT_DISABLED" });
  const native = await x.newPage();
  const received = native.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/account/orders",
  );
  await native.goto(origin + "/account/orders");
  expect((await received).status()).toBe(200);
  await expect(native.locator(".order-card")).toHaveCount(7);
  await native.goto(origin + "/order-tracking");
  await expect(native.getByPlaceholder("VD: ORD202610270010")).toHaveValue("");
  await expect(native.getByPlaceholder("VD: 0900000108")).toHaveValue("");
  await native.close();
  expect(guest).toBe(0);
  expect(leaked).toBe(false);
  const trace = readFileSync(resolve(dist, "dev/trace"), "utf8");
  expect(trace.length).toBeGreaterThan(0);
  expect(
    /ORDER_CANARY|0900000234|trackChoiceId|returnChoiceId|Bearer |redis:\/\//.test(trace),
  ).toBe(false);
  expect(await control("counts")).toMatchObject({ track: 4, rma: 1, public: 0, sdk: [0, 0, 0] });
  await x.close();
  await y.close();
});
