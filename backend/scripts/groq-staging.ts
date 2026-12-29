import { scenarios, term, fixture, safeState } from './agent-staging-fixture';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import {
  GroqPort,
  groqModel,
  groqUrl,
  maxOutput,
  type Measurement,
} from '@modules/customer-agent/groq-transport';
import type { SearchTrace } from '@modules/customer-agent/routing';

const expires = Date.parse('2026-12-28T15:30:00+07:00');
const interval = 61000;
type Phase = 'g1-before' | 'g1-after';
type Review = {
  phase?: Phase;
  model: string;
  endpoint: string;
  region: string;
  plan: string;
  maxCalls: number;
  extraUsd: number;
  expires: number;
  checkedAt: number;
  salt: string;
  maskedDigest: string;
  remainingDay: number;
  tokensDay: number;
  tokensMinute: number;
  requestsMinute: number;
};
type Row = Measurement & {
  search?: SearchTrace;
  catalogReads?: number;
  caseId: string;
  calls: number;
  decision?: string;
  source?: string;
  listUsd?: number | null;
  elapsedMs?: number;
};

function admitted(r: Review, key: string, phase?: Phase) {
  const now = Date.now();
  const cap = phase ? 2 : 3;
  if (
    !r ||
    !/^gsk_[A-Za-z0-9_-]{28,200}$/.test(key) ||
    r.model !== groqModel ||
    r.endpoint !== groqUrl ||
    r.region !== 'global' ||
    r.plan !== 'Free' ||
    r.phase !== phase ||
    r.maxCalls !== cap ||
    r.extraUsd !== 0 ||
    r.expires !== expires ||
    !Number.isSafeInteger(r.checkedAt) ||
    now < r.checkedAt ||
    now - r.checkedAt > 300000 ||
    now + 2 * interval + 12000 >= expires ||
    !Number.isSafeInteger(r.remainingDay) ||
    r.remainingDay < cap ||
    r.remainingDay > 100 ||
    !Number.isSafeInteger(r.requestsMinute) ||
    r.requestsMinute < 1 ||
    r.requestsMinute > 10 ||
    !Number.isSafeInteger(r.tokensDay) ||
    r.tokensDay < cap * (4000 + maxOutput) ||
    r.tokensDay > 200000 ||
    !Number.isSafeInteger(r.tokensMinute) ||
    r.tokensMinute < 4000 + maxOutput ||
    r.tokensMinute > 8000 ||
    !/^[a-f0-9]{32}$/.test(r.salt)
  )
    return false;
  // Compare only the masked identifier shown in the Free project's key table.
  return (
    createHash('sha256')
      .update(r.salt + key.slice(0, 4) + '...' + key.slice(-4))
      .digest('hex') === r.maskedDigest
  );
}

// Single local run. Any concurrent launch or restart must fail, even after a timeout.
function journal(path: string, phase?: Phase) {
  let expected = JSON.stringify({ event: 'start', phase }) + '\n';
  writeFileSync(path, expected, { flag: 'wx', mode: 0o600, flush: true });
  const verify = () => {
    if (readFileSync(path, 'utf8') !== expected) throw Error('COUNTER_LOST');
  };
  return {
    verify,
    append(record: object) {
      verify();
      const line = JSON.stringify(record) + '\n';
      appendFileSync(path, line, { flush: true });
      expected += line;
      verify();
    },
  };
}

// A prior transport error or a successful baseline never authorizes the second send.
function priorMismatch(path: string) {
  const entries = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const [start, send, row, off] = entries;
  return (
    entries.length === 4 &&
    start.event === 'start' &&
    start.phase === 'g1-before' &&
    send.event === 'reserve' &&
    send.attempt === 1 &&
    send.caseId === 'G1' &&
    Number.isSafeInteger(send.at) &&
    Date.now() - send.at >= interval &&
    row.caseId === 'G1' &&
    row.calls === 1 &&
    row.status === 200 &&
    row.proposed === 'search_products' &&
    row.search?.reason === 'ARGUMENT_MISMATCH' &&
    row.catalogReads === 0 &&
    row.decision === 'decline' &&
    row.error === 'UNEXPECTED_RESULT' &&
    Number.isSafeInteger(row.input) &&
    row.input > 0 &&
    row.input <= scenarios[0].input &&
    Number.isSafeInteger(row.output) &&
    row.output >= 0 &&
    row.output <= maxOutput &&
    off.event === 'off' &&
    off.attempts === 1 &&
    off.error === row.error
  );
}

