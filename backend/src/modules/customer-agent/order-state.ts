import { createHmac, randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { ChatDto, fail } from './chat.controller';
import { orderIntent } from './order.controller';
import { timed } from './routing';

type Row = { id: string; status: string; createdAt: string };
export interface Reads {
  list(): Promise<Row[]>;
  track(id: string): Promise<object>;
  eligible(id: string): Promise<object>;
}
export interface OrderStore {
  read(): Promise<string | null>;
  swap(old: string | null, next: string, until: number): Promise<boolean>;
}
type Pick = { ref: string; trackChoiceId: string; returnChoiceId: string };
type Answer = {
  kind: string;
  requestId: string;
  threadId?: string;
  version?: number;
  expiresAt?: string;
  checkedAt?: string;
};
type Receipt = {
  key: string;
  digest: string;
  started: number;
  answer?: Answer;
  obsolete?: boolean;
};
type Thread = {
  id: string;
  version: number;
  until: number;
  ids: string[];
  choices: Pick[];
  entries: Receipt[];
};
type Operation = 'list_orders' | 'track_order' | 'return_eligibility' | 'decline' | 'clarify';
type Action = { op: Operation; order?: string; ref?: string };
type Held = {
  id: string;
  key: string;
  digest: string;
  started: number;
  action?: Action;
  processing?: boolean;
};
const missing = (): never => fail(404, 'ORDER_UNAVAILABLE');
const uncertain = (): never => fail(503, 'TURN_UNCERTAIN');

function actionFor(t: Thread, input: ChatDto): Action {
  if (input.message) return { op: orderIntent(input.message) };
  const i = t.choices.findIndex(
    (p) => p.trackChoiceId === input.choiceId || p.returnChoiceId === input.choiceId,
  );
  if (i < 0 || !t.ids[i]) return missing();
  const pick = t.choices[i];
  return {
    op: pick.trackChoiceId === input.choiceId ? 'track_order' : 'return_eligibility',
    order: t.ids[i],
    ref: pick.ref,
  };
}

// One sealed record per verified identity and login. A replay never renews it.
export class OrderTurns {
  constructor(
    private store: OrderStore,
    private check: (ids: string[]) => Promise<number>,
    private reads: Reads,
    private secret: string,
    private clock = Date.now,
  ) {}
  private hash(parts: unknown[]) {
    return createHmac('sha256', this.secret).update(JSON.stringify(parts)).digest('hex');
  }
  private async edit<T>(
    fn: (all: Thread[], now: number) => { value: T; write?: boolean },
  ): Promise<T> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const raw = await this.store.read(),
        now = this.clock();
      const all: Thread[] = (raw ? JSON.parse(raw) : []).filter((t: Thread) => t.until > now);
      const { value, write } = fn(all, now);
      if (
        !write ||
        (await this.store.swap(
          raw,
          JSON.stringify(all),
          Math.max(now + 1, ...all.map((t) => t.until)),
        ))
      )
        return value;
    }
    return uncertain();
  }
  private reserve(input: ChatDto, authUntil: number) {
    const { threadId, requestId, message, choiceId, version } = input;
    const key = this.hash(threadId ? ['THREAD', threadId, requestId] : ['START', requestId]);
    const digest = this.hash([threadId, version, message, choiceId]);
    return this.edit<Held>((all, now) => {
      let t = all.find((t) =>
        threadId ? t.id === threadId : t.entries.some((r) => r.key === key),
      );
      if (!t) {
        if (threadId) return missing();
        if (all.length >= 24) fail(429, 'RATE_LIMITED');
        t = {
          id: randomUUID(),
          version: 0,
          until: Math.min(authUntil, now + 900000),
          ids: [],
          choices: [],
          entries: [],
        };
        all.push(t);
      }
      const old = t.entries.find((r) => r.key === key);
      if (old) {
        if (old.obsolete) return missing();
        if (old.digest !== digest) fail(409, 'REQUEST_CONFLICT');
        if (!old.answer && now - old.started >= 4000) return uncertain();
        return { value: { key, digest, id: t.id, started: old.started, processing: !old.answer } };
      }
      const action = actionFor(t, input);
      const busy = t.entries.find((r) => !r.answer && !r.obsolete);
      if (busy && now - busy.started >= 4000) return uncertain();
      if (busy || t.version !== (version ?? 0)) fail(409, 'TURN_CONFLICT');
      if (t.entries.length >= 80) fail(429, 'RATE_LIMITED');
      t.entries.push({ key, digest, started: now });
      return { value: { key, digest, id: t.id, started: now, action }, write: true };
    });
  }
  private async perform(
    { op, order, ref }: Action,
    ms: number,
  ): Promise<{ card: { kind: string; [key: string]: unknown }; rows?: Row[] }> {
    if (op === 'clarify' || op === 'decline') return { card: { kind: op } };
    if (ms <= 0) return uncertain();
    try {
      return await timed(
        async () => {
          if (op === 'list_orders')
            return { card: { kind: 'orders' }, rows: await this.reads.list() };
          if (op === 'track_order')
            return { card: { kind: 'tracking', ref, ...(await this.reads.track(order!)) } };
          return { card: { kind: 'eligibility', ref, ...(await this.reads.eligible(order!)) } };
        },
        Math.min(2300, ms),
      );
    } catch (err) {
      if (err instanceof HttpException) {
        if ([403, 404].includes(err.getStatus())) return missing();
        if (err.getStatus() === 401) fail(401, 'SESSION_EXPIRED');
      }
      return {
        card: {
          kind: 'unverified',
          operation:
            op === 'list_orders' ? 'orders' : op === 'track_order' ? 'tracking' : 'eligibility',
        },
      };
    }
  }
  private current(all: Thread[], h: Held) {
    const t = all.find((t) => t.id === h.id);
    const r = t?.entries.find((r) => r.key === h.key && r.digest === h.digest && !r.obsolete);
    if (!t || !r) return missing();
    return { t, r };
  }
  async turn(input: ChatDto): Promise<Answer> {
    let h: Held | undefined;
    try {
      const authUntil = await this.check([]);
      const held = (h = await this.reserve(input, authUntil));
      if (held.processing) {
        const ids = await this.edit((all) => ({ value: this.current(all, held).t.ids }));
        await this.check(ids);
        return await this.edit((all) => {
          this.current(all, held);
          return { value: { kind: 'processing', requestId: input.requestId } };
        });
      }
      if (held.action) {
        const action = held.action;
        await this.check([]);
        const current = await this.edit((all) => ({ value: this.current(all, held).t }));
        if (this.clock() >= current.until) return missing();
        const checkedAt = new Date(this.clock()).toISOString();
        const { card, rows } = await this.perform(action, held.started + 4000 - this.clock());
        const ids = rows?.map((r) => r.id) ?? current.ids;
        const until = await this.check(ids);
        await this.edit((all, now) => {
          const { t, r } = this.current(all, held);
          if (r.answer || now >= held.started + 4000) return uncertain();
          if (rows) {
            for (const prev of t.entries)
              if (prev !== r) {
                prev.obsolete = true;
                delete prev.answer;
              }
            t.ids = ids;
            t.until = Math.min(now + 900000, until);
          }
          t.version++;
          t.choices = ids.map((_, i) => ({
            ref: 'O' + (i + 1),
            trackChoiceId: randomUUID(),
            returnChoiceId: randomUUID(),
          }));
          const extra = rows
            ? {
                orders: rows.map(({ createdAt, status }, i) => ({
                  ...t.choices[i],
                  createdAt,
                  status,
                })),
              }
            : 'ref' in card
              ? { choices: t.choices }
              : {};
          r.answer = {
            ...card,
            ...extra,
            requestId: input.requestId,
            threadId: t.id,
            version: t.version,
            checkedAt,
            expiresAt: new Date(t.until).toISOString(),
          };
          return { value: true, write: true };
        });
      }
      const ids = await this.edit((all) => ({ value: this.current(all, held).t.ids }));
      await this.check(ids);
      return await this.edit((all) => {
        const { r } = this.current(all, held);
        return { value: r.answer ?? uncertain() };
      });
    } catch (e) {
      if (e instanceof HttpException) {
        if (e.getStatus() === 404 && h) {
          const id = h.id;
          try {
            await this.edit((all) => {
              const t = all.find((t) => t.id === id);
              // A delayed replay must not wipe a newer, unrelated list.
              if (t?.entries.some((entry) => entry.key === h?.key && !entry.obsolete)) {
                t.choices = [];
                t.ids = [];
                for (const r of t.entries) {
                  r.obsolete = true;
                  delete r.answer;
                }
              }
              return { value: null, write: !!t };
            });
          } catch (cleanup) {
            if (cleanup instanceof HttpException && cleanup.getStatus() === 401) throw cleanup;
            fail(503, 'SESSION_UNAVAILABLE');
          }
        }
        // A business denial can arrive after the JWT or database session expired.
        if (e.getStatus() === 404) {
          try {
            await this.check([]);
          } catch (auth) {
            if (auth instanceof HttpException) throw auth;
            return fail(503, 'SESSION_UNAVAILABLE');
          }
        }
        throw e;
      }
      return fail(503, 'SESSION_UNAVAILABLE');
    }
  }
}
