import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";

const keyed = process.env.P08_BFF_TEST === "1";
test.skip(!process.env.AGENT_TEST_KEY, "Isolated config only");
test("BR-01 disabled Nest, BFF key " + keyed, async ({ page }) => {
  const server = fork("test/agent-server.ts", ["--disabled"], {
    cwd: resolve("../backend"),
    execArgv: ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"],
    env: { ...process.env, NODE_ENV: "test" },
  });
  try {
    expect((await Promise.race([once(server, "message"), once(server, "exit")]))[0]).toBe("ready");
    const count = async () => {
      const answer = once(server, "message");
      server.send("counts");
      return (await answer)[0].upstream;
    };
    await page.route("**/*", (r) =>
      new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort(),
    );
    const post = () =>
      page.request.post("/api/agent/public/chat", {
        headers: { Origin: "http://127.0.0.1:3118" },
        data: { requestId: "test", message: "Tìm serum" },
      });
    if (keyed) expect((await post()).status()).toBe(428);
    expect(await count()).toBe(0);
    const response = await post();
    expect(response.status()).toBe(503);
    expect(await response.json()).toEqual({ code: "AGENT_DISABLED" });
    expect(await count()).toBe(keyed ? 1 : 0);
    if (!keyed) {
      await page.goto("/assisted-shopping");
      await expect(page.getByRole("textbox")).toHaveCount(0);
      await expect(page.getByText("Dữ liệu thử nghiệm")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Mở Trợ giúp", exact: true })).toHaveAttribute(
        "href",
        "/help",
      );
      await expect(page.getByRole("link", { name: "FAQ", exact: true })).toHaveAttribute(
        "href",
        "/faq",
      );
      await page.getByRole("link", { name: "Mở tìm kiếm" }).click();
      await expect(page).toHaveURL(/\/search$/);
      await expect(page.locator("h1")).toContainText("Tìm sản phẩm");
      for (const [url, text] of [
        ["/faq", "Câu Hỏi Thường Gặp"],
        ["/help", "hỗ trợ bạn"],
      ] as const) {
        expect((await page.goto(url))?.status()).toBe(200);
        await expect(page.locator("h1")).toContainText(text);
      }
      expect(await count()).toBe(0);
    }
  } finally {
    if (server.connected) {
      const exit = once(server, "exit");
      server.disconnect();
      await exit;
    }
  }
});
