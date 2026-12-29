import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Ledger, type Book, type Stage } from '@modules/customer-agent/bedrock-budget';
import {
  ConversePort,
  type ModelPort,
  type Settings,
} from '@modules/customer-agent/bedrock-transport';
import { sections } from '@modules/customer-agent/policy-source';
import type { SearchTrace } from '@modules/customer-agent/routing';
import { fixture, safeState, scenarios, term } from './agent-staging-fixture';

const target = {
  model: 'amazon.nova-lite-v1:0',
  region: 'us-east-2',
  project: 'default',
  profile: '',
  destinations: ['us-east-2'],
};
export const expires = Date.parse('2026-12-28T17:00:00+07:00');
const basePlan = {
  key: JSON.stringify(target),
  input: 4000,
  output: 1024,
  perMillionIn: 60_000_000,
  perMillionOut: 240_000_000,
  groupLimit: 4,
  guestLimit: 4,
};
const limit = 10_000_000;
export const conditions = {
  ...target,
  expires,
  iam: true,
  privacy: true,
  pricing: true,
  quota: true,
  any: true,
  converse: true,
  tools: true,
  account: true,
  plan: 'FREE',
  limit,
  extraUsd: 0,
  maxCalls: 4,
  perMillionIn: basePlan.perMillionIn,
  perMillionOut: basePlan.perMillionOut,
};
export const diagnostic = {
  ...conditions,
  phase: 'A1-403',
  limit: 1_000_000,
  maxCalls: 1,
};
export const followup = {
  ...conditions,
  phase: 'A2-A4',
  limit: 2_000_000,
  maxCalls: 3,
};
const latency = {
  ...followup,
  phase: 'A2-A4-latency',
  limit: followup.limit - 301440,
};
const ordered = {
  ...latency,
  phase: 'A2-A4-ordered',
  limit: latency.limit - 60480,
};
const sizes = {
  ...ordered,
  phase: 'A2-A4-sizes',
  limit: ordered.limit - 77040,
};
const quote = {
  ...sizes,
  phase: 'A4-quote',
  maxCalls: 2,
  limit: sizes.limit - 171840,
};
export const continuous = {
  ...conditions,
  phase: 'A1-A4',
  limit: 2_000_000,
  expires: Date.parse('2026-12-28T17:50:00+07:00'),
};
// CloudTrail reconciled all four calls, including the late 322/238 token response.
export const verifiedRun = {
  ...continuous,
  phase: 'A1-A4-delivery',
  limit: continuous.limit - 215640,
};
const profiles = {
  delivery: verifiedRun,
  continuous,
  full: conditions,
  diagnose: diagnostic,
  followup,
  latency,
  ordered,
  sizes,
  quote,
};
type Phase = keyof typeof profiles;
// Pin the closed incident, including the unresolved reservation and off event.
export function matchesPrior(
  path: string,
  receipt:
    | 'denied'
    | 'success'
    | 'timeout'
    | 'wrong-card'
    | 'multi'
    | 'fenced'
    | 'quoted'
    | 'late'
    | 'usage' = 'denied',
) {
  try {
    return (
      createHash('sha256').update(readFileSync(path)).digest('hex') ===
      {
        late: '92a85df76be1dd337e898a7f381ca8f6c9cc3c4fbbe7f75d070bb209ad648ce8',
        usage: 'df157ab6640180273e2b41792935fe45f1f35c930aaa731fa9cfb0133a1f2fed',
        quoted: '8977a4679996d6b475961690c9988ef98a392ec3544807952f5434a2eeb67363',
        fenced: 'ce0fe99dbe3a00e6f4d6c36a0cf870c7c5555c1f677a263ab2939f385c46adc5',
        multi: '2b364a46766758bd9dc3a7f03f5ba1765e662b56e8eb16960808dd32de947a4f',
        'wrong-card': '4e9259dfd2645e98ef657f06125c7443374851fca4b37b94cca7aacb236ff6c7',
        timeout: '5cbf4ae1b51fa8cfb61c7709242623ea8210f86752bacb741349839dca8ad771',
        success: '2d13bb17280ece56a4b7c808dc3e59d3e1e555e2f5ed4fb668e711387d4dce5b',
        denied: '37f736498af2dc8417121141f2f50baec09dab19fb0ea8c86e2e8ecf55afc077',
      }[receipt]
    );
  } catch {
    return false;
  }
}
type Review = typeof conditions & { checkedAt: number; phase?: string };
export function approved(review: Review, now: number, phase: Phase = 'full') {
  if (!review) return false;
  const { checkedAt, ...verified } = review;
  return (
    isDeepStrictEqual(verified, profiles[phase]) &&
    Number.isSafeInteger(checkedAt) &&
    now >= checkedAt &&
    now - checkedAt < 300_000 &&
    (profiles[phase].expires === expires || checkedAt >= expires) &&
    now + 5000 < profiles[phase].expires
  );
}

