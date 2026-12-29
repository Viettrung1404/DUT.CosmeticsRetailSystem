import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  accounts,
  origin,
  button,
  control,
  login,
  post,
  leaked,
} from "../fixtures/agent-clients/browser";
import { samples } from "../fixtures/agent-clients/samples";
const dist = resolve("../mobile/dist-agent-test");
const assets = new Map<string, string>([["/agent-expo", resolve(dist, "index.html")]]);
for (const entry of readdirSync(resolve(dist, "_expo/static/js/web"))) {
  if (/^[\w-]+\.js$/.test(entry))
    assets.set("/_expo/static/js/web/" + entry, resolve(dist, "_expo/static/js/web", entry));
}
if (
  ![...assets.values()].some(
    (p) => p.endsWith(".js") && readFileSync(p, "utf8").includes("CustomerAgentScreen"),
  )
)
  throw Error("Missing Expo lab export");
const shop = "Tìm hai serum dưới 300k";
const list = "Xem đơn hàng của tôi";
function latch() {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { release, wait };
}
async function sandbox(c: BrowserContext) {
  let outside = 0,
    refresh = 0;
  await c.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== origin) {
      outside++;
      return r.abort();
    }
    if (url.pathname.includes("/auth/refresh")) refresh++;
    const file = assets.get(url.pathname);
    if (file && !url.search && r.request().method() === "GET")
      return r.fulfill({
        path: file,
        contentType: file.endsWith(".js") ? "application/javascript" : "text/html",
      });
    return r.continue();
  });
  return () => {
    expect(outside).toBe(0);
    expect(refresh).toBe(0);
    expect(leaked).toBe(false);
  };
}
async function send(p: Page, message: string, privateChat = false) {
  await p
    .getByLabel(privateChat ? "Tin nhắn yêu thích" : "Tin nhắn", { exact: true })
    .fill(message);
  await button(p, privateChat ? "Gửi riêng" : "Gửi").click();
}
for (const [client, path, width] of [
  ["web", "/assisted-shopping", 320],
  ["expo", "/agent-expo", 390],
] as const) {
  async function open(c: BrowserContext) {
    const p = await c.newPage();
    await p.setViewportSize({ width, height: 740 });
    await p.goto(origin + path);
    await expect(button(p, "Bắt đầu lại")).toBeVisible();
    return p;
  }
  test(client + " UI-01/02/03/04/05/06 fixture", async ({ browser }) => {
    const c = await browser.newContext();
    const clean = await sandbox(c);
    await login(c, accounts.x);
    const p = await open(c),
      other = await open(c);
    const before = await control("counts");
    const attempts: unknown[] = [];
    let kind: keyof typeof samples = "results";
    let code = 200;
    const gate = latch();
    await c.route("**/api/agent/**", async (route) => {
      const req = route.request(),
        body = req.postDataJSON();
      attempts.push(body);
      const name = kind;
      if (attempts.length === 1) await gate.wait;
      if (code === 401) return route.fulfill({ status: 401, body: "invalid" });
      if (code === 429)
        return route.fulfill({
          status: 429,
          headers: { "Retry-After": "2" },
          json: { code: "RATE_LIMITED" },
        });
      if (code === 504) return route.fulfill({ status: 504, json: { code: "REQUEST_TIMEOUT" } });
      if (code === 0) return route.abort();
      const sample = samples[name];
      const data = { ...(sample.data as Record<string, unknown>) };
      if ("requestId" in data) data.requestId = body.requestId;
      if ("threadId" in data) {
        data.version = (body.version ?? 0) + 1;
        data.expiresAt = new Date(Date.now() + 240000).toISOString();
        if (name === "ready") delete data.expiresAt;
      }
      await route.fulfill({ status: sample.status, json: data });
    });
    await p.getByLabel("Tin nhắn", { exact: true }).fill(shop);
    await button(p, "Gửi").evaluate((el) => {
      (el as HTMLElement).click();
      (el as HTMLElement).click();
    });
    await expect(p.getByText("Đang kiểm tra…", { exact: true })).toBeVisible();
    await expect.poll(() => attempts.length).toBe(1);
    gate.release();
    await expect(p.getByTestId("answer")).toContainText("290.000");
    await expect(button(p, "Lưu yêu thích")).toBeVisible();
    kind = "empty";
    await send(p, shop);
    await expect(p.getByTestId("answer")).toContainText("Không tìm thấy");
    await expect(button(p, "Lưu yêu thích")).toHaveCount(0);
    for (const [k, text] of [
      ["comparison", "Chưa có thông tin thành phần"],
      ["clarify", "Hỏi mua"],
      ["stock", "Còn hàng"],
      ["unknown", "Xem sản phẩm"],
      ["policy", "Giữ nguyên niêm phong."],
    ] as const) {
      kind = k;
      await send(p, "Đổi trả thế nào?");
      await expect(p.getByTestId("answer")).toContainText(text);
    }
    // Browser-level destination; the approved article itself is checked by K16 and K19–22.
    const link =
      client === "web"
        ? p.getByRole("link", { name: "Đổi trả", exact: true })
        : button(p, "Đổi trả");
    await expect(link).toBeVisible();
    const destination = p.waitForRequest(
      (r) => r.isNavigationRequest() && r.url() === origin + "/faq",
    );
    await link.click();
    await destination;
    await expect(p).toHaveURL(origin + "/faq");
    await expect(p.locator("h1")).toContainText("Câu Hỏi Thường Gặp");
    await p.goto(origin + path);
    await expect(button(p, "Bắt đầu lại")).toBeVisible();
    kind = "outside";
    await send(p, "Đổi trả thế nào?");
    await expect(button(p, "Gửi lại")).toBeVisible();
    await expect(p.getByTestId("answer")).toHaveCount(0);
    await button(p, "Bắt đầu lại").click();
    kind = "pending";
    const typed = p.getByLabel("Tin nhắn", { exact: true });
    await typed.fill("thử lại");
    await typed.press("Enter");
    await expect(p.getByText(/Yêu cầu vẫn đang được xử lý/)).toBeVisible();
    await expect(p.getByTestId("answer")).toHaveCount(0);
    code = 429;
    await button(p, "Gửi lại").click();
    await expect(button(p, "Gửi lại")).toBeDisabled();
    code = 504;
    await button(p, "Gửi lại").click();
    await expect(button(p, "Gửi lại")).toBeEnabled();
    code = 0;
    await button(p, "Gửi lại").click();
    await expect(button(p, "Gửi lại")).toBeEnabled();
    code = 200;
    kind = "results";
    await button(p, "Gửi lại").click();
    await expect(button(p, "Lưu yêu thích")).toBeVisible();
    expect(new Set(attempts.slice(-5).map((a) => JSON.stringify(a))).size).toBe(1);
    // A late success cannot replace a newer request while it is still outstanding.
    // Hold delivery AFTER the browser receives each fixture. This avoids tying
    // two concurrent requests to the same Playwright route handler lifetime.
    await p.evaluate(() => {
      const original = window.fetch.bind(window);
      const pending = new Map<string, () => void>();
      Object.assign(window, { pending });
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (typeof init?.body === "string" && String(input).endsWith("/public/chat")) {
          const { message } = JSON.parse(init.body);
          if (["old selection", "new selection", "cũ"].includes(message))
            await new Promise<void>((resolve) => pending.set(message, resolve));
        }
        return response;
      };
    });
    const waitDelivery = (name: string) =>
      p.waitForFunction(
        (k) => (window as Window & { pending?: Map<string, () => void> }).pending?.has(k),
        name,
      );
    const deliver = (name: string) =>
      p.evaluate(async (k) => {
        const pending = (window as Window & { pending?: Map<string, () => void> }).pending!;
        pending.get(k)!();
        pending.delete(k);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, name);
    await send(p, "old selection");
    await waitDelivery("old selection");
    await button(p, "Bắt đầu lại").click();
    kind = "empty";
    await send(p, "new selection");
    await waitDelivery("new selection");
    await deliver("old selection");
    await expect(p.getByText("Đang kiểm tra…", { exact: true })).toBeVisible();
    await expect(p.getByTestId("answer")).toHaveCount(0);
    await deliver("new selection");
    await expect(p.getByTestId("answer")).toContainText("Không tìm thấy");
    code = 401;
    await send(p, "cũ");
    await waitDelivery("cũ");
    await button(p, "Bắt đầu lại").click();
    code = 200;
    kind = "results";
    await send(p, shop);
    await expect(button(p, "Lưu yêu thích")).toBeVisible();
    await deliver("cũ");
    await expect(button(p, "Lưu yêu thích")).toBeVisible();
    for (const tab of [p, other]) {
      kind = "orders";
      await button(tab, list).click();
      await expect(button(tab, "Theo dõi O1")).toBeVisible();
      if (tab === other) {
        kind = "results";
        await send(tab, shop);
        await expect(button(tab, "Lưu yêu thích")).toBeVisible();
      }
      kind = "ready";
      await button(tab, "Lưu yêu thích").click();
      await expect(tab.getByLabel("Tin nhắn yêu thích")).toBeVisible();
      kind = "draft";
      await send(tab, "Lưu sản phẩm thứ hai", true);
      await expect(button(tab, "Xác nhận lưu")).toBeEnabled();
      await tab.getByLabel("Tin nhắn yêu thích").fill("PRIVATE_CANARY");
    }
    // The other tab has its own pending draft. Losing the ACK must never enable the opposite action.
    const beforeDecision = attempts.length;
    const hold = latch(),
      started = latch();
    await p.route(
      "**/api/agent/confirm",
      async (route) => {
        attempts.push(route.request().postDataJSON());
        started.release();
        await hold.wait;
        await route.abort();
      },
      { times: 1 },
    );
    await button(p, "Xác nhận lưu").click();
    await started.wait;
    await expect(button(p, "Hủy")).toBeDisabled();
    await expect(button(p, "Xác nhận lưu")).toBeDisabled();
    hold.release();
    await expect(button(p, "Thử lại")).toBeEnabled();
    await expect(button(p, "Hủy")).toHaveCount(0);
    kind = "saved";
    await button(p, "Thử lại").click();
    await expect(p.getByText(/Đã xác nhận lưu lúc/)).toBeVisible();
    expect(attempts.length - beforeDecision).toBe(2);
    expect(JSON.stringify(attempts.at(-2)) === JSON.stringify(attempts.at(-1))).toBe(true);
    const previous = attempts.length;
    code = 401;
    if (client === "web") await button(p, "Theo dõi O1").click();
    else await button(other, "Hủy").click();
    for (const tab of [p, other]) {
      await expect(tab.getByText("Vui lòng đăng nhập lại", { exact: true })).toBeVisible();
      await expect(button(tab, "Hủy")).toHaveCount(0);
      await expect(tab.getByText(/Đã xác nhận lưu lúc/)).toHaveCount(0);
      await expect(button(tab, "Theo dõi O1")).toHaveCount(0);
      expect(
        await tab.evaluate(() =>
          [
            document.body.textContent,
            ...Object.values(localStorage),
            ...Object.values(sessionStorage),
          ]
            .join("")
            .includes("PRIVATE_CANARY"),
        ),
      ).toBe(false);
    }
    await post(c, "/api/auth/logout", {});
    await login(c, accounts.x);
    await expect(button(p, list)).toBeVisible();
    expect(attempts.length).toBe(previous + 1);
    code = 200;
    // Exact status, operation and scope after a clean login.
    for (const [status, failure, expected] of [
      [409, "CANCELLED", "Nháp đã bị hủy."],
      [409, "ALREADY_CONFIRMED", "Đã xác nhận trước đó. Không thể hủy."],
      [410, "DRAFT_EXPIRED", "Nháp đã hết hạn. Vui lòng chọn lại."],
      [404, "DRAFT_UNAVAILABLE", "Lựa chọn không còn hiệu lực. Hãy xem lại danh sách."],
      [503, "SESSION_UNAVAILABLE", "Chưa xác minh được kết quả."],
      [
        403,
        "CUSTOMER_REQUIRED",
        "Không thể xác nhận phiên. Vui lòng cho phép cookie hoặc mở tìm kiếm.",
      ],
    ] as const) {
      await button(p, "Bắt đầu lại").click();
      kind = "results";
      await send(p, shop);
      await expect(button(p, "Lưu yêu thích")).toBeVisible();
      kind = "ready";
      await button(p, "Lưu yêu thích").click();
      await expect(p.getByLabel("Tin nhắn yêu thích")).toBeVisible();
      kind = "draft";
      await send(p, "Lưu sản phẩm thứ hai", true);
      const cancel = failure === "ALREADY_CONFIRMED";
      await p.route(
        "**/api/agent/" + (cancel ? "cancel" : "confirm"),
        (r) => r.fulfill({ status, json: { code: failure } }),
        { times: 1 },
      );
      await button(p, cancel ? "Hủy" : "Xác nhận lưu").click();
      await expect(p.getByText(expected, { exact: true })).toBeVisible();
      await expect(button(p, "Thử lại")).toHaveCount(status === 503 ? 1 : 0);
      await expect(button(p, "Hủy")).toHaveCount(0);
      await expect(p.getByText(/Lưu Serum B vào/)).toHaveCount(0);
    }
    expect((await control("counts")).requests).toEqual(before.requests);
    clean();
    await c.close();
  });
  test(client + " UI-01–06 BFF and Nest", async ({ browser }) => {
    const c = await browser.newContext();
    const clean = await sandbox(c);
    // Both clients must see the two shipments of X. Y has no shipment in order-lab.
    await login(c, accounts.x);
    const p = await open(c);
    const before = await control("counts");
    const requests: string[] = [];
    p.on("request", (r) => {
      if (r.url().startsWith(origin + "/api/agent/"))
        requests.push(r.url().slice((origin + "/api/agent/").length));
    });
    await send(p, shop);
    const answer = p.getByTestId("answer");
    await expect(answer).toContainText("Serum B");
    await expect(answer).toContainText("290.000");
    await answer.screenshot({ path: test.info().outputPath(client + "-public.png") });
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await send(p, "Chai thứ hai ở Đà Nẵng còn không?");
    await expect(button(p, "15 ml")).toBeVisible();
    expect((await control("counts")).stock).toBe(before.stock);
    await button(p, "30 ml").click();
    await expect(answer).toContainText("Còn hàng");
    await expect(answer).toContainText("Serum B");
    await expect(answer).toContainText("Đà Nẵng");
    expect(await control("counts")).toMatchObject({ stock: before.stock + 1, selectedB30: true });
    await button(p, list).click();
    await button(p, "Theo dõi O1").click();
    await expect(p.getByText(/Chuyến 2/)).toBeVisible();
    for (const action of ["Hủy", "Xác nhận lưu"]) {
      await button(p, "Bắt đầu lại").click();
      await send(p, shop);
      await button(p, "Lưu yêu thích").click();
      await send(p, "Lưu sản phẩm thứ hai", true);
      await expect(
        p.getByText("Lưu Serum B vào danh sách yêu thích?", { exact: true }),
      ).toBeVisible();
      await button(p, action).click();
      await expect(
        p.getByText(action === "Hủy" ? /Đã hủy yêu cầu lúc/ : /Đã xác nhận lưu lúc/),
      ).toBeVisible();
    }
    const after = await control("counts");
    for (const [path, n] of Object.entries({
      "public/chat": 5,
      chat: 2,
      "wishlist/chat": 4,
      confirm: 1,
      cancel: 1,
    })) {
      expect(after.requests[path] - before.requests[path]).toBe(n);
      expect(requests.filter((r) => r === path)).toHaveLength(path === "public/chat" ? n + 1 : n);
    }
    expect(after.change - before.change).toBe(1);
    expect(after.receipts - before.receipts).toBe(1);
    expect(after.sdk).toEqual([0, 0, 0]);
    await post(c, "/api/auth/logout", {});
    await login(c, accounts.y);
    await expect(p.getByText(/Đã xác nhận lưu lúc/)).toHaveCount(0);
    await expect(p.getByText(/Chuyến 2/)).toHaveCount(0);
    expect(requests).toHaveLength(14);
    await button(p, list).click();
    await button(p, "Theo dõi O1").click();
    await expect(p.getByText("Chưa có dữ liệu chuyến.", { exact: true })).toBeVisible();
    await expect(p.getByText(/Chuyến 2/)).toHaveCount(0);
    expect((await control("counts")).requests.chat - after.requests.chat).toBe(2);
    clean();
    await c.close();
  });
}
