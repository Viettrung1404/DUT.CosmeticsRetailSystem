import { Conversations, type Store } from "../conversations";
import { interpret } from "../routing";
import { Shopping } from "../shopping";

test("live policy uses its verification allowance within the overall turn budget", async () => {
  jest.useFakeTimers();
  try {
    const data = new Map<string, string>();
    const store: Store = {
      read: async (k) => data.get(k) ?? null,
      swap: async (k, old, next) => {
        if ((data.get(k) ?? null) !== old) return false;
        data.set(k, next);
        return true;
      },
    };
    const policy = {
      enabled: true,
      verificationMs: 2000,
      search: async () => ({
        kind: "policy",
        text: "public",
        abstain: false,
        mark: "m",
        citations: [],
      }),
      current: () =>
        new Promise((resolve) => setTimeout(() => resolve(true), 1200)),
    };
    const shopping = new Shopping(
      new Conversations(store, Date.now, { mode: "live", turnMs: 8000 }),
      { route: async (q, ctx) => interpret(q, ctx) },
      {
        list: async () => [],
        byIds: async () => [],
        stock: async () => ({ complete: false, rows: [] }),
      },
      undefined,
      policy as any,
    );
    let result: any;
    void shopping
      .run("guest", { requestId: "r", message: "Chính sách đổi trả thế nào?" })
      .then((r) => {
        result = r;
      });
    await jest.advanceTimersByTimeAsync(1201);
    expect(result?.abstain).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

test("slow catalog cannot hold a turn past the reserved commit window", async () => {
  jest.useFakeTimers();
  try {
    const data = new Map<string, string>();
    const store: Store = {
      read: async (k) => data.get(k) ?? null,
      swap: async (k, old, next) => {
        if ((data.get(k) ?? null) !== old) return false;
        data.set(k, next);
        return true;
      },
    };
    const shopping = new Shopping(
      new Conversations(store),
      { route: async (q, ctx) => interpret(q, ctx) },
      {
        list: () => new Promise(() => {}),
        byIds: async () => [],
        stock: async () => ({ complete: false, rows: [] }),
      },
    );
    let result: any;
    void shopping
      .run("guest", { requestId: "r", message: "Tìm hai serum dưới 500k" })
      .then((r) => {
        result = r;
      });
    await jest.advanceTimersByTimeAsync(3001);
    expect(result?.kind).toBe("unknown");
    expect(result?.version).toBe(1);
  } finally {
    jest.useRealTimers();
  }
});
