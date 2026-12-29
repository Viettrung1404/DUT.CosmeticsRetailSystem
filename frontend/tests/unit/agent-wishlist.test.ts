import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { POST as confirm } from "@/app/api/agent/confirm/route";
import { POST as cancel } from "@/app/api/agent/cancel/route";
import { POST as chat } from "@/app/api/agent/wishlist/chat/route";
import { ApiError } from "@/shared/api/errors";
const { session, bind, fetcher } = vi.hoisted(() => ({
  session: vi.fn(),
  bind: vi.fn(),
  fetcher: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/shared/auth/server", () => ({
  sessionId: async () => "web",
  authRuntime: () => ({ broker: { session } }),
}));
vi.mock("@/shared/auth/store", () => ({ bindOrderSession: bind }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => ({
      value:
        guest +
        "." +
        createHmac("sha256", key)
          .update("guest." + guest)
          .digest("hex"),
    }),
  }),
}));
const site = "http://127.0.0.1:3118",
  base = "http://127.0.0.1:3117/api/v1";
const guest = "b".repeat(64),
  key = "a".repeat(64),
  draftId = randomUUID(),
  now = new Date().toISOString();
const saved = { draftId, kind: "saved", confirmedAt: now };
const success = (data: unknown) =>
  Response.json({ data, statusCode: 200, timestamp: now, message: "ok", success: true });
const active = { state: "active", version: 1, accessToken: "safe" };
const request = (data: object = { draftId }, origin = site, query = "", extra = {}) =>
  new Request(site + "/api/agent/confirm" + query, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json", "x-wish-proof": "FAKE", ...extra },
    body: JSON.stringify(data),
  });
beforeEach(() => {
  vi.stubEnv("SITE_URL", site);
  vi.stubEnv("BACKEND_API_BASE_URL", base);
  vi.stubEnv("AGENT_TEST_KEY", key);
  vi.stubEnv("AGENT_WISHLIST_LAB", "1");
  vi.stubGlobal("fetch", fetcher);
  session.mockResolvedValue(active);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it.each(["0", "1"])("WISH-01/06 independent of orders %s", async (ord) => {
  vi.stubEnv("AGENT_ORDER_LAB", ord);
  vi.stubEnv("AGENT_WISHLIST_LAB", "0");
  expect((await confirm(request())).status).toBe(503);
  vi.stubEnv("AGENT_WISHLIST_LAB", "1");
  const input = { requestId: "r", threadId: "t", version: 2, message: "Mở lưu yêu thích" };
  fetcher.mockResolvedValueOnce(
    success({ requestId: "r", threadId: "t", version: 1, kind: "ready" }),
  );
  expect((await chat(request(input))).status).toBe(200);
  expect(bind).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValueOnce(success(saved));
  const res = await confirm(request());
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(await res.json()).toEqual(saved);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    base + "/agent/wishlist/chat",
    base + "/agent/confirm",
  ]);
  const options = fetcher.mock.calls[1]![1];
  expect(JSON.parse(options.body)).toEqual({ draftId });
  const proof = new Headers(options.headers).get("x-wish-proof")!;
  const expiry = proof.split(".")[1];
  expect(proof).toEqual(
    [
      guest,
      expiry,
      createHmac("sha256", key)
        .update(JSON.stringify(["wish", guest, expiry, "safe", "confirm", { draftId }]))
        .digest("hex"),
    ].join("."),
  );
});
it.each([confirm, cancel])("WISH-02 closed inputs", async (post) => {
  expect((await post(request({}, "https://invalid.example"))).status).toBe(403);
  for (const r of [
    request({ draftId, desired: false }),
    request({ draftId }, site, "?x=1"),
    request({ draftId }, site, "", { "Idempotency-Key": "fake" }),
  ])
    expect((await post(r)).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
it("WISH-04/05 status, identity and action must match", async () => {
  for (const data of [saved, { ...saved, draftId: randomUUID() }, { ...saved, extra: true }]) {
    fetcher.mockResolvedValueOnce(success(data));
    expect((await (data === saved ? cancel : confirm)(request())).status).toBe(502);
  }
  fetcher.mockResolvedValueOnce(
    Response.json({ code: "ALREADY_CONFIRMED", private: "CANARY" }, { status: 409 }),
  );
  const res = await cancel(request());
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ code: "ALREADY_CONFIRMED" });
});
it("WISH-06 timeout, late logout and disable", async () => {
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
  fetcher.mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
  expect((await cancel(request())).status).toBe(504);
  session.mockResolvedValueOnce(active).mockRejectedValueOnce(new ApiError(401, "SESSION_EXPIRED"));
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
  fetcher.mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
  expect((await confirm(request())).status).toBe(401);
  fetcher.mockImplementationOnce(async () => {
    vi.stubEnv("AGENT_WISHLIST_LAB", "0");
    return success(saved);
  });
  expect((await confirm(request())).status).toBe(503);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
