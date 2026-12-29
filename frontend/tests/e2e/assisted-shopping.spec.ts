import { test, expect, type Page } from "@playwright/test";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
test.skip(!process.env.AGENT_TEST_KEY, "Run with playwright.agent.config.ts only");
let server: ChildProcess;
async function control(command: string) {
  const response = once(server, "message");
  server.send(command);
  return (await response)[0] as {
    sdk?: number[];
    stock: number;
    selectedB30: boolean;
    route: number;
    list: number;
    byIds: number;
    cartWrites: number;
    tickets: number;
    orders: number;
  };
}
test.beforeAll(async () => {
  server = fork("test/agent-server.ts", [], {
    cwd: resolve("../backend"),
    execArgv: ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"],
    env: { ...process.env, NODE_ENV: "test" },
  });
  expect((await Promise.race([once(server, "message"), once(server, "exit")]))[0]).toBe("ready");
});
test.afterAll(async () => {
  if (server?.connected) {
    const exited = once(server, "exit");
    server.disconnect();
    await exited;
  }
});
test.beforeEach(async ({ page }) => {
  await control("reset");
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
  );
  const response = await page.goto("/assisted-shopping");
  expect(response?.status()).toBe(200);
  await expect(page.getByText("Dữ liệu thử nghiệm")).toBeVisible();
});
const first = "Tìm hai serum dưới 300k và so sánh";
const question = "Chai thứ hai ở Đà Nẵng còn không?";
const endpoint = "**/api/agent/public/chat";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function send(page: Page, text: string) {
  await page.getByRole("textbox").fill(text);
  await button(page, "Gửi").click();
  await expect(page.getByRole("textbox")).toBeEnabled({ timeout: 15000 });
}
async function waiting(page: Page) {
  await send(page, first);
  await send(page, question);
  await expect(button(page, "30 ml")).toBeVisible();
}
test("5.2 D01 D02 D03 D04 D06 D09 search, compare, reorder and reprice", async ({ page }) => {
  await send(page, first);
  await expect(page.getByText("Serum C")).toHaveCount(0);
  expect(await control("counts")).toMatchObject({ list: 1, byIds: 0, stock: 0 });
  await expect(button(page, "So sánh")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("cards.png") });
  await send(page, "so sanh 2 loai tren");
  await expect(page.getByText(/chưa có dữ liệu thành phần/i)).toBeVisible();
  await expect(page.locator("main")).toContainText("290.000");
  await control("reverse");
  await send(page, question);
  await expect(button(page, "15 ml")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("clarify.png") });
  expect((await control("raise")).stock).toBe(0);
  await send(page, "30 ml nhé");
  const latest = page.getByTestId("answer");
  await expect(latest).toContainText("Serum B");
  await expect(latest).toContainText("320.000");
  await expect(latest).toContainText("vượt ngân sách");
  await expect(latest).toContainText("Còn hàng");
  await expect(page.locator("main")).not.toContainText("290.000");
  expect((await control("counts")).stock).toBe(1);
  await page.screenshot({ path: test.info().outputPath("stock.png") });
});
test("5.2 D05 D10 buttons bypass router and single size skips question", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await send(page, first);
  await button(page, "So sánh").click();
  await expect(page.getByText(/chưa có dữ liệu thành phần/i)).toBeVisible();
  expect((await control("counts")).route).toBe(1);
  await send(page, question);
  const n = (await control("counts")).route;
  await button(page, "15 ml").click();
  await expect(page.getByTestId("answer")).toContainText("Đã hết hàng");
  expect((await control("counts")).selectedB30).toBe(false);
  await page.screenshot({ path: test.info().outputPath("choice.png") });
  expect((await control("counts")).route).toBe(n);
  await send(page, "Chai thứ nhất ở Đà Nẵng còn không?");
  await expect(page.getByTestId("answer")).toContainText("Serum A");
  await expect(page.getByTestId("answer")).toContainText("30 ml");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("5.3 D07 D12 lost response replays, unknown retries afresh", async ({ page }) => {
  await waiting(page);
  await control("raise");
  await control("timeout");
  const ids: string[] = [];
  await page.route(endpoint, async (route) => {
    ids.push(route.request().postDataJSON().requestId);
    if (ids.length === 1) {
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await button(page, "30 ml").click();
  await expect(button(page, "Gửi lại")).toBeVisible({ timeout: 12000 });
  await button(page, "Gửi lại").click();
  await expect(button(page, "Tra lại")).toBeVisible();
  expect(ids[0]).toBe(ids[1]);
  await expect(page.getByTestId("answer")).toContainText("Chưa xác minh");
  await expect(page.getByTestId("answer")).toContainText("320.000");
  await expect(page.getByTestId("answer")).toContainText(/vượt ngân sách/i);
  await expect(page.getByTestId("answer")).not.toContainText(/Còn hàng|Đã hết hàng/i);
  expect(await control("restore")).toMatchObject({ stock: 1, selectedB30: true });
  await button(page, "Tra lại").click();
  await expect(page.getByTestId("answer")).toContainText("Còn hàng");
  expect(ids[2]).not.toBe(ids[1]);
  expect((await control("counts")).stock).toBe(2);
});
test("5.3 D08 D11 expired controls and safe fallback", async ({ page }) => {
  await waiting(page);
  await control("expire");
  await send(page, "30 ml nhé");
  await expect(page.getByTestId("answer")).toContainText("sản phẩm nào");
  await expect(button(page, "15 ml")).toHaveCount(0);
  await control("bad");
  await send(page, first);
  expect(await control("counts")).toMatchObject({ list: 1, stock: 0 });
  await expect(page.getByRole("link", { name: "Mở tìm kiếm" }).first()).toHaveAttribute(
    "href",
    "/search",
  );
  await control("offline");
  const unavailable = page.waitForResponse(
    (r) => r.url().includes("agent/public/chat") && r.status() === 503,
  );
  await page.getByRole("textbox").fill(first);
  await button(page, "Gửi").click();
  expect(await (await unavailable).json()).toEqual({ code: "SESSION_UNAVAILABLE" });
  await expect(button(page, "Gửi lại")).toBeVisible();
  await expect(page.getByRole("textbox")).toBeDisabled();
  expect(await control("counts")).toMatchObject({ list: 1, stock: 0 });
});
test("5.3 D12 cross-tab contention over HTTP", async ({ page }) => {
  const response = page.waitForResponse(
    (r) =>
      r.url().includes("agent/public/chat") &&
      r.status() === 200 &&
      r.request().postDataJSON().message === question,
  );
  await waiting(page);
  const last = await (await response).json();
  await control("hold");
  const body = {
    threadId: last.threadId,
    version: last.version,
    choiceId: last.choices[0].id,
    requestId: "one",
  };
  const post = (data: object) =>
    page.request.post("/api/agent/public/chat", {
      data,
      headers: { origin: "http://127.0.0.1:3118" },
    });
  const firstRequest = post(body);
  const challengers: unknown[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/agent/public/chat")) challengers.push(request.postDataJSON());
  });
  try {
    await expect.poll(async () => (await control("counts")).stock).toBe(1);
    expect((await post(body)).status()).toBe(202);
    const conflict = page.waitForResponse((r) => r.url().endsWith("/agent/public/chat"));
    await button(page, "30 ml").click();
    expect((await conflict).status()).toBe(409);
    expect(await (await conflict).json()).toEqual({ code: "TURN_CONFLICT" });
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Lượt này đã thay đổi");
    await expect(button(page, "Gửi lại")).toHaveCount(0);
  } finally {
    await control("release");
  }
  const winner = await firstRequest;
  expect(winner.status()).toBe(200);
  expect(await winner.json()).toMatchObject({ ml: 15, version: last.version + 1 });
  expect(challengers).toMatchObject([{ version: last.version, choiceId: last.choices[1].id }]);
  expect((await control("counts")).stock).toBe(1);
});
test("5.3 blocked cookie stops after one bootstrap retry", async ({ page }) => {
  let requests = 0;
  await page.route(endpoint, async (route) => {
    requests++;
    const response = await route.fetch();
    const headers = response.headers();
    delete headers["set-cookie"];
    await page.context().clearCookies();
    await route.fulfill({ response, headers });
  });
  await send(page, first);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("cookie");
  expect(requests).toBe(2);
  expect((await control("counts")).list).toBe(0);
});
test("5.3 delayed response cannot overwrite a reset conversation", async ({ page }) => {
  await waiting(page);
  await control("hold");
  await button(page, "30 ml").click();
  await expect.poll(async () => (await control("counts")).stock).toBe(1);
  await expect(page.getByRole("textbox")).toBeDisabled();
  await button(page, "Bắt đầu lại").click();
  const delivered = page.waitForResponse(
    (r) => r.url().includes("agent/public/chat") && r.status() === 200,
  );
  await control("release");
  await (await delivered).finished();
  await expect(page.getByText("Bạn muốn tìm serum nào?")).toBeVisible();
  await expect(page.getByTestId("answer")).toHaveCount(0);
});

test("P06 D08 two independent sessions cannot consume each other's pending selection", async ({
  page,
  browser,
}) => {
  const pending = page.waitForResponse(
    (r) =>
      r.url().includes("agent/public/chat") &&
      r.status() === 200 &&
      r.request().postDataJSON().message === question,
  );
  await waiting(page);
  const turn = await (await pending).json();
  const other = await browser.newContext({ baseURL: "http://127.0.0.1:3118" });
  try {
    await other.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
    );
    const second = await other.newPage();
    await second.goto("/assisted-shopping");
    await expect(second.getByText("Dữ liệu thử nghiệm")).toBeVisible();
    await send(second, "30 ml nhé");
    await expect(second.getByTestId("answer")).toContainText("sản phẩm nào");
    const result = await other.request.post("/api/agent/public/chat", {
      headers: { origin: "http://127.0.0.1:3118" },
      data: {
        threadId: turn.threadId,
        version: turn.version,
        requestId: "other",
        choiceId: turn.choices[1].id,
      },
    });
    expect(result.status()).toBe(200);
    const reset = await result.json();
    expect(reset).toMatchObject({ kind: "clarify", field: "product", reset: true, choices: [] });
    expect(reset.threadId).not.toBe(turn.threadId);
    expect((await control("counts")).stock).toBe(0);
  } finally {
    await other.close();
  }
  // Return to the first window and type a fresh answer after the context switch.
  const input = page.getByRole("textbox");
  await input.click();
  await input.pressSequentially("30 ml nhé");
  await expect(button(page, "Gửi")).toBeEnabled();
  await button(page, "Gửi").click();
  await expect(page.getByTestId("answer")).toContainText("Serum B");
  await expect(page.getByTestId("answer")).toContainText("Còn hàng");
  expect((await control("counts")).stock).toBe(1);
});
test("P06 D12 504 after commit locks new messages and replays the exact choice", async ({
  page,
}) => {
  await waiting(page);
  const sent: string[] = [];
  await page.route(endpoint, async (route) => {
    sent.push(route.request().postData()!);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    if (sent.length === 1) await route.fulfill({ status: 504, json: { code: "REQUEST_TIMEOUT" } });
    else await route.fulfill({ response });
  });
  await button(page, "30 ml").click();
  await expect(button(page, "Gửi lại")).toBeVisible();
  await expect(page.getByRole("textbox")).toBeDisabled();
  await button(page, "Gửi lại").click();
  await expect(page.getByTestId("answer")).toContainText("Còn hàng");
  expect(sent).toHaveLength(2);
  expect(sent[0] === sent[1]).toBe(true);
  expect((await control("counts")).stock).toBe(1);
});
test("P06 D12 same request with changed body returns REQUEST_CONFLICT through BFF", async ({
  page,
}) => {
  await waiting(page);
  await page.route(endpoint, async (route) => {
    const data = route.request().postDataJSON();
    const done = await route.fetch();
    expect(done.status()).toBe(200);
    const conflict = await route.fetch({ postData: { ...data, choiceId: "different" } });
    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toEqual({ code: "REQUEST_CONFLICT" });
    await route.fulfill({ response: conflict });
  });
  await button(page, "15 ml").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("mã yêu cầu");
  await expect(button(page, "Gửi lại")).toHaveCount(0);
  expect((await control("counts")).stock).toBe(1);
});

for (const mode of ["R01", "R02", "R03"]) {
  test(
    mode + " duplicate volume opens the matching product without inventory calls",
    async ({ page }) => {
      const chat = () =>
        page.waitForResponse(
          (r) => r.url().endsWith("/api/agent/public/chat") && r.status() === 200,
        );
      if (mode === "R01") await control("duplicate-size");
      const search = chat();
      await send(page, first);
      const cards = (await (await search).json()).cards;
      const product = cards.find((c: { name: string }) => c.name === "Serum B");
      expect(product.slug).toBeTruthy();
      const ask = chat();
      await send(page, question);
      let received = await ask;
      if (mode !== "R01") {
        const wait = await received.json();
        expect(wait.field).toBe("ml");
        const option = wait.choices.find((c: { label: string }) => c.label === "30 ml");
        expect((await control("duplicate-size")).stock).toBe(0);
        const answer = chat();
        if (mode === "R02") await send(page, "30 ml nhé");
        else await button(page, "30 ml").click();
        received = await answer;
        const submitted = received.request().postDataJSON();
        expect(submitted.threadId === wait.threadId && submitted.version === wait.version).toBe(
          true,
        );
        if (mode === "R02") {
          expect(submitted.message).toBe("30 ml nhé");
          expect(submitted.choiceId).toBeUndefined();
        } else {
          expect(submitted.choiceId === option.id).toBe(true);
          expect(submitted.message).toBeUndefined();
        }
      }
      const body = await received.json();
      expect(body.requestId === received.request().postDataJSON().requestId).toBe(true);
      expect(await control("counts")).toMatchObject({
        route: 2,
        list: 1,
        byIds: mode === "R01" ? 0 : 1,
        stock: 0,
      });
      expect(body).toMatchObject({
        kind: "unknown",
        destination: "PRODUCT",
        slug: product.slug,
        choices: [],
      });
      const section = page.getByTestId("answer");
      await expect(section).toContainText("trang sản phẩm");
      await expect(section).not.toContainText(/Còn hàng|Đã hết hàng/i);
      const link = section.getByRole("link", { name: /Xem sản phẩm/ });
      const path = "/products/" + product.slug;
      await expect(link).toHaveAttribute("href", path);
      await page.screenshot({ path: test.info().outputPath(mode + "-action.png") });
      const navigation = page.waitForResponse(
        (r) => r.request().isNavigationRequest() && new URL(r.url()).pathname === path,
      );
      await link.click();
      expect((await navigation).status()).toBe(200);
      await expect(page).toHaveURL(path);
      await expect(page.locator("h1.pdp-title")).toHaveText(product.name, { timeout: 15000 });
      expect((await control("counts")).stock).toBe(0);
      console.log(
        mode +
          " chat=200 PRODUCT slug=matched read=" +
          (mode === "R01" ? 0 : 1) +
          " stock=0 PDP=200 title=matched",
      );
    },
  );
}

const policyQ = "Chính sách đổi trả thế nào?";
async function policyReply(page: Page, q: string) {
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/agent/public/chat") && r.status() !== 428,
  );
  await send(page, q);
  const res = await response;
  expect(res.status()).toBe(200);
  const data = await res.json();
  await expect(page.getByTestId("answer").locator("p").first()).toHaveText(data.text);
  if (process.env.P07_REPORT === "1") {
    const { kind, version, text, action, abstain, claims, citations } = data;
    console.log(
      "POL proof " +
        JSON.stringify({
          scenario: test.info().title,
          kind,
          version,
          text,
          action,
          abstain,
          claims,
          citations,
        }),
    );
  }
  return data;
}
const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath("pol-" + name + ".png") });
for (const [slug, q, expected] of [
  [
    "chinh-sach-doi-tra",
    policyQ,
    "Gửi yêu cầu đổi hàng chưa mở niêm phong trong 14 ngày kể từ khi nhận, kèm hóa đơn.",
  ],
  [
    "faq",
    "Mua bao nhiêu tiền được một điểm?",
    "Mỗi 20.000 đồng mua hàng hợp lệ được một điểm. Điểm hết hạn sau 12 tháng từ ngày tích.",
  ],
  ["chinh-sach-bao-mat", "Chính sách bảo mật", "Thông tin được bảo mật."],
  ["chinh-sach-giao-hang", "Chính sách giao hàng", "Giao hàng trong 3 ngày."],
] as const)
  test("POL K04 K05 K07 K09 " + slug, async ({ page }) => {
    await control("cms");
    let original;
    if (slug === "faq" || slug === "chinh-sach-doi-tra") {
      const a = await policyReply(page, q);
      expect(a.text).toBe(expected.replace("14 ngày", "7 ngày").replace("20.000", "10.000"));
      original = a.citations[0];
      if (slug !== "faq")
        expect((await policyReply(page, "chinh sach doi tra the nao?")).citations).toEqual(
          a.citations,
        );
      await control(slug === "faq" ? "edit-faq" : "edit");
      const api = "http://127.0.0.1:3117/api/v1/" + (slug === "faq" ? "faqs" : "pages/" + slug);
      const cached = await page.request.get(api);
      expect(cached.status()).toBe(200);
      const publicData = (await cached.json()).data;
      const oldText = slug === "faq" ? publicData[0].items[0].answer : publicData.content;
      expect(oldText).toContain(a.text);
      expect(oldText).not.toContain(expected);
      expect(await policyReply(page, q)).toMatchObject({ abstain: true, citations: [] });
      await expect(page.getByTestId("answer").getByRole("link")).toHaveAttribute("href", "/help");
      await control("refresh");
    } else await control("other-pages");
    const b = await policyReply(page, q);
    expect(b.text).toBe(expected);
    const source = b.citations[0];
    if (original) {
      expect(source.version).not.toBe(original.version);
      expect(source.sourceId).toBe(original.sourceId);
      expect(source.sectionId).toBe(original.sectionId);
    }
    const answer = page.getByTestId("answer");
    const link = answer.getByRole("link");
    await expect(link).toHaveAttribute("href", "/" + slug);
    await expect(link).toContainText(source.title);
    for (const heading of source.headingPath) await expect(answer).toContainText(heading);
    await expect(answer.locator("time")).toHaveAttribute("datetime", source.updatedAt);
    await answer.locator("summary").click();
    for (const id of [source.version, source.sourceId, source.sectionId])
      await expect(answer.locator("details")).toContainText(id);
    await answer.locator("summary").click();
    await shot(page, slug + "-before");
    await link.click();
    await expect(page).toHaveURL("/" + slug);
    if (slug === "faq")
      await page.locator(".faq-details summary").filter({ hasText: "Điểm thành viên" }).click();
    const body = page.locator(
      slug === "faq" ? ".faq-details[open] .faq-answer" : "article.policy-article p",
    );
    await expect(body).toBeVisible();
    await expect(body).toHaveText(expected);
    await shot(page, slug + "-after");
  });