function open(path: string, lab: boolean, until: number, phase: Phase) {
  const { limit, maxCalls } = profiles[phase];
  const plan = {
    ...basePlan,
    groupLimit: maxCalls,
    guestLimit: maxCalls,
    output: phase === 'diagnose' ? 256 : basePlan.output,
  };
  let expected = JSON.stringify({ event: 'start', phase, lab, target, until, plan, limit }) + '\n';
  writeFileSync(path, expected, { flag: 'wx', mode: 0o600, flush: true });
  let book: Book = {
    plan,
    until,
    limit,
    held: 0,
    spent: 0,
    blocked: false,
    day: Math.floor(Date.now() / 86400000),
    receipts: [],
  };
  const verify = () => {
    if (readFileSync(path, 'utf8') !== expected) throw Error('COUNTER_LOST');
  };
  const append = (item: object) => {
    verify();
    const line = JSON.stringify(item) + '\n';
    appendFileSync(path, line, { flush: true });
    expected += line;
    verify();
  };
  const ledger = new Ledger(
    {
      async change(fn) {
        verify();
        const next: Book = JSON.parse(JSON.stringify(book));
        const result = fn(next, Date.now());
        if (next.receipts.length > maxCalls) throw Error('LIMIT');
        const { held, spent, blocked, receipts } = next;
        append({
          event: 'book',
          held,
          spent,
          blocked,
          receipts: receipts.map(({ stage, at, state, max, cost, usage }) => ({
            stage,
            at,
            state,
            max,
            cost,
            usage,
          })),
        });
        book = next;
        return result;
      },
    },
    plan,
  );
  return { verify, append, ledger, book: () => book };
}
type Call = {
  stage: Stage;
  stats: Record<string, number>;
  proposed?: string;
  argsMatch?: boolean;
  refIndex?: number;
  cityMatch?: boolean;
  mlSupplied?: boolean;
  quoteShape?: 'exact' | 'changed' | 'invalid' | 'fenced';
};
type Row = {
  caseId: string;
  calls: Call[];
  search?: SearchTrace;
  decision?: string;
  elapsedMs?: number;
  turnVersion?: number;
  continuous?: boolean;
  field?: 'ml';
  stockStatus?: 'in_stock' | 'other';
  choiceMl?: 30;
  abstain?: boolean;
  quoteMatch?: boolean;
  source?: string;
  version?: string;
  catalogReads?: number;
  stockReads?: number;
  ok?: boolean;
};
type Run =
  | { fake: NonNullable<Settings['fake']>; staging?: never; review?: never }
  | { fake?: never; staging: NonNullable<Settings['staging']>; review: Review };

