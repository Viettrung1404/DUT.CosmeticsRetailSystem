import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import {
  accounts,
  origin,
  login,
  button,
  post,
  control,
  disabled,
  leaked,
} from "../fixtures/agent-clients/browser";
if (disabled) {
  test("WISH-02/06 disabled for authenticated customer with or without ORD", async ({
    browser,
  }) => {
    const x = await browser.newContext();
    await x.route("**/*", (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    await login(x, accounts.x);
    const page = await x.newPage();
    await page.goto(origin + "/assisted-shopping");
    await page.getByRole("button", { name: /Tìm hai serum/ }).click();
    await expect(page.getByTestId("answer")).toContainText("Serum B");
    await expect(button(page, "Lưu yêu thích")).toHaveCount(0);
    await expect(button(page, "Xem đơn hàng của tôi")).toHaveCount(
      Number(process.env.WISH_WITH_ORDERS === "1"),
    );
    const before = await control("counts");
    for (const action of ["wishlist/chat", "confirm", "cancel"]) {
      const res = await post(x, "/api/agent/" + action, { draftId: randomUUID() });
      expect(res.status()).toBe(503);
      expect(await res.json()).toEqual({ code: "AGENT_DISABLED" });
      expect(res.headers()["cache-control"]).toContain("no-store");
    }
    expect(await control("counts")).toEqual(before);
    expect(leaked).toBe(false);
    await x.close();
  });
} else
  test("WISH-01–06 draft, OK, lost reply, retry, cancel and logout", async ({ browser }) => {
    const x = await browser.newContext(),
      y = await browser.newContext();
    const attempts: { url: string; data: unknown }[] = [];
    for (const c of [x, y]) {
      await c.route("**/*", (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      );
      c.on("request", (r) => {
        if (
          ["PUT", "POST", "DELETE"].includes(r.method()) &&
          /\/api\/(agent|wishlist|cart|payment)/.test(r.url())
        )
          attempts.push({ url: new URL(r.url()).pathname, data: r.postDataJSON() });
      });
    }
    await login(x, accounts.x);
    await login(y, accounts.y);
    const a = await x.newPage(),
      tab = await x.newPage(),
      b = await y.newPage();
    for (const p of [a, tab, b]) await p.goto(origin + "/assisted-shopping");
    const create = async (p: Page) => {
      await button(p, "Bắt đầu lại").click();
      await p.getByRole("button", { name: /Tìm hai serum/ }).click();
      await button(p, "Lưu yêu thích").click();
      const send = async (text: string) => {
        await p.getByLabel("Tin nhắn yêu thích").fill(text);
        await button(p, "Gửi riêng").click();
      };
      const response = p.waitForResponse(
        (r) =>
          r.url().endsWith("/wishlist/chat") &&
          r.request().postDataJSON().message.includes("thứ hai"),
      );
      await send("Lưu sản phẩm thứ hai");
      const draft = await (await response).json();
      await expect(p.getByText("Lưu Serum B vào danh sách yêu thích?")).toBeVisible();
      return { draftId: draft.draftId, send };
    };
    const ord = process.env.WISH_WITH_ORDERS === "1";
    if (ord) {
      await button(a, "Xem đơn hàng của tôi").click();
      await expect(button(a, "Theo dõi O1")).toBeVisible();
    } else await expect(button(a, "Xem đơn hàng của tôi")).toHaveCount(0);
    const d = await create(a);
    const old = attempts.length;
    await d.send("OK");
    await expect(a.getByText(/Hãy dùng nút/)).toBeVisible();
    await expect(button(a, "Xác nhận lưu")).toBeEnabled();
    expect(await control("counts")).toMatchObject({ added: 0, change: 0, receipts: 0 });
    const card = a.getByRole("region", { name: "Lưu yêu thích riêng" });
    await card.screenshot({ path: "test-results/wish-card.png" });
    await a.route(
      "**/api/agent/confirm",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await button(a, "Xác nhận lưu").dblclick();
    await expect(card).toContainText("Chưa xác minh được kết quả");
    await button(a, "Thử lại").click();
    await expect(card).toContainText("Đã xác nhận lưu lúc");
    expect(attempts.slice(old).map((t) => t.url)).toEqual([
      "/api/agent/wishlist/chat",
      "/api/agent/confirm",
      "/api/agent/confirm",
    ]);
    expect(
      attempts
        .slice(-2)
        .every((t) => JSON.stringify(t.data) === JSON.stringify({ draftId: d.draftId })),
    ).toBe(true);
    expect(await control("counts")).toMatchObject({
      added: 1,
      removed: 0,
      updated: 0,
      receipts: 1,
      change: 1,
      work: 1,
      extra: 0,
    });
    const check = await post(x, "/api/agent/cancel", { draftId: d.draftId });
    expect(check.status()).toBe(409);
    expect((await check.json()).code).toBe("ALREADY_CONFIRMED");
    const bad = await post(x, "/api/agent/confirm?x=CANARY", { draftId: d.draftId });
    expect(bad.status()).toBe(400);
    const yd = await create(b);
    expect((await post(y, "/api/agent/confirm", { draftId: d.draftId })).status()).toBe(404);
    await button(b, "Hủy").click();
    await expect(b.getByText(/Đã hủy yêu cầu/)).toBeVisible();
    expect((await post(y, "/api/agent/confirm", { draftId: yd.draftId })).status()).toBe(409);
    if (ord) {
      await button(a, "Theo dõi O1").click();
      await expect(a.getByText(/Chuyến 2/)).toBeVisible();
    }
    const tabDraft = await create(tab);
    expect((await post(x, "/api/agent/confirm", { draftId: tabDraft.draftId })).status()).toBe(200);
    await button(tab, "Hủy").click();
    await expect(tab.getByText("Đã xác nhận trước đó. Không thể hủy.")).toBeVisible();
    await expect(tab.getByText(/Đã hủy yêu cầu/)).toHaveCount(0);
    const before = await create(tab);
    await control("off");
    expect((await post(x, "/api/agent/confirm", { draftId: before.draftId })).status()).toBe(503);
    await control("on");
    expect((await post(x, "/api/agent/confirm", { draftId: before.draftId })).status()).toBe(404);
    const link = a.getByRole("link", { name: "Mở Yêu thích" });
    await expect(link).toHaveAttribute("href", "/wishlist");
    const list = await x.newPage();
    await list.goto(origin + "/wishlist");
    await expect(list.getByRole("heading", { name: "Serum B" })).toBeVisible();
    await list.close();
    // Finish compiling the native page before opening a fresh private turn.
    await create(tab);
    await expect(button(tab, "Hủy")).toBeEnabled();
    let delivered!: () => void, release!: () => void;
    const seen = new Promise<void>((r) => (delivered = r)),
      hold = new Promise<void>((r) => (release = r));
    await tab.route(
      "**/api/agent/cancel",
      async (r) => {
        const response = await r.fetch();
        expect(response.status()).toBe(200);
        delivered();
        await hold;
        await r.fulfill({ response });
      },
      { times: 1 },
    );
    await button(tab, "Hủy").click();
    await seen;
    await post(x, "/api/auth/logout", {});
    await login(x, accounts.y);
    release();
    await expect(tab.getByText(/Đã hủy yêu cầu/)).toHaveCount(0);
    for (const ctx of [x, y])
      expect((await ctx.cookies()).some((c) => c.name.includes("guest-wishlist"))).toBe(false);
    await expect(button(tab, "Xác nhận lưu")).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await expect(tab.getByText(/Đã hủy yêu cầu/)).toHaveCount(0);
    expect(attempts.filter((t) => !t.url.startsWith("/api/agent/"))).toEqual([]);
    expect(await control("counts")).toMatchObject({
      added: 1,
      change: 2,
      work: 2,
      receipts: 2,
      cart: 0,
      extra: 0,
      sdk: [0, 0, 0],
    });
    expect(leaked).toBe(false);
    await x.close();
    await y.close();
  });