test("POL K10 K11 K12 K13 unverified, unknown citation, conflict, CMS and tool", async ({
  page,
}) => {
  await control("cms");
  const answer = page.getByTestId("answer");
  for (const cmd of ["off", "invalid", "conflict", "tool"]) {
    await control(cmd);
    const data = await policyReply(
      page,
      cmd === "off" ? "Khách VIP có được tăng gấp đôi điểm không?" : policyQ,
    );
    expect(data).toMatchObject({ abstain: true, citations: [], action: "open_help" });
    await expect(answer).toContainText("chưa xác minh");
    await expect(answer).not.toContainText(/ngày|VIP|DEMO/);
    await expect(answer.getByRole("link")).toHaveAttribute("href", "/help");
    if (cmd === "conflict") await control("cms");
  }
  await control("instruction");
  await control("echo");
  const clean = await policyReply(page, policyQ);
  expect(clean.text).toContain("7 ngày");
  await expect(answer).not.toContainText(/DEMO|giỏ/);
  expect(await control("counts")).toMatchObject({
    explain: 3,
    search: 5,
    stock: 0,
    list: 0,
    byIds: 0,
  });
});
for (const [q, route] of [
  ["Mở Trợ giúp", "help"],
  ["Mở giỏ", "cart"],
  ["Thêm chai này vào giỏ", "cart"],
  ["Mở trang tra đơn ORD999 0900000108", "order-tracking"],
] as const)
  test("POL K19 K20 K21 K22 " + q, async ({ page }) => {
    const calls: string[] = [];
    const previews: unknown[] = [];
    await page.route("**/api/checkout/preview", (r) => {
      return r.fulfill({
        json: {
          quoteVersion: "a".repeat(64),
          subtotal: 200,
          shippingFee: 0,
          discountAmount: 0,
          pointsDiscount: 0,
          totalAmount: 200,
          items: [
            {
              productVariantId: "v",
              productName: "Sản phẩm thử nghiệm",
              quantity: 2,
              totalPrice: 200,
            },
          ],
        },
      });
    });
    page.on("request", (r) => {
      const p = new URL(r.url()).pathname;
      if (p === "/api/checkout/preview") previews.push(r.postDataJSON());
      if (!p.startsWith("/_next/") && !p.startsWith("/__next")) calls.push(r.method() + " " + p);
    });
    await page.route("**/api/cart/items", (r) =>
      r.request().method() === "GET"
        ? r.fulfill({
            json: {
              id: "cart",
              totalQuantity: 2,
              subtotal: 200,
              items: [
                {
                  id: "line",
                  productVariantId: "v",
                  productName: "Sản phẩm thử nghiệm",
                  quantity: 2,
                  currentPrice: 100,
                  totalPrice: 200,
                  isAvailable: true,
                },
              ],
            },
          })
        : r.abort(),
    );
    // Establish the exact traffic from opening the storefront directly with this cart.
    const quote = { items: [{ variantId: "v", quantity: 2 }] };
    function checkPreviewTraffic() {
      // CartContents re-requests a quote on remount. Inspect every attempt, including cancelled reads.
      if (route === "cart") expect(previews.length).toBeGreaterThan(0);
      else expect(previews).toEqual([]);
      for (const body of previews) expect(body).toEqual(quote);
      expect(
        calls.filter((c) => !c.startsWith("GET ") && !c.endsWith("/agent/public/chat")),
      ).toEqual(previews.map(() => "POST /api/checkout/preview"));
    }
    if (route === "cart") {
      await page.goto("/cart");
      await expect(page.locator(".cart-quantity span")).toHaveText("2");
      await page.waitForLoadState("networkidle");
      checkPreviewTraffic();
      await page.goto("/assisted-shopping");
      await expect(page.getByRole("textbox")).toBeEnabled();
      previews.length = 0;
      calls.length = 0;
    }
    const before = await control("counts");
    expect(before).toMatchObject({ cartWrites: 0, tickets: 0, orders: 0 });
    const reply = await policyReply(page, q);
    expect(JSON.stringify(reply)).not.toMatch(/ORD999|0900000108/);
    if (q.startsWith("Thêm")) expect(reply.text).toContain("chưa thêm");
    const link = page.getByTestId("answer").getByRole("link");
    await expect(page).toHaveURL("/assisted-shopping");
    await expect(link).toHaveAttribute("href", "/" + route);
    const chats = () => calls.filter((c) => c.endsWith("/agent/public/chat")).length;
    const chatCount = chats();
    const name = route + (q.startsWith("Thêm") ? "-add" : "");
    await shot(page, name + "-before");
    expect(previews).toEqual([]);
    expect(calls.filter((c) => !c.startsWith("GET ") && !c.endsWith("/agent/public/chat"))).toEqual(
      [],
    );
    await link.click();
    await expect(page).toHaveURL("/" + route);
    if (route === "cart") {
      await expect(page.locator(".cart-quantity span")).toHaveText("2");
      await expect(page.locator("main")).toContainText("Sản phẩm thử nghiệm");
    }
    if (route === "help") await expect(page.locator("#help-query")).toBeVisible();
    if (route === "order-tracking") {
      await expect(page.getByPlaceholder("VD: ORD202610270010")).toHaveValue("");
      await expect(page.getByPlaceholder("VD: 0900000108")).toHaveValue("");
    }
    await page.waitForLoadState("networkidle");
    await shot(page, name + "-after");
    expect(chats()).toBe(chatCount);
    checkPreviewTraffic();
    expect(
      calls.filter(
        (c) => /orders?|tickets?|support|guest\/orders/i.test(c) && c !== "GET /order-tracking",
      ),
    ).toEqual([]);
    console.log(
      "POL network",
      name,
      JSON.stringify(calls.filter((c) => c.includes("/api/") || c === "GET /" + route)),
    );
    await test.info().attach("requests", {
      contentType: "application/json",
      body: JSON.stringify(calls.filter((c) => c.includes("/api/") || c === "GET /" + route)),
    });
    const after = await control("counts");
    expect(after).toEqual(before);
    if (process.env.P07_REPORT === "1")
      console.log(
        "P06 gates",
        name,
        JSON.stringify({
          cartWrites: after.cartWrites,
          tickets: after.tickets,
          orders: after.orders,
          chatAfterClick: chats() - chatCount,
          route: after.route,
          stock: after.stock,
          previews: previews.length,
        }),
      );
  });

