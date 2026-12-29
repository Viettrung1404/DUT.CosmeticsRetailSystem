import { afterEach, expect, it, vi } from "vitest";
import { channel, type Attempt } from "@/agent/transport";
const req: Attempt = {
  path: "public/chat",
  body: { requestId: "r", message: "hello" },
};
const res = (status: number, code?: string) =>
  new Response(
    JSON.stringify(code ? { code } : { kind: "processing", requestId: "r" }),
    { status, headers: { "Retry-After": "2" } },
  );
afterEach(() => {
  vi.useRealTimers();
});
it("UI-03 lock, bootstrap once and retry by hand", async () => {
  vi.useFakeTimers();
  const post = vi
    .fn()
    .mockResolvedValueOnce(res(428, "SESSION_REQUIRED"))
    .mockResolvedValueOnce(res(202))
    .mockResolvedValueOnce(res(429, "RATE_LIMITED"));
  const lane = channel(post, () => true);
  const p = lane.send(req);
  await expect(lane.send(req)).resolves.toBeUndefined();
  expect(post).toHaveBeenCalledTimes(1);
  expect(await p).toMatchObject({ status: 202, retry: true });
  expect(post).toHaveBeenCalledTimes(2);
  const r = await lane.send(req);
  expect(r).toMatchObject({ status: 429, retry: true, wait: 2000 });
  expect(post.mock.calls.map((c) => c[0])).toEqual([req, req, req]);
});
it.each(["headers", "body"])(
  "UI-03 hung %s, old response cannot release retry",
  async (stage) => {
    vi.useFakeTimers();
    let release!: () => void;
    const hung = new Promise<void>((r) => (release = r));
    const post = vi.fn(async () =>
      stage === "headers"
        ? hung.then(() => res(401))
        : { status: 200, json: () => hung, headers: new Headers() },
    );
    const lane = channel(post, () => true);
    const p = lane.send(req);
    await vi.advanceTimersByTimeAsync(17999);
    expect(lane.busy()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toMatchObject({ retry: true, status: 504 });
    const again = lane.send(req);
    release();
    lane.cancel();
    expect(await again).toBeUndefined();
    expect(post).toHaveBeenCalledTimes(2);
  },
);
it("private channel keeps its 12 second timeout", async () => {
  vi.useFakeTimers();
  const lane = channel(
    () => new Promise(() => {}),
    () => true,
  );
  const pending = lane.send({
    path: "chat",
    body: { requestId: "r", message: "hello" },
  });
  await vi.advanceTimersByTimeAsync(11999);
  expect(lane.busy()).toBe(true);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toMatchObject({ status: 504, retry: true });
});
it.each([
  [428, "INVALID"],
  [428, "SESSION_REQUIRED"],
  [401, "X"],
  [403, "X"],
  [404, "X"],
  [409, "X"],
  [410, "X"],
  [503, "AGENT_DISABLED"],
  [400, "X"],
  [413, "X"],
  [415, "X"],
] as const)("UI-05 no resend %i %s", async (status, code) => {
  const post = vi.fn(async () => res(status, code));
  const lane = channel(post, () => true);
  expect(await lane.send({ ...req, path: "chat" })).toMatchObject({
    status,
    retry: false,
  });
  expect(post).toHaveBeenCalledTimes(1);
});
it("UI-05 401 before body, obsolete epoch ignored", async () => {
  const json = vi.fn();
  let active = true;
  const post = vi.fn(async () => ({
    status: 401,
    json,
    headers: new Headers(),
  }));
  const lane = channel(post, () => active);
  expect(await lane.send(req)).toMatchObject({ status: 401 });
  const p = lane.send(req);
  active = false;
  expect(await p).toBeUndefined();
  expect(json).not.toHaveBeenCalled();
});
it("UI-06 uppercase button never sent", async () => {
  const post = vi.fn();
  await channel(post, () => true).send({
    path: "cancel",
    body: { draftId: "AAAAAAAA-1111-4111-8111-000000000000" },
  });
  expect(post).not.toHaveBeenCalled();
});
it("UI-03 only public bootstrap once, no retry after reset", async () => {
  const post = vi.fn(async () => res(428, "SESSION_REQUIRED"));
  const lane = channel(post, () => true);
  expect(await lane.send(req)).toMatchObject({ status: 428, retry: false });
  expect(post).toHaveBeenCalledTimes(2);
  post.mockResolvedValueOnce(res(428, "NOT_BOOTSTRAP"));
  await lane.send(req);
  expect(post).toHaveBeenCalledTimes(3);
  const late = lane.send(req);
  lane.cancel(true);
  expect(await late).toBeUndefined();
  expect(post).toHaveBeenCalledTimes(4);
});
it("UI-06 lost ACK uses the original receipt even after draft expiry, never after thread expiry", async () => {
  vi.useFakeTimers();
  const draftId = "aaaaaaaa-1111-4111-8111-000000000000";
  const saved = {
    draftId,
    kind: "saved",
    confirmedAt: new Date().toISOString(),
  };
  const post = vi
    .fn()
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(new Response(JSON.stringify(saved)));
  const lane = channel(post, () => true);
  const attempt: Attempt = {
    path: "confirm",
    body: { draftId },
    until: Date.now() + 900000,
  };
  expect(await lane.send(attempt)).toMatchObject({ retry: true });
  await vi.advanceTimersByTimeAsync(300001);
  expect(post).toHaveBeenCalledTimes(1);
  expect((await lane.send(attempt))?.result).toEqual(saved);
  await vi.advanceTimersByTimeAsync(599999);
  expect(await lane.send(attempt)).toMatchObject({ retry: false, status: 410 });
  expect(post.mock.calls.map((a) => a[0])).toEqual([attempt, attempt]);
});
