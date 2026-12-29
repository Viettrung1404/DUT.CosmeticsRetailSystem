import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';

export type Stage = 'route' | 'explain';
export type Usage = { inputTokens?: number; outputTokens?: number; totalTokens?: number };
export type Plan = {
  key: string;
  input: number;
  output: number;
  perMillionIn: number;
  perMillionOut: number;
  groupLimit: number;
  guestLimit: number;
};
type Receipt = {
  id: string;
  turn: string;
  guest: string;
  stage: Stage;
  at: number;
  max: number;
  state: 'held' | 'sending' | 'unknown' | 'cancelled' | 'paid';
  cost?: number;
  usage?: Usage;
};
export type Book = {
  plan: Plan;
  day: number;
  until: number;
  limit: number;
  spent: number;
  held: number;
  blocked: boolean;
  receipts: Receipt[];
};
export interface Accounts {
  change<T>(fn: (book: Book, now: number) => T): Promise<T>;
}
const day = (ms: number) => Math.floor(ms / 86400000);
const minute = (ms: number) => Math.floor(ms / 60000);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('BEDROCK_DENIED');
}
const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
const open = (r: Receipt) => ['held', 'sending', 'unknown'].includes(r.state);
function charge(p: Plan, input: number, output: number) {
  const amount = BigInt(p.perMillionIn) * BigInt(input) + BigInt(p.perMillionOut) * BigInt(output);
  const units = Number((amount + 999999n) / 1000000n);
  check(Number.isSafeInteger(units));
  return units;
}
function validate(b: Book, p: Plan, now: number, deadline: number) {
  check(b && b.blocked === false && Array.isArray(b.receipts) && isDeepStrictEqual(b.plan, p));
  check(
    p.key &&
      [
        p.input,
        p.output,
        p.perMillionIn,
        p.perMillionOut,
        p.groupLimit,
        p.guestLimit,
        b.limit,
        b.until,
      ].every(positive),
  );
  check(positive(deadline) && now < deadline && now < b.until && day(now) === b.day);
  const ids = new Set<string>(),
    keys = new Set<string>();
  for (const r of b.receipts) {
    const key = JSON.stringify([r.turn, r.stage]);
    check(r.id && r.turn && r.guest && !ids.has(r.id) && !keys.has(key));
    ids.add(r.id);
    keys.add(key);
    check(
      positive(r.at) &&
        r.at <= now &&
        day(r.at) === b.day &&
        ['route', 'explain'].includes(r.stage),
    );
    check(['held', 'sending', 'cancelled', 'paid'].includes(r.state));
    check(r.max === charge(p, p.input, Math.min(p.output, r.stage === 'route' ? 256 : 1024)));
    if (r.state === 'paid') {
      const { inputTokens: i, outputTokens: o, totalTokens: t } = r.usage ?? {};
      check(
        i !== undefined &&
          o !== undefined &&
          positive(i) &&
          Number.isSafeInteger(o) &&
          o >= 0 &&
          t === i + o,
      );
      check(
        i <= p.input &&
          o <= Math.min(p.output, r.stage === 'route' ? 256 : 1024) &&
          r.cost === charge(p, i, o),
      );
    } else check(r.cost === undefined && r.usage === undefined);
  }
  check(b.held === b.receipts.reduce((v, r) => v + (open(r) ? r.max : 0), 0));
  check(b.spent === b.receipts.reduce((v, r) => v + (r.cost ?? 0), 0));
  check(Number.isSafeInteger(b.spent + b.held) && b.spent + b.held <= b.limit);
}
function lookup(b: Book, id: string) {
  const r = b.receipts.find((x) => x.id === id);
  check(r);
  return r;
}
// All time and all mutations inside change belong to the common store, not the caller.
export class Ledger {
  constructor(
    private store: Accounts,
    readonly plan: Plan,
  ) {}
  // Read-only readiness check. Reserve repeats validation under the database lock.
  checkBook(book: Book, now: number) {
    validate(book, this.plan, now, book.until);
  }
  output(stage: Stage) {
    return Math.min(this.plan.output, stage === 'route' ? 256 : 1024);
  }
  reserve(turn: string, guest: string, stage: Stage, bytes: number, deadline: number) {
    return this.store.change((b, now) => {
      const p = this.plan;
      validate(b, p, now, deadline);
      check(guest && turn && positive(bytes) && bytes <= 16384);
      check(!b.receipts.some((r) => r.turn === turn && r.stage === stage));
      if (stage === 'explain')
        check(
          b.receipts.some(
            (r) =>
              r.turn === turn && r.guest === guest && r.stage === 'route' && r.state === 'paid',
          ),
        );
      const window = b.receipts.filter((r) => minute(r.at) === minute(now));
      check(
        window.length < Math.min(30, p.groupLimit) &&
          window.filter((r) => r.guest === guest).length < Math.min(6, p.guestLimit),
      );
      const max = charge(p, p.input, this.output(stage));
      check(max <= b.limit - b.spent - b.held);
      const id = randomUUID();
      b.held += max;
      b.receipts.push({ id, turn, guest, stage, at: now, max, state: 'held' });
      return id;
    });
  }
  start(id: string, deadline: number) {
    return this.store.change((b, now) => {
      validate(b, this.plan, now, deadline);
      const r = lookup(b, id);
      check(r.state === 'held' && minute(r.at) === minute(now));
      if (b.receipts.some((x) => x.state === 'sending')) return false;
      r.state = 'sending';
      return true;
    });
  }
  // Source checks may outlive the window in which the permit was granted.
  confirm(id: string, deadline: number) {
    return this.store.change((b, now) => {
      validate(b, this.plan, now, deadline);
      const r = lookup(b, id);
      check(r.state === 'sending' && minute(r.at) === minute(now));
    });
  }
  cancel(id: string, neverSent = false) {
    return this.store.change((b) => {
      const r = lookup(b, id);
      if (r.state === 'held' || (neverSent && r.state === 'sending')) {
        r.state = 'cancelled';
        b.held -= r.max;
      }
    });
  }
  uncertain(id: string) {
    return this.store.change((b) => {
      const r = lookup(b, id);
      if (r.state === 'sending') r.state = 'unknown';
    });
  }
  async settle(id: string, u: Usage) {
    // Return failure after commit so an invalid response cannot roll back a safety lock.
    const ok = await this.store.change((b) => {
      check(isDeepStrictEqual(b.plan, this.plan));
      const r = lookup(b, id);
      const { inputTokens: i, outputTokens: o, totalTokens: t } = u;
      const usage = { inputTokens: i, outputTokens: o, totalTokens: t };
      if (r.state === 'paid') {
        if (!isDeepStrictEqual(r.usage, usage)) b.blocked = true;
        return !b.blocked;
      }
      check(r.state === 'sending' || r.state === 'unknown');
      if (
        i === undefined ||
        o === undefined ||
        !positive(i) ||
        !Number.isSafeInteger(o) ||
        o < 0 ||
        !Number.isSafeInteger(t) ||
        i + o !== t
      ) {
        r.state = 'unknown';
        return false;
      }
      const cost = charge(b.plan, i, o);
      r.cost = cost;
      r.usage = usage;
      r.state = 'paid';
      b.held -= r.max;
      b.spent += cost;
      if (
        cost > r.max ||
        i > b.plan.input ||
        o > Math.min(b.plan.output, r.stage === 'route' ? 256 : 1024)
      )
        b.blocked = true;
      return !b.blocked;
    });
    check(ok);
  }
}
