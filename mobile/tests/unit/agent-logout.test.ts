import { afterEach, it, expect, vi } from "vitest";
import { invalidateAgent, watchSession } from "@/agent/session";
afterEach(() => vi.unstubAllGlobals());
it("UI-05 blocking cross-tab channels must not block the real logout", () => {
  const events = new EventTarget();
  vi.stubGlobal("document", { cookie: "" });
  vi.stubGlobal("window", events);
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      constructor() {
        throw Error("unavailable");
      }
    },
  );
  const clear = vi.fn();
  const stop = watchSession(clear);
  try {
    expect(() => invalidateAgent()).not.toThrow();
    expect(clear).toHaveBeenCalledWith(true);
    events.dispatchEvent(new Event("pagehide"));
    expect(clear).toHaveBeenLastCalledWith(false);
  } finally {
    stop();
  }
});
it("UI-05 an old tab cannot invalidate a new login", () => {
  const doc = { cookie: "glowup-order-epoch=first" };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", new EventTarget());
  const bus = {
    onmessage: vi.fn<(event: { data: string }) => void>(),
    close: vi.fn(),
  };
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      constructor() {
        return bus;
      }
    },
  );
  const clear = vi.fn();
  const stop = watchSession(clear);
  try {
    doc.cookie = "glowup-order-epoch=second";
    bus.onmessage({ data: "glowup-order-epoch=first" });
    expect(clear.mock.calls).toEqual([[false]]);
    bus.onmessage({ data: doc.cookie });
    expect(clear.mock.calls).toEqual([[false], [true]]);
  } finally {
    stop();
  }
});
it("UI-05 refresh the generation immediately on a cookie change, before polling", () => {
  const doc = { cookie: "glowup-order-epoch=first" };
  const changes = new EventTarget();
  vi.stubGlobal("document", doc);
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { cookieStore: changes }),
  );
  const clear = vi.fn();
  const stop = watchSession(clear);
  try {
    doc.cookie = "glowup-order-epoch=second";
    changes.dispatchEvent(new Event("change"));
    changes.dispatchEvent(new Event("change"));
    expect(clear.mock.calls).toEqual([[false]]);
  } finally {
    stop();
  }
});