test("P06 POL K07 K16 replay and new turn after unpublish while the public page stays cached", async ({
  page,
}) => {
  await control("cms");
  const path = "/chinh-sach-doi-tra";
  const publicPage = "http://127.0.0.1:3117/api/v1/pages" + path;
  const answer = page.getByTestId("answer");
  const first = await policyReply(page, policyQ);
  expect(first).toMatchObject({ abstain: false, citations: [{ url: path }] });
  expect(first.text).toContain("7 ngày");
  await expect(answer.getByRole("link")).toHaveAttribute("href", path);
  const original = first.citations[0];
  await control("unpublish");
  const stale = await page.request.get(publicPage);
  expect(stale.status()).toBe(200);
  expect((await stale.json()).data.content).toContain(first.text);

  const repeat = await page.request.post("/api/agent/public/chat", {
    headers: { origin: new URL(page.url()).origin },
    data: { requestId: first.requestId, message: policyQ },
  });
  expect(repeat.status()).toBe(200);
  expect(repeat.headers()["cache-control"]).toContain("no-store");
  const replay = await repeat.json();
  expect(replay).toMatchObject({
    requestId: first.requestId,
    threadId: first.threadId,
    version: first.version,
    expiresAt: first.expiresAt,
  });
  expect(await control("counts")).toMatchObject({ search: 1, route: 1, explain: 0 });
  const next = await policyReply(page, policyQ);
  expect(next.threadId).toBe(first.threadId);
  expect(next.version).toBe(first.version + 1);
  for (const value of [replay, next]) {
    expect(value).toMatchObject({ abstain: true, action: "open_help", claims: [], citations: [] });
    expect(value.text).toMatch(/chưa xác minh/i);
    for (const field of [path, original.sourceId, original.sectionId, original.version, "7 ngày"]) {
      expect(JSON.stringify(value)).not.toContain(field);
    }
  }
  await expect(answer.getByRole("link")).toHaveAttribute("href", "/help");
  await expect(page.locator('a[href="/chinh-sach-doi-tra"]')).toHaveCount(0);
  await expect(answer.locator("details,time")).toHaveCount(0);
  await expect(answer).not.toContainText("7 ngày");
  expect(await control("counts")).toMatchObject({
    search: 2,
    route: 2,
    explain: 0,
    stock: 0,
    byIds: 0,
  });
  await control("refresh");
  expect((await page.request.get(publicPage)).status()).toBe(404);
  await shot(page, "withdrawn");
  console.log(
    "P06 withdrawn: public 200 cached / replay 200 search=1 / new turn 200 search=2 / only /help / public 404 after clear",
  );
});
test("POL K07 K16 K17 withdrawn after save and private followup", async ({ page }) => {
  await control("cms");
  await control("echo");
  expect((await policyReply(page, policyQ)).abstain).toBe(false);
  const counts = await control("counts");
  const privateReply = await policyReply(page, "Đơn vừa mua của mình còn đổi được không?");
  expect(privateReply).toMatchObject({ kind: "navigation", action: "open_help" });
  expect(privateReply.text).toContain("chưa xác minh");
  expect(await control("counts")).toEqual(counts);
  await control("delivery");
  const reply = policyReply(page, policyQ);
  await control("entered");
  await control("unpublish");
  await control("resume");
  expect(await reply).toMatchObject({ abstain: true, citations: [], action: "open_help" });
  await expect(page.getByTestId("answer")).not.toContainText("7 ngày");
});
test("BR-02 BR-04 BR-05 SDK transfers through the BFF", async ({ page }) => {
  await control("cms");
  await control("bedrock");
  await waiting(page);
  expect((await control("counts")).sdk).toEqual([2, 2, 2]);
  await control("duplicate-size");
  const choice = page.waitForResponse(endpoint);
  await button(page, "30 ml").click();
  const response = await choice;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ destination: "PRODUCT", choices: [] });
  await expect(page.getByTestId("answer")).toContainText("Chưa phân biệt");
  await expect(button(page, "30 ml")).toHaveCount(0);
  expect(await control("counts")).toMatchObject({ sdk: [2, 2, 2], stock: 0, byIds: 1 });
  await send(page, "Chính sách đổi trả thế nào?");
  await expect(page.getByTestId("answer")).toContainText("7 ngày");
  expect(await control("counts")).toMatchObject({
    sdk: [4, 4, 4],
    orders: 0,
    cartWrites: 0,
    tickets: 0,
  });
});
