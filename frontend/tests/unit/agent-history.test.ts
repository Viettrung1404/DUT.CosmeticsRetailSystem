import { expect, it } from "vitest";
import {
  clearShoppingHistory,
  historyKey,
  loadShoppingHistory,
  saveShoppingHistory,
  type HistoryTurn,
} from "@/features/customer-agent/history";

const now = Date.parse("2030-01-01T00:00:00Z");
function store() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}
function turn(id = "r"): HistoryTurn {
  return {
    id,
    question: "Mở giỏ hàng",
    reply: {
      requestId: id,
      threadId: "thread",
      version: 1,
      mode: "live",
      kind: "navigation",
      action: "open_cart",
      text: "Bạn có thể mở giỏ hàng. Mình chưa thêm sản phẩm nào.",
      choices: [],
      expiresAt: new Date(now + 900_000).toISOString(),
    },
  };
}
it("restores validated public turns and only an active unexpired context", () => {
  const storage = store(),
    item = turn();
  saveShoppingHistory("login", [item], item.reply, storage);
  expect(loadShoppingHistory("login", storage, now)).toEqual({
    history: [item],
    reply: item.reply,
  });
  expect(loadShoppingHistory("login", storage, now + 900_000)).toEqual({
    history: [item],
    reply: undefined,
  });
  saveShoppingHistory("login", [item], undefined, storage);
  expect(loadShoppingHistory("login", storage, now).reply).toBeUndefined();
});
it("removes a previous login and explicit reset cannot restore it", () => {
  const storage = store(),
    item = turn();
  saveShoppingHistory("first", [item], item.reply, storage);
  expect(loadShoppingHistory("second", storage, now).history).toEqual([]);
  expect(storage.getItem(historyKey)).toBeNull();
  saveShoppingHistory(undefined, [item], item.reply, storage);
  clearShoppingHistory(storage);
  expect(loadShoppingHistory(undefined, storage, now).history).toEqual([]);
});
it("limits saved turns to twenty while retaining the latest context", () => {
  const storage = store(),
    history = Array.from({ length: 25 }, (_, i) => turn("r" + i));
  saveShoppingHistory(undefined, history, history[24]!.reply, storage);
  expect(loadShoppingHistory(undefined, storage, now).history.map((t) => t.id)).toEqual(
    history.slice(5).map((t) => t.id),
  );
});
it.each([
  "{broken",
  "x".repeat(512_001),
  JSON.stringify({
    version: 1,
    scope: null,
    active: "r",
    turns: [{ ...turn(), reply: { kind: "orders", orders: [] } }],
  }),
  JSON.stringify({ version: 1, scope: null, active: "r", turns: [turn(), turn()] }),
])("rejects corrupt, oversized, private or duplicated cache", (raw) => {
  const storage = store();
  storage.setItem(historyKey, raw);
  expect(loadShoppingHistory(undefined, storage, now).history).toEqual([]);
  expect(storage.getItem(historyKey)).toBeNull();
});
it("blocked browser storage never breaks chat lifecycle", () => {
  const blocked = {
    getItem: () => {
      throw Error("blocked");
    },
    setItem: () => {
      throw Error("blocked");
    },
    removeItem: () => {
      throw Error("blocked");
    },
  };
  expect(() => saveShoppingHistory(undefined, [turn()], turn().reply, blocked)).not.toThrow();
  expect(() => clearShoppingHistory(blocked)).not.toThrow();
  expect(loadShoppingHistory(undefined, blocked, now).history).toEqual([]);
});
