import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AssistedShopping from "@/app/assisted-shopping/page";
import { POST } from "@/app/api/agent/chat/route";
import { ApiError } from "@/shared/api/errors";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "127.0.0.1:3118" }) }));
vi.mock("@/features/customer-agent/assistant", () => ({ Assistant: () => "public-shopping" }));
vi.mock("@/features/customer-agent/private-orders", () => ({
  PrivateOrders: () => "private-orders",
}));
vi.mock("server-only", () => ({}));
const { session, bind, fetcher } = vi.hoisted(() => ({
  session: vi.fn(),
  bind: vi.fn(),
  fetcher: vi.fn(),
}));
vi.mock("@/shared/auth/server", () => ({
  sessionId: async () => "web",
  authRuntime: () => ({ broker: { session } }),
}));
vi.mock("@/shared/auth/store", () => ({ bindOrderSession: bind }));
const site = "http://127.0.0.1:3118",
  base = "http://127.0.0.1:3117/api/v1";
const start = { requestId: "r", message: "Xem đơn hàng" };
const now = new Date().toISOString();
const answer = {
  requestId: "r",
  threadId: "a",
  version: 1,
  kind: "orders",
  orders: [],
  expiresAt: new Date(Date.now() + 90000).toISOString(),
  checkedAt: now,
};
const post = (body: object = start, origin = site) =>
  POST(
    new Request(site + "/api/agent/chat", {
      method: "POST",
      headers: {
        origin,
        "Content-Type": "application/json",
        "x-customer-id": "forged",
        authorization: "Bearer forged",
      },
      body: JSON.stringify(body),
    }),
  );
const success = (data: unknown, status = 200) =>
  Response.json(
    { data, success: true, statusCode: status, timestamp: now, message: "ok" },
    { status },
  );
