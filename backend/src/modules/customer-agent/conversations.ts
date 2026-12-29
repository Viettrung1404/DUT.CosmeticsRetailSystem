import { createHash, randomUUID } from "node:crypto";
import { HttpException } from "@nestjs/common";
import { fail, type ChatDto } from "./chat.controller";
import type { Budget } from "./routing";

export interface Store {
  read(guest: string): Promise<string | null>;
  swap(
    guest: string,
    old: string | null,
    next: string,
    expiresAt: number,
  ): Promise<boolean>;
}
export type Variant = { id: string; ml?: number; priceVnd: number | null };
export type Item = {
  id: string;
  ref: string;
  slug: string;
  name: string;
  variants: Variant[];
  ingredients?: string[];
};
export type State = {
  advisor?: import("./advisor-language").Memory;
  visible: Item[];
  budget?: Budget;
  pending?: {
    ref: string;
    city?: string;
    variantId?: string;
    ml?: number;
    attempts: number;
  };
  choices: {
    id: string;
    label: string;
    variantId?: string;
    compare?: boolean;
    command?: string;
  }[];
};
export type Answer = { kind: string; text: string; [field: string]: unknown };
type Result = Answer & {
  threadId: string;
  version: number;
  requestId: string;
  expiresAt: string;
};
export type TurnScope = {
  id: string;
  guest: string;
  deadline: number;
  current: () => Promise<boolean>;
};
type Entry = {
  turnId: string;
  requestId: string;
  hash: string;
  result?: Result;
  started: number;
};
type Thread = {
  id: string;
  version: number;
  expires: number;
  start: string;
  state: State;
  entries: Entry[];
};
const lifetime = 900000;
const fresh = (start: string, now: number): Thread => ({
  id: randomUUID(),
  version: 0,
  start,
  expires: now + lifetime,
  entries: [],
  state: { visible: [], choices: [] },
});
export class Conversations {
  constructor(
    private store: Store,
    private clock: () => number = Date.now,
    private options: { mode?: "test" | "live"; turnMs?: number } = {},
  ) {}
  private get turnMs() {
    return this.options.turnMs ?? 4000;
  }
  // CAS keeps the initial request index, receipt and thread in one guest-scoped record.
  private async modify<T>(
    guest: string,
    edit: (threads: Thread[], now: number) => { value: T; write?: boolean },
  ) {
    for (let i = 0; i < 10; i++) {
      const old = await this.store.read(guest);
      const now = this.clock();
      const threads: Thread[] = (old ? JSON.parse(old) : []).filter(
        (t: Thread) => t.expires > now,
      );
      const { value, write } = edit(threads, now);
      if (
        !write ||
        (await this.store.swap(
          guest,
          old,
          JSON.stringify(threads),
          Math.max(...threads.map((t) => t.expires)),
        ))
      )
        return value;
    }
    return fail(503, "SESSION_UNAVAILABLE");
  }
  // A historical decision needs a live thread, even when the cards have changed.
  hasThread(guest: string, threadId: string) {
    return this.modify(guest, (threads) => ({
      value: threads.some((t) => t.id === threadId),
    }));
  }
  // Read only the last committed display. Do not reserve a turn or renew guest TTL.
  async display(guest: string, threadId: string, version: number) {
    const raw = await this.store.read(guest);
    const threads: Thread[] = raw ? JSON.parse(raw) : [];
    const thread = threads.find(
      (t) => t.id === threadId && t.expires > this.clock(),
    );
    if (!thread || thread.version !== version) return null;
    const result = thread.entries[thread.entries.length - 1]?.result;
    if (!result || result.version !== version || result.threadId !== threadId)
      return null;
    const comparison = result.kind === "comparison";
    const cards = comparison
      ? result.rows
      : result.kind === "results" || result.kind === "advisor"
        ? result.cards
        : null;
    if (
      !Array.isArray(cards) ||
      !cards.length ||
      (comparison && cards.length % 2)
    )
      return null;
    const visible = thread.state.visible;
    const width = comparison ? 2 : cards.length;
    if (!comparison && visible.length !== width) return null;
    const items: Pick<Item, "id" | "slug" | "name" | "ref">[] = [];
    for (const [i, card] of cards.entries()) {
      const matches = visible.filter((v) => v.ref === card?.ref);
      if (matches.length !== 1) return null;
      const source = matches[0];
      if (
        !card ||
        source.ref !== card.ref ||
        !card.name ||
        (!comparison &&
          (card.slug !== source.slug || card.name !== source.name))
      )
        return null;
      if (i < width) {
        if (items.some((x) => x.id === source.id || x.ref === source.ref))
          return null;
        items.push({
          id: source.id,
          slug: source.slug,
          ref: source.ref,
          name: card.name,
        });
      } else if (
        card.name !== items[i % width].name ||
        source.ref !== items[i % width].ref
      )
        return null;
    }
    return { items, expires: thread.expires };
  }
  async turn(
    guest: string,
    input: ChatDto,
    work: (
      state: State,
      remainingMs: () => number,
      scope: TurnScope,
    ) => Promise<Answer>,
    check?: (
      answer: Answer,
      remainingMs: number,
    ) => Promise<Answer | undefined>,
  ): Promise<Result> {
    try {
      const { requestId, threadId, version, message, choiceId } = input;
      const hash = createHash("sha256")
        .update(JSON.stringify([threadId, version, message, choiceId]))
        .digest("hex");
      const start = JSON.stringify([threadId, requestId]);
      const reserve = await this.modify<{
        result?: Result;
        thread?: Thread;
        reset?: boolean;
      }>(guest, (threads, now) => {
        let thread = threads.find((t) =>
          threadId ? t.id === threadId : t.start === start,
        );
        const reset = !!threadId && !thread;
        if (reset) thread = threads.find((t) => t.start === start);
        if (!thread) {
          thread = fresh(start, now);
          threads.push(thread);
        }
        const prev = thread.entries.find((e) => e.requestId === requestId);
        if (prev) {
          if (prev.hash !== hash) fail(409, "REQUEST_CONFLICT");
          if (!prev.result && now - prev.started >= this.turnMs)
            fail(503, "TURN_UNCERTAIN");
          return {
            value: {
              result:
                prev.result ?? ({ kind: "processing", requestId } as Result),
            },
          };
        }
        if (!reset && thread.version !== (version ?? 0))
          fail(409, "TURN_CONFLICT");
        const busy = thread.entries.find((e) => !e.result);
        if (busy) {
          if (now - busy.started >= this.turnMs) fail(503, "TURN_UNCERTAIN");
          fail(409, "TURN_CONFLICT");
        }
        thread.entries.push({
          turnId: randomUUID(),
          requestId,
          hash,
          started: now,
        });
        return { write: true, value: { thread, reset } };
      });
      // Revalidate policy receipts outside the transaction, including START replay.
      // Only a downgrade can replace a stored reply, without consuming another turn.
      const deliver = async (
        result: Result,
        deadline: number,
      ): Promise<Result> => {
        if (
          !check ||
          !["policy", "navigation", "knowledge"].includes(result.kind)
        )
          return result;
        const replacement = await check(
          result,
          Math.min(deadline, Date.parse(result.expiresAt)) - this.clock(),
        );
        const checked = await this.modify<Result | null>(
          guest,
          (threads, now) => {
            const target = threads.find((t) => t.id === result.threadId);
            if (!target) return { value: null };
            const entry = target.entries.find((e) => e.requestId === requestId);
            if (!entry?.result || entry.hash !== hash || now >= deadline)
              fail(503, "TURN_UNCERTAIN");
            const saved = entry.result;
            if (
              replacement &&
              (!saved.abstain || replacement.kind === "decline") &&
              saved.kind !== "decline"
            ) {
              const { requestId, threadId, version, expiresAt, choices, mode } =
                saved;
              entry.result = {
                ...replacement,
                requestId,
                threadId,
                version,
                expiresAt,
                choices,
                mode,
              };
              return { value: entry.result, write: true };
            }
            const { mark: internal, ...visible } = saved;
            return { value: visible };
          },
        );
        if (checked) return checked;
        if (!threadId) fail(503, "TURN_UNCERTAIN");
        return this.turn(guest, input, work, check);
      };
      if (reserve.result)
        return await deliver(reserve.result, this.clock() + this.turnMs);
      const thread = reserve.thread!;
      const current = thread.entries[thread.entries.length - 1];
      const deadline = Math.min(thread.expires, current.started + this.turnMs);
      const remainingMs = () => deadline - this.clock();
      const answer: Answer = reserve.reset
        ? {
            kind: "clarify",
            field: "product",
            reset: true,
            text: "Bạn muốn kiểm tra sản phẩm nào?",
          }
        : await work(thread.state, remainingMs, {
            id: current.turnId,
            guest: createHash("sha256").update(guest).digest("hex"),
            deadline,
            current: () =>
              this.modify(guest, (threads, now) => {
                const active = threads.find((t) => t.id === thread.id);
                const entry = active?.entries.find(
                  (e) => e.turnId === current.turnId,
                );
                return {
                  value:
                    !!entry &&
                    !entry.result &&
                    entry.hash === hash &&
                    active?.version === thread.version &&
                    now < deadline,
                };
              }),
          });
      const committed = await this.modify<Result | null>(
        guest,
        (threads, now) => {
          // Account for time spent awaiting the final read, including CAS retries.
          if (threadId && now >= thread.expires) return { value: null };
          const target = threads.find((t) => t.id === thread.id);
          const entry = target?.entries.find((e) => e.requestId === requestId);
          if (
            !target ||
            !entry ||
            entry.result ||
            entry.started !== current.started ||
            target.version !== thread.version ||
            now >= deadline
          )
            fail(503, "TURN_UNCERTAIN");
          target.expires = now + lifetime;
          target.state = thread.state;
          // Buttons are valid only for the version that issued them.
          const choices = target.state.choices.map((c) => {
            c.id = randomUUID();
            return { id: c.id, label: c.label };
          });
          const result = {
            ...answer,
            mode: this.options.mode ?? "test",
            requestId,
            threadId: target.id,
            version: ++target.version,
            expiresAt: new Date(target.expires).toISOString(),
            choices,
          };
          entry.result = result;
          return { write: true, value: result };
        },
      );
      // The expired thread can only produce the generic reset turn, never another tool call.
      return committed
        ? await deliver(committed, deadline)
        : this.turn(guest, input, work, check);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      return fail(503, "SESSION_UNAVAILABLE");
    }
  }
}