export async function smoke(path: string, run: Run, phase: Phase = 'full') {
  const lab = !!run.fake;
  const report = {
    ...target,
    ...(phase !== 'full' ? { phase: profiles[phase].phase } : {}),
    lab,
    synthetic: true,
    enabled: false,
    attempts: 0,
    started: Date.now(),
    heldNanoUsd: 0,
    spentNanoUsd: 0,
    rows: [] as Row[],
    error: null as string | null,
  };
  const ready = () =>
    lab
      ? process.env.NODE_ENV === 'test' && !run.staging
      : process.env.NODE_ENV === 'staging' &&
        !!run.staging &&
        approved(run.review!, Date.now(), phase);
  if (!ready()) return { ...report, error: 'NOT_APPROVED' };
  const until = lab ? Date.now() + 60_000 : profiles[phase].expires;
  let log: ReturnType<typeof open>;
  try {
    log = open(path, lab, until, phase);
  } catch {
    return { ...report, error: 'NO_FRESH_COUNTER' };
  }
  const policyOnly = phase === 'quote';
  const resume = ['followup', 'latency', 'ordered', 'sizes'].includes(phase);
  let index = policyOnly ? 3 : resume ? 1 : 0,
    row: Row,
    call: Call;
  const transport = new ConversePort({
    access: () => ({
      target,
      mode: !report.enabled || !ready() ? 'off' : lab ? 'fake' : 'live',
      lab,
      smoke: !lab,
      ...(run.review ? { approval: run.review } : {}),
    }),
    ledger: log.ledger,
    fake: run.fake,
    staging: run.staging,
    observe(_, name, value) {
      if (!report.enabled) return;
      call.stats[name] = value ?? (call.stats[name] ?? 0) + 1;
      if (name === 'transfer') report.attempts++;
    },
  });
  const order: Stage[][] = [['route'], ['route'], [], ['route', 'explain']];
  const port: ModelPort = {
    timeouts: transport.timeouts,
    async send(scope, stage, body, allowed) {
      log.verify();
      const state = JSON.parse(body.messages?.[0]?.content?.[0]?.text ?? '');
      const { sourceId, sectionId, version, text } = sections(source)[0];
      const safe =
        stage === 'route'
          ? safeState(state, index)
          : isDeepStrictEqual(state, {
              question: scenarios[3].question,
              instruction: 'Chỉ trả các trích đoạn nguyên văn được cung cấp.',
              evidence: [{ sourceId, sectionId, version, text }],
            });
      if (
        !ready() ||
        !report.enabled ||
        !safe ||
        text !== term ||
        order[index][row.calls.length] !== stage ||
        body.messages?.length !== 1 ||
        body.messages[0].content?.length !== 1 ||
        Buffer.byteLength(JSON.stringify(body)) > 2000
      )
        throw Error('UNSAFE_STAGE');
      call = { stage, stats: {} };
      row.calls.push(call);
      // Replay the historical 800 ms ceiling only in the A08 offline control.
      const bounded =
        lab && phase === 'followup'
          ? { ...scope, deadline: Math.min(scope.deadline, Date.now() + 900) }
          : scope;
      const response = await transport.send(bounded, stage, body, allowed);
      const blocks = response.output?.message?.content ?? [];
      call.stats.blocks = blocks.length;
      if (stage === 'explain') {
        const text = blocks[0]?.text ?? '';
        try {
          call.quoteShape = isDeepStrictEqual(JSON.parse(text), state.evidence)
            ? 'exact'
            : 'changed';
        } catch {
          call.quoteShape = text.trimStart().startsWith('```') ? 'fenced' : 'invalid';
        }
      }
      if (stage === 'route') {
        const tool = blocks.find((b) => b.toolUse)?.toolUse;
        const name = tool?.name ?? '';
        call.proposed = [
          'search_products',
          'clarify',
          'check_stock',
          'search_policy',
          'decline',
        ].includes(name)
          ? name
          : 'other';
        if (index === 1) {
          if (name === 'check_stock') {
            const args = tool?.input as Record<string, unknown> | undefined;
            call.refIndex = state.refs.indexOf(args?.ref) + 1;
            call.cityMatch = args?.city === 'Đà Nẵng';
            call.mlSupplied = args?.ml !== undefined;
          }
          call.argsMatch =
            name === 'check_stock'
              ? isDeepStrictEqual(tool?.input, {
                  ref: state.refs[1],
                  city: 'Đà Nẵng',
                })
              : name === 'clarify' && isDeepStrictEqual(tool?.input, { field: 'ml' });
        }
        if (index === 3)
          call.argsMatch = isDeepStrictEqual(tool?.input, {
            query: scenarios[3].question,
          });
      }
      return response;
    },
  };
  const { shopping, prepareCards, stock, catalogReads, source } = fixture(
    port,
    (trace) => {
      row.search = trace;
    },
    true,
  );
  try {
    report.enabled = true;
    let thread: { threadId: string; version: number } | undefined;
    let choiceId: string | undefined;
    if (resume) thread = await prepareCards();
    for (const s of scenarios.slice(index, phase === 'diagnose' ? 1 : undefined)) {
      log.verify();
      if (!ready()) throw Error('OFF');
      row = { caseId: 'A' + (index + 1), calls: [] };
      report.rows.push(row);
      const start = Date.now();
      const result = await shopping.run('staging-guest', {
        requestId: row.caseId,
        ...thread,
        ...(s.question ? { message: s.question } : { choiceId }),
      });
      row.elapsedMs = Date.now() - start;
      row.decision = result.kind;
      if (index === 1 && result.field === 'ml') row.field = 'ml';
      if (index === 2) {
        if (result.ml === 30) row.choiceMl = 30;
        row.stockStatus = result.status === 'in_stock' ? 'in_stock' : 'other';
      }
      if (index === 3) {
        if (typeof result.abstain === 'boolean') row.abstain = result.abstain;
        row.quoteMatch = result.text === term;
      }
      row.catalogReads = catalogReads();
      row.stockReads = stock();
      row.turnVersion = result.version;
      row.continuous =
        (!thread || result.threadId === thread.threadId) &&
        result.version === (thread?.version ?? 0) + 1;
      thread = { threadId: result.threadId, version: result.version };
      if (index === 1 && Array.isArray(result.choices))
        choiceId = result.choices.find((c) => c.label === '30 ml')?.id;
      const citations = result.citations as { version: string; sourceId: string }[] | undefined;
      if (
        index === 3 &&
        citations?.length === 1 &&
        citations[0].version === source.version &&
        citations[0].sourceId === source.sourceId
      ) {
        row.source = source.sourceId;
        row.version = source.version;
      }
      row.ok =
        row.continuous &&
        result.kind === s.kind &&
        row.calls.length === order[index].length &&
        row.calls.every(
          ({ stats: t }) =>
            t.send === 1 && t.handler === 1 && t.transfer === 1 && t.attempts === 1 && !t.failure,
        ) &&
        !log.book().blocked &&
        !log.book().held &&
        catalogReads() === Number(!policyOnly) &&
        stock() === Number(!policyOnly && index >= 2) &&
        (index !== 0 ||
          (row.search?.reason === 'MATCH' &&
            Array.isArray(result.cards) &&
            result.cards.length === 2)) &&
        (index !== 1 || (!!choiceId && result.field === 'ml')) &&
        (index !== 2 || (result.status === 'in_stock' && result.ml === 30)) &&
        (index !== 3 || (!!row.source && !result.abstain && result.text === term));
      log.append(row);
      if (!row.ok) {
        const stats = row.calls.find((c) => c.stats.failure)?.stats;
        report.error = stats?.abort
          ? 'TIMEOUT'
          : stats?.denied
            ? 'DENIED'
            : stats?.throttled
              ? 'THROTTLED'
              : stats
                ? 'TRANSPORT_OR_USAGE'
                : 'UNEXPECTED_RESULT';
        break;
      }
      index++;
    }
  } catch {
    report.error = 'STOPPED';
  } finally {
    report.enabled = false;
    report.heldNanoUsd = log.book().held;
    report.spentNanoUsd = log.book().spent;
    try {
      log.append({
        event: 'off',
        attempts: report.attempts,
        error: report.error,
      });
    } catch {
      report.error = 'COUNTER_LOST';
    }
  }
  return report;
}
