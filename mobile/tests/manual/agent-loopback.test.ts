import { expect, it, vi } from "vitest";
import { channel, type Attempt } from "@/agent/transport";
import { samples } from "../../../frontend/tests/fixtures/agent-clients/samples";

it("N · UI-03/05/06 loopback receives one POST per attempt and logs no payload", async () => {
  const { postLab } = await import("./postLab");
  const { mockBff } = await import("./mock-bff.cjs");
  const log = vi.fn();
  const server = mockBff(
    samples,
    [
      "pending",
      "results",
      "orders",
      "ready",
      "draft",
      "saved",
      "cancelled",
      "unauthorized",
      "disabled",
    ],
    log,
  );
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const { port } = server.address() as { port: number };
  const origin = "http://127.0.0.1:" + port;
  const request = fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (!url.startsWith("http://127.0.0.1:3118/api/agent/"))
      throw Error("Only lab URLs allowed");
    return request(url.replace("http://127.0.0.1:3118", origin), init);
  });
  try {
    const lane = channel(postLab, () => true);
    const turn: Attempt = {
      path: "public/chat",
      body: { message: "TEST_PRIVATE", requestId: "TEST_ID" },
    };
    for (const [path, headers] of [
      ["public/chat?bad=1", {}],
      ["public/chat", { Authorization: "Bearer TEST_PRIVATE" }],
      ["public/chat", { Cookie: "test=TEST_PRIVATE" }],
    ] as const) {
      const response = await request(origin + "/api/agent/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(turn.body),
      });
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain("TEST_PRIVATE");
    }
    const first = lane.send(turn);
    expect(await lane.send(turn)).toBeUndefined();
    expect(await first).toMatchObject({ status: 202, retry: true });
    expect(await lane.send(turn)).toMatchObject({
      result: { kind: "results", version: 1 },
    });
    for (const [sample, kind] of [
      [samples.orders, "orders"],
      [samples.ready, "ready"],
      [samples.draft, "draft_wishlist"],
      [samples.saved, "saved"],
      [samples.cancelled, "cancelled"],
    ] as const) {
      expect(await lane.send(sample as Attempt)).toMatchObject({
        status: 200,
        result: { kind },
      });
    }
    expect(await lane.send(turn)).toMatchObject({ status: 401, retry: false });
    expect(await lane.send(turn)).toMatchObject({
      status: 503,
      code: "AGENT_DISABLED",
      retry: false,
    });
    expect(log).toHaveBeenCalledTimes(12);
    expect(log).toHaveBeenNthCalledWith(5, {
      path: "public/chat",
      status: 200,
      repeat: true,
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(
      /TEST_PRIVATE|TEST_ID|draftId|threadId|requestId/,
    );
  } finally {
    vi.unstubAllGlobals();
    server.close();
  }
});
