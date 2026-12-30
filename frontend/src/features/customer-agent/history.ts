import { z } from "zod";
import { responseSchema, type Reply } from "./contract";

export type HistoryTurn = { id: string; question: string; reply: Reply };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const historyKey = "glowup:agent:public-history:v1";
const maxBytes = 512_000;
const snapshot = z.strictObject({
  version: z.literal(1),
  scope: z.string().max(512).nullable(),
  active: z.string().nullable(),
  turns: z
    .array(
      z.strictObject({
        id: z.string(),
        question: z.string().trim().min(1).max(1000),
        reply: responseSchema,
      }),
    )
    .max(20),
});
function browserStore(): Store | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}
export function clearShoppingHistory(storage = browserStore()) {
  try {
    storage?.removeItem(historyKey);
  } catch {
    /* Storage can be disabled. */
  }
}
export function loadShoppingHistory(
  scope: string | undefined,
  storage = browserStore(),
  now = Date.now(),
): { history: HistoryTurn[]; reply?: Reply } {
  try {
    const raw = storage?.getItem(historyKey);
    if (!raw) return { history: [] };
    if (raw.length > maxBytes) throw Error("Oversized history");
    const data = snapshot.parse(JSON.parse(raw));
    if (data.scope !== (scope ?? null)) throw Error("Different session");
    const history: HistoryTurn[] = [];
    const ids = new Set<string>();
    for (const turn of data.turns) {
      if (turn.reply.kind === "processing" || turn.id !== turn.reply.requestId || ids.has(turn.id))
        throw Error("Invalid history turn");
      ids.add(turn.id);
      history.push({ ...turn, reply: turn.reply });
    }
    const last = history.at(-1);
    const reply =
      last && last.id === data.active && Date.parse(last.reply.expiresAt) > now
        ? last.reply
        : undefined;
    return { history, reply };
  } catch {
    clearShoppingHistory(storage);
    return { history: [] };
  }
}
export function saveShoppingHistory(
  scope: string | undefined,
  history: HistoryTurn[],
  reply?: Reply,
  storage = browserStore(),
) {
  try {
    if (!history.length) return clearShoppingHistory(storage);
    const raw = JSON.stringify({
      version: 1,
      scope: scope ?? null,
      active: reply?.requestId ?? null,
      turns: history.slice(-20),
    });
    if (raw.length > maxBytes) return clearShoppingHistory(storage);
    storage?.setItem(historyKey, raw);
  } catch {
    /* Persistence failure must not prevent sending messages. */
  }
}
