import { test, expect, type Page } from "@playwright/test";
import { build, type Rollup } from "vite";
import { resolve } from "node:path";

let script: string;
test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: "error",
    resolve: { alias: { "@": resolve("src") } },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: resolve("tests/fixtures/agent-history/browser.ts"),
        formats: ["iife"],
        name: "HistoryTest",
      },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result) as Rollup.RollupOutput;
  script = output.output.find((entry) => entry.type === "chunk")!.code;
});
test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost:3197") return route.abort();
    if (url.pathname === "/app.js")
      return route.fulfill({ contentType: "application/javascript; charset=utf-8", body: script });
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: '<meta charset="utf-8"><div id="root"></div><script src="/app.js"></script>',
    });
  });
  await page.goto("http://localhost:3197/faq");
});
const history = (page: Page) => page.getByTestId("history");
const turns = async (page: Page) => JSON.parse((await history(page).textContent())!);
async function send(page: Page) {
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByTestId("error")).toHaveText("");
  await expect(history(page)).not.toHaveText("[]");
}

test("reload restores the transcript and continues the same thread without replay", async ({
  page,
}) => {
  await send(page);
  const before = await turns(page);
  await page.reload();
  await expect(history(page)).toHaveText(JSON.stringify(before));
  expect(await page.evaluate(() => window.requests)).toEqual([]);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(async () => (await turns(page)).length).toBe(2);
  expect(await page.evaluate(() => window.requests[0])).toMatchObject({
    threadId: "thread-test",
    version: 1,
  });
});
test("opening a product preserves chat after a full page navigation", async ({ page }) => {
  await send(page);
  const before = await turns(page);
  await page.getByRole("link", { name: "Product" }).click();
  await expect(page).toHaveURL(/\/products\/serum$/);
  await expect(history(page)).toHaveText(JSON.stringify(before));
});
test("explicit reset stays empty after reload", async ({ page }) => {
  await send(page);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.reload();
  await expect(history(page)).toHaveText("[]");
});
test("another login cannot restore the previous transcript", async ({ page, context }) => {
  await send(page);
  await context.addCookies([
    { name: "glowup-order-epoch", value: "other-login", url: "http://localhost:3197" },
  ]);
  await page.reload();
  await expect(history(page)).toHaveText("[]");
});
test("thread expiry keeps text but starts a new thread on the next send", async ({ page }) => {
  await page.clock.install();
  await send(page);
  await page.clock.fastForward(900_001);
  await expect.poll(async () => (await turns(page)).length).toBe(1);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(async () => (await turns(page)).length).toBe(2);
  expect(await page.evaluate(() => window.requests[1])).not.toHaveProperty("threadId");
});

test("session invalidation removes history immediately and after reload", async ({ page }) => {
  await send(page);
  await page.getByRole("button", { name: "Invalidate", exact: true }).click();
  await expect(history(page)).toHaveText("[]");
  await page.reload();
  await expect(history(page)).toHaveText("[]");
});

test("blocked storage keeps chat usable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw Error("blocked");
      },
    });
  });
  await page.reload();
  await send(page);
  await page.reload();
  await expect(history(page)).toHaveText("[]");
  await send(page);
});
