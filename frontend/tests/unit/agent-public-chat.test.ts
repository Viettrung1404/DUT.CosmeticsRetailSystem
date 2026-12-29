import { randomBytes } from "node:crypto";
import { vi, it, expect, afterEach, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
import { POST } from "@/app/api/agent/public/chat/route";
import { publicAgentKey } from "@/features/customer-agent/server";
const origin = "http://127.0.0.1:3118";
const base = "http://127.0.0.1:3117/api/v1";
const req = { requestId: "r", message: "30 ml nhé" };
const post = (input: unknown = req, source = origin) =>
  POST(
    new Request(origin + "/api/agent/public/chat", {
      method: "POST",
      headers: {
        origin: source,
        "content-type": "application/json",
        "x-agent-proof": "forged",
        Authorization: "invalid",
        "x-customer-id": "forged",
      },
      body: JSON.stringify(input),
    }),
  );
const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("SITE_URL", origin);
  vi.stubEnv("BACKEND_API_BASE_URL", base);
  vi.stubEnv("AGENT_TEST_KEY", randomBytes(32).toString("hex"));
  vi.stubGlobal("fetch", fetchMock);
  jar.set.mockImplementation((_: string, value: string) => jar.get.mockReturnValue({ value }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("SP1 Vercel accepts only HTTPS on both hops, with a matching origin", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SITE_URL", "https://shop.example");
  vi.stubEnv("AGENT_PUBLIC_ORIGIN", "https://shop.example");
  vi.stubEnv("AGENT_PUBLIC_ENABLED", "1");
  vi.stubEnv("AGENT_PUBLIC_KEY", "a".repeat(64));
  expect(publicAgentKey()).toBeUndefined();
  vi.stubEnv("BACKEND_API_BASE_URL", "https://api.example/api/v1");
  expect(publicAgentKey()).toBe("a".repeat(64));
  vi.stubEnv("AGENT_PUBLIC_ORIGIN", "https://preview.example");
  expect(publicAgentKey()).toBeUndefined();
  vi.stubEnv("AGENT_PUBLIC_ORIGIN", "not an origin");
  expect(publicAgentKey()).toBeUndefined();
});
function envelope(status: number, data: unknown) {
  return Response.json(
    { statusCode: status, success: true, message: "ok", timestamp: new Date().toISOString(), data },
    { status },
  );
}
it("main live mode has its own signed guest and rejects fixture replies", async () => {
  vi.stubEnv("AGENT_TEST_KEY", "");
  vi.stubEnv("AGENT_PUBLIC_ENABLED", "1");
  vi.stubEnv("AGENT_PUBLIC_KEY", "b".repeat(64));
  vi.stubEnv("AGENT_PUBLIC_ORIGIN", origin);
  expect((await post()).status).toBe(428);
  expect(jar.set.mock.calls[0]?.[0]).toBe("glowup-agent-public");
  const data = {
    kind: "decline",
    mode: "test",
    requestId: "r",
    threadId: "t",
    version: 1,
    expiresAt: new Date(Date.now() + 10000).toISOString(),
    choices: [],
    text: "x",
    reason: "UNSUPPORTED",
    destination: "SEARCH",
  };
  fetchMock.mockResolvedValueOnce(envelope(200, data));
  expect((await post()).status).toBe(502);
  fetchMock.mockResolvedValueOnce(envelope(200, { ...data, mode: "live" }));
  expect((await post()).status).toBe(200);
  vi.stubEnv("AGENT_PUBLIC_ORIGIN", "https://different.invalid");
  expect((await post()).status).toBe(503);
});
it("5.1 rejects cross-site, spoofed fields and disabled mode before upstream", async () => {
  expect((await post(req, "https://outside.invalid")).status).toBe(403);
  for (const extra of [
    { customerId: "x" },
    { role: "x" },
    { history: [] },
    { choiceId: "v" },
    { version: "1", threadId: "t" },
    { version: Number.MAX_SAFE_INTEGER + 1, threadId: "t" },
    { message: "🌸".repeat(501) },
    { message: 4 },
  ]) {
    expect((await post({ ...req, ...extra })).status).toBe(400);
  }
  vi.stubEnv("AGENT_TEST_KEY", "");
  expect((await post()).status).toBe(503);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("5.1 signed guest bootstrap then forwards only allowlisted values, one prefix and 202", async () => {
  jar.get.mockReturnValueOnce({ value: "spoofed" });
  const normalized = new Request("http://localhost:3118/api/agent/public/chat", {
    method: "POST",
    headers: { origin, host: "127.0.0.1:3118", "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  expect((await POST(normalized)).status).toBe(428);
  expect(jar.set).toHaveBeenCalledWith(
    expect.any(String),
    expect.any(String),
    expect.objectContaining({ httpOnly: true }),
  );
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(envelope(202, { kind: "processing", requestId: "r" }));
  const r = await post();
  expect(r.status).toBe(202);
  expect(r.headers.get("cache-control")).toContain("no-store");
  const [url, options] = fetchMock.mock.calls[0]!;
  expect(url).toBe(base + "/agent/public/chat");
  expect(JSON.parse(options.body)).toEqual(req);
  const headers = new Headers(options.headers);
  expect(headers.has("authorization")).toBe(false);
  expect(headers.has("x-customer-id")).toBe(false);
  expect(headers.get("x-agent-proof")?.startsWith("public.agent.")).toBe(true);
});
it("5.1 preserves conflicts and retry-after, rejects invalid responses", async () => {
  await post();
  for (const status of [409, 429, 503, 504]) {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { code: "TURN_CONFLICT", details: "private" },
        { status, headers: { "Retry-After": "3" } },
      ),
    );
    const response = await post();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: "TURN_CONFLICT" });
    if (status === 429) expect(response.headers.get("retry-after")).toBe("3");
  }
  for (const bad of [
    envelope(200, { kind: "processing", requestId: "r" }),
    envelope(202, { kind: "processing", requestId: "other" }),
    Response.json({}),
  ]) {
    fetchMock.mockResolvedValueOnce(bad);
    expect((await post()).status).toBe(502);
  }
});

it("P06 D08 checks the thread, version and permitted reset before exposing any data", async () => {
  await post();
  const input = { ...req, threadId: "t", version: 3 };
  const data = {
    requestId: req.requestId,
    kind: "clarify",
    field: "product",
    mode: "test",
    text: "Chọn sản phẩm",
    threadId: "other",
    version: 4,
    choices: [],
    expiresAt: new Date(Date.now() + 900000).toISOString(),
  };
  for (const wrong of [
    data,
    { ...data, threadId: "t", version: 3 },
    { ...data, reset: true },
    { ...data, version: 1, reset: true, choices: [{ id: "v", label: "old" }] },
    { ...data, version: 1, reset: true, field: "ml" },
  ]) {
    fetchMock.mockResolvedValueOnce(envelope(200, wrong));
    const response = await post(input);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ code: "INVALID_RESPONSE" });
  }
  fetchMock.mockResolvedValueOnce(envelope(200, { ...data, version: 1, reset: true }));
  expect((await post(input)).status).toBe(200);
});
it("P06 drops unexpected upstream error codes and private Retry-After values", async () => {
  await post();
  fetchMock.mockResolvedValueOnce(
    Response.json(
      { code: "PRIVATE_ACCOUNT", details: "internal" },
      { status: 503, headers: { "Retry-After": "internal" } },
    ),
  );
  const response = await post();
  expect(await response.json()).toEqual({ code: "SERVICE_UNAVAILABLE" });
  expect(response.headers.has("retry-after")).toBe(false);
});
it("P06 refuses a late reply when the demo is switched off", async () => {
  await post();
  fetchMock.mockImplementationOnce(async () => {
    vi.stubEnv("AGENT_TEST_KEY", "");
    return envelope(202, { requestId: "r", kind: "processing" });
  });
  expect((await post()).status).toBe(503);
});
it("P06 disabled in production even with lab settings", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect((await post()).status).toBe(503);
  expect(jar.set).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("GU-STOCK-01 PRODUCT requires a safe slug and preserves the server action", async () => {
  await post();
  const result = {
    kind: "unknown",
    mode: "test",
    requestId: req.requestId,
    version: 1,
    threadId: "t",
    text: "Xem trang sản phẩm",
    choices: [],
    destination: "PRODUCT",
    reason: "UNVERIFIED",
    expiresAt: new Date(Date.now() + 900000).toISOString(),
  };
  fetchMock.mockResolvedValueOnce(envelope(200, { ...result, slug: "serum-b" }));
  const reply = await post();
  expect(reply.status).toBe(200);
  expect(await reply.json()).toEqual({ ...result, slug: "serum-b" });
  for (const slug of ["../wrong", "https://outside.invalid", undefined]) {
    fetchMock.mockResolvedValueOnce(envelope(200, { ...result, slug }));
    expect((await post()).status).toBe(502);
  }
});

it("POL K04 K09 K12 K19–22 rejects wrong citations, actions, turn and extra fields", async () => {
  await post();
  const base = {
    threadId: "t",
    requestId: "r",
    version: 1,
    mode: "test",
    choices: [],
    expiresAt: new Date().toISOString(),
  };
  const text = "Đổi hàng trong 7 ngày.";
  const source = {
    sourceId: "page-" + "a".repeat(64),
    version: "b".repeat(64),
    sectionId: "c".repeat(64),
    url: "/chinh-sach-doi-tra",
    updatedAt: base.expiresAt,
    headingPath: ["Đổi trả"],
    title: "Đổi trả",
    text,
  };
  const answer = {
    ...base,
    kind: "policy",
    abstain: false,
    text,
    claims: [{ text, citationIndexes: [0] }],
    citations: [source],
  };
  const input = { ...req, message: "Chính sách đổi trả thế nào?" };
  async function ask(data: unknown, message = input.message) {
    fetchMock.mockResolvedValueOnce(envelope(200, data));
    return post({ ...input, message });
  }
  const privateOrder = "Đơn em vừa đặt còn đổi trả được không?";
  expect((await ask(answer, privateOrder)).status).toBe(502);
  expect(
    (
      await ask(
        {
          ...base,
          kind: "navigation",
          action: "open_help",
          text: "Mình chưa xác minh được thông tin đơn riêng. Bạn có thể mở Trợ giúp.",
        },
        privateOrder,
      )
    ).status,
  ).toBe(200);
  expect(await (await ask(answer)).json()).toEqual(answer);
  for (const diff of [
    { version: 2 },
    { mark: "internal" },
    { citations: [] },
    { citations: Array(4).fill(source) },
    { text: "14 ngày" },
    { claims: [] },
    { claims: [{ text, citationIndexes: [1] }] },
    { abstain: true, action: "open_help" },
    ...["/faq", "/cart", "/chinh-sach-doi-tra?x=1", "https://outside.invalid"].map((url) => ({
      citations: [{ ...source, url }],
    })),
  ]) {
    expect((await ask({ ...answer, ...diff })).status).toBe(502);
  }
  for (const [message, action, text] of [
    ["Mở giỏ", "open_cart", "Bạn có thể mở giỏ hàng. Mình chưa thêm sản phẩm nào."],
    ["Mở Trợ giúp", "open_help", "Bạn có thể mở Trợ giúp."],
    ["Mở trang tra đơn", "open_order_tracking", "Bạn có thể mở biểu mẫu tra đơn công khai."],
  ]) {
    const nav = { ...base, kind: "navigation", action, text };
    if (action === "open_cart") expect((await ask(nav, "Mở cửa lúc mấy giờ?")).status).toBe(502);
    expect((await ask(nav, message)).status).toBe(200);
    for (const diff of [
      { action: "other" },
      { url: "/cart?item=1" },
      { action: action === "open_cart" ? "open_help" : "open_cart" },
      { text: "Đã thêm" },
    ])
      expect((await ask({ ...nav, ...diff }, message)).status).toBe(502);
    expect((await post({ ...req, message, action })).status).toBe(400);
  }
});