beforeEach(() => {
  vi.stubEnv("SITE_URL", site);
  vi.stubEnv("BACKEND_API_BASE_URL", base);
  vi.stubEnv("AGENT_TEST_KEY", "a".repeat(64));
  vi.stubEnv("AGENT_ORDER_LAB", "1");
  vi.stubGlobal("fetch", fetcher);
  session.mockResolvedValue({ version: 1, accessToken: "safe", state: "active" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it("ORD-01 guest page has only public shopping while the private endpoint stays guarded", async () => {
  session.mockRejectedValueOnce(new ApiError(401, "SESSION_EXPIRED"));
  expect(renderToStaticMarkup(await AssistedShopping())).toBe("public-shopping");
  expect(renderToStaticMarkup(await AssistedShopping())).toContain("private-orders");
  expect(fetcher).not.toHaveBeenCalled();
});
it("ORD-01/02 closed ingress before private fetch", async () => {
  expect((await post(start, "https://invalid.example")).status).toBe(403);
  const query = await POST(
    new Request(site + "/api/agent/chat?x=ORDER_CANARY", {
      method: "POST",
      headers: { origin: site, "content-type": "application/json" },
      body: JSON.stringify(start),
    }),
  );
  expect(query.status).toBe(400);
  expect(await query.json()).toEqual({ code: "INVALID_INPUT" });
  for (const field of [
    "role",
    "customerId",
    "sessionId",
    "orderId",
    "tool",
    "url",
    "limit",
    "userId",
  ])
    expect((await post({ ...start, [field]: 1 })).status).toBe(400);
  session.mockRejectedValueOnce(new ApiError(401, "SESSION_EXPIRED"));
  expect((await post()).status).toBe(401);
  vi.stubEnv("AGENT_ORDER_LAB", "");
  expect((await post()).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
});
it("ORD-03 private fetch and status", async () => {
  fetcher.mockResolvedValueOnce(success(answer));
  expect(await (await post()).json()).toEqual(answer);
  expect(bind).toHaveBeenCalled();
  const call = fetcher.mock.calls[0];
  if (!call) throw Error("Private request missing");
  const [url, init] = call;
  expect(url).toBe(base + "/agent/chat");
  expect(new Headers(init.headers).get("authorization")).toBe("Bearer safe");
  expect(JSON.stringify(init)).not.toContain("forged");
  expect(init.cache).toBe("no-store");
  fetcher.mockResolvedValueOnce(success({ kind: "processing", requestId: "r" }, 202));
  expect((await post()).status).toBe(202);
});
it.each([401, 403, 404, 409, 429, 503])("ORD-06 no replay on %i", async (status) => {
  fetcher.mockResolvedValueOnce(Response.json({ code: "CANARY", details: "CANARY" }, { status }));
  const r = await post();
  expect(r.status).toBe(status);
  expect(r.headers.get("Cache-Control")).toBe("private, no-store");
  const text = await r.text();
  expect(text).not.toContain("CANARY");
  if (status === 404) expect(JSON.parse(text)).toEqual({ code: "ORDER_UNAVAILABLE" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each([404, 409, 503])(
  "P06 ORD-06 web session loss takes precedence over late %i",
  async (status) => {
    session
      .mockResolvedValueOnce({ state: "active", accessToken: "old", version: 1 })
      .mockRejectedValueOnce(new ApiError(401, "SESSION_EXPIRED"));
    fetcher.mockResolvedValueOnce(Response.json({ code: "ORDER_UNAVAILABLE" }, { status }));
    const res = await post({ requestId: "r", threadId: "a", version: 1, choiceId: "c" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ code: "SESSION_EXPIRED" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it("P06 ORD-05/06 reject contradictory lines and links disguised as product names", async () => {
  const input = { requestId: "r", threadId: "a", version: 1, choiceId: "c" };
  const line = {
    position: 1,
    productName: "Sample",
    variantName: null,
    availableReturnQuantity: 0,
    isEligible: false,
    ineligibleReason: "DUPLICATE_RMA_PENDING",
    allowedRules: [],
  };
  const payload = {
    threadId: "a",
    requestId: "r",
    kind: "eligibility",
    ref: "O1",
    version: 2,
    checkedAt: now,
    expiresAt: answer.expiresAt,
    choices: [{ ref: "O1", trackChoiceId: "t", returnChoiceId: "e" }],
  };
  fetcher.mockResolvedValueOnce(success({ ...payload, items: [line] }));
  expect((await post(input)).status).toBe(200);
  for (const changed of [
    { availableReturnQuantity: 2 },
    { productName: "//example.test/path" },
    { variantName: "ftp://example.test/file" },
    { productName: "   " },
  ]) {
    fetcher.mockResolvedValueOnce(success({ ...payload, items: [{ ...line, ...changed }] }));
    expect((await post(input)).status).toBe(502);
  }
});
it("ORD-06 no data when the link is severed after delivery, no session restart", async () => {
  const current = { state: "active", accessToken: "old", version: 1 };
  session
    .mockResolvedValueOnce(current)
    .mockRejectedValueOnce(new ApiError(401, "SESSION_EXPIRED"));
  fetcher.mockResolvedValueOnce(success(answer));
  expect((await post()).status).toBe(401);
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockImplementationOnce(async () => {
    vi.stubEnv("AGENT_ORDER_LAB", "");
    return success(answer);
  });
  expect((await post()).status).toBe(503);
});
it("ORD-04/05/06 timeout, invalid nested fields, wrong ref and empty response", async () => {
  const input = { requestId: "r", threadId: "a", version: 1, choiceId: "c" };
  const item = {
    ...answer,
    version: 2,
    kind: "tracking",
    status: "SHIPPING",
    ref: "O1",
    shipments: [],
    choices: [{ ref: "O1", trackChoiceId: "t", returnChoiceId: "e" }],
  };
  const { orders, ...good } = item;
  expect(orders).toEqual([]);
  fetcher.mockResolvedValueOnce(success(good));
  expect((await post(input)).status).toBe(200);
  for (const payload of [
    { ...good, ref: "O2" },
    {
      ...good,
      shipments: [
        {
          position: 1,
          status: "DELIVERED",
          events: [],
          handedOverAt: null,
          deliveredAt: null,
          trackingUrl: "CANARY",
        },
      ],
    },
  ]) {
    fetcher.mockResolvedValueOnce(success(payload));
    expect((await post(input)).status).toBe(502);
  }
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect((await post(input)).status).toBe(502);
  fetcher.mockResolvedValueOnce(Response.json({ details: "CANARY" }, { status: 504 }));
  expect((await post(input)).status).toBe(504);
});
it("ORD-06 stale session and mismatched or extra response data", async () => {
  for (const change of [
    { requestId: "s" },
    { version: 4 },
    {
      orders: [
        {
          ref: "O1",
          trackChoiceId: "t",
          returnChoiceId: "e",
          createdAt: now,
          status: "SHIPPING",
          url: "CANARY",
        },
      ],
    },
  ]) {
    fetcher.mockResolvedValueOnce(success({ ...answer, ...change }));
    expect((await post()).status).toBe(502);
  }
  fetcher.mockResolvedValueOnce(success(answer));
  session.mockResolvedValueOnce({ version: 0, accessToken: "old", state: "active" });
  expect((await post()).status).toBe(401);
});