export async function smoke(review: Review, key: string, path: string, phase?: Phase) {
  const report = {
    phase,
    provider: 'Groq',
    model: groqModel,
    endpoint: groqUrl,
    region: 'global',
    synthetic: true,
    enabled: false,
    attempts: 0,
    extraUsd: 0,
    error: null as string | null,
    rows: [] as Row[],
  };
  if (!admitted(review, key, phase)) return { ...report, error: 'NOT_APPROVED' };
  let log: ReturnType<typeof journal>;
  const before = path + '.g1-before.jsonl';
  try {
    if (phase === 'g1-after' && !priorMismatch(before))
      return { ...report, error: 'NO_PRIOR_MISMATCH' };
    if (phase === 'g1-before' && existsSync(path + '.g1-after.jsonl'))
      return { ...report, error: 'CLOSED' };
    log = journal(phase ? path + '.' + phase + '.jsonl' : path, phase);
  } catch {
    return { ...report, error: 'NO_FRESH_COUNTER' };
  }
  let index = 0,
    lastSent = 0;
  let row: Row;
  const active = () =>
    report.enabled &&
    Date.now() < expires &&
    Date.now() >= review.checkedAt &&
    Date.now() - review.checkedAt < 600000;
  const port = new GroqPort({
    expires,
    active,
    measurement: () => row,
    reserve(state, bytes) {
      const now = Date.now();
      if (
        !active() ||
        (phase && (index !== 0 || report.attempts !== 0)) ||
        (phase === 'g1-after' && !priorMismatch(before)) ||
        !safeState(state, index) ||
        bytes > scenarios[index].input ||
        row.calls !== 0 ||
        report.attempts !== [0, 1, -1, 2][index] ||
        report.attempts >= review.maxCalls ||
        (lastSent && now - lastSent < interval) ||
        (report.attempts + 1) * (4000 + maxOutput) > review.tokensDay
      )
        throw Error('STOP');
      log.append({ event: 'reserve', caseId: row.caseId, attempt: report.attempts + 1, at: now });
      lastSent = now;
      report.attempts++;
      row.calls++;
      return key;
    },
  });
  try {
    const { shopping, stock, source, catalogReads } = fixture(port, (trace) => {
      row.search = trace;
    });
    report.enabled = true;
    let thread: { threadId: string; version: number } | undefined;
    let choiceId: string | undefined;
    for (const s of phase ? scenarios.slice(0, 1) : scenarios) {
      row = { caseId: s.id, calls: 0 };
      report.rows.push(row);
      if (s.question && lastSent) await wait(Math.max(0, lastSent + interval - Date.now()));
      log.verify();
      if (!active()) throw Error('DISABLED');
      const start = Date.now();
      const result = await shopping.run('staging-guest', {
        requestId: s.id,
        ...thread,
        ...(s.question ? { message: s.question } : { choiceId }),
      });
      row.elapsedMs = Date.now() - start;
      row.decision = result.kind;
      if (index === 0) row.catalogReads = catalogReads();
      row.listUsd =
        row.calls === 0
          ? 0
          : row.input === undefined || row.output === undefined
            ? null
            : (row.input * 17 + row.output * 36) / 100000000;
      thread = { threadId: result.threadId, version: result.version };
      if (index === 1 && Array.isArray(result.choices))
        choiceId = result.choices.find((c) => c.label === '30 ml')?.id;
      const citations = result.citations as { version: string }[] | undefined;
      if (index === 3 && citations?.[0]?.version === source.version) row.source = source.sourceId;
      if (
        row.calls !== Number(!!s.question) ||
        result.kind !== s.kind ||
        (row.input ?? 0) > s.input ||
        stock() !== Number(index >= 2) ||
        (index === 0 && (!Array.isArray(result.cards) || result.cards.length !== 2)) ||
        (index === 1 && (!choiceId || result.field !== 'ml')) ||
        (index === 2 && (result.status !== 'in_stock' || result.ml !== 30)) ||
        (index === 3 && (!row.source || result.abstain !== false || result.text !== term))
      )
        row.error ??= 'UNEXPECTED_RESULT';
      log.append(row);
      if (row.error) {
        report.error = row.error;
        break;
      }
      index++;
    }
  } catch {
    // Conversations may also expire after a provider timeout. Keep the first failure.
    report.error = report.rows[report.rows.length - 1]?.error ?? 'STOPPED';
  } finally {
    report.enabled = false;
    try {
      log.append({ event: 'off', attempts: report.attempts, error: report.error });
    } catch {
      report.error = 'COUNTER_LOST';
    }
  }
  return report;
}
