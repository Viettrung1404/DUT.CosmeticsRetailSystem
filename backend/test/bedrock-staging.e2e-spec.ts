import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Ledger, type Book } from '@modules/customer-agent/bedrock-budget';
import { approved, conditions, continuous, expires, smoke } from '../scripts/bedrock-staging';
import { output, query, search, tool } from '@modules/customer-agent/__tests__/bedrock-lab';

let dir: string, path: string;
beforeEach(() => {
  // Keep real elapsed time, but never depend on crossing a wall-clock minute during SDK setup.
  const start = performance.now();
  jest
    .spyOn(Date, 'now')
    .mockImplementation(() => expires - 90_000 + Math.floor(performance.now() - start));
  dir = mkdtempSync(join(tmpdir(), 'glowup-aws-'));
  path = join(dir, 'once.jsonl');
});
afterEach(() => {
  jest.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

test('A03 a reservation cannot be dispatched in the next UTC minute', async () => {
  const plan = {
    key: 'offline',
    input: 4000,
    output: 256,
    perMillionIn: 60_000_000,
    perMillionOut: 240_000_000,
    groupLimit: 3,
    guestLimit: 3,
  };
  let now = 59_999;
  const book: Book = {
    plan,
    day: 0,
    until: 120_000,
    limit: 2_000_000,
    held: 0,
    spent: 0,
    blocked: false,
    receipts: [],
  };
  const ledger = new Ledger({ change: async (fn) => fn(book, now) }, plan);
  const id = await ledger.reserve('one', 'guest', 'route', 100, 60_799);
  now++;
  await expect(ledger.start(id, 60_799)).rejects.toThrow('BEDROCK_DENIED');
  expect(book.receipts[0].state).toBe('held');
});

test('GU-AWS-01 A01 requires exact plan, target, budget and fresh review', async () => {
  const now = expires - 90_000;
  const review = { ...conditions, checkedAt: now };
  expect(approved(review, now)).toBe(true);
  for (const field of Object.keys(review)) {
    expect(approved({ ...review, [field]: undefined }, now)).toBe(false);
  }
  expect(approved(review, expires)).toBe(false);
  expect(approved({ ...review, checkedAt: now - 300_001 }, now)).toBe(false);
  expect(approved({ ...review, region: 'us-east-1' }, now)).toBe(false);
  expect(approved({ ...review, profile: 'global' }, now)).toBe(false);
  const staging = jest.fn();
  expect(await smoke(path, { review, staging })).toMatchObject({
    attempts: 0,
    error: 'NOT_APPROVED',
  });
  expect(staging).not.toHaveBeenCalled();
});

test('GU-AWS-02 A02 actual SDK with synthetic replies, button, provenance and accounting', async () => {
  const sizes: number[] = [];
  const fake = jest.fn(async (raw: string) => {
    sizes.push(Buffer.byteLength(raw));
    const state = JSON.parse(JSON.parse(raw).messages[0].content[0].text);
    const body = [
      search(),
      output([tool('clarify', { field: 'ml' })]),
      output([tool('search_policy', { query })]),
      output([{ text: JSON.stringify(state.evidence) }], 'end_turn'),
    ][sizes.length - 1];
    return { status: 200, body };
  });
  const r = await smoke(path, { fake });
  expect(r).toMatchObject({
    lab: true,
    error: null,
    enabled: false,
    attempts: 4,
    heldNanoUsd: 0,
    spentNanoUsd: 33600,
  });
  expect(r.rows.map((x) => x.calls.length)).toEqual([1, 1, 0, 2]);
  expect(r.rows[2]).toMatchObject({
    decision: 'stock',
    stockReads: 1,
    ok: true,
  });
  expect(r.rows[3].source).toMatch(/^page-/);
  expect(r.rows.every((x) => x.ok)).toBe(true);
  expect(Math.max(...sizes)).toBeLessThan(2048);
  console.info(JSON.stringify({ mock: true, provider: 'Bedrock', sizes }));
  const log = readFileSync(path, 'utf8');
  expect(log).not.toMatch(
    /question|evidence|serum|staging-guest|choiceId|threadId|toolUseId|[a-f0-9]{8}-[a-f0-9]{4}-4/i,
  );
  expect(JSON.parse(log.trim().split('\n').pop()!)).toEqual({
    event: 'off',
    attempts: 4,
    error: null,
  });
  expect((await smoke(path, { fake })).error).toBe('NO_FRESH_COUNTER');
  expect(fake).toHaveBeenCalledTimes(4);
});

test.each([403, 429, 503, 200])(
  'GU-AWS-02 A03 HTTP %i without usage locks reservation',
  async (status) => {
    const fake = jest.fn(async () => ({
      status,
      body: {
        message: 'private@example.test',
        __type: status === 429 ? 'ThrottlingException' : 'AccessDeniedException',
      },
    }));
    const r = await smoke(path, { fake });
    expect(r).toMatchObject({
      enabled: false,
      attempts: 1,
      heldNanoUsd: 301440,
      spentNanoUsd: 0,
    });
    expect(r.error).toBeTruthy();
    expect(r.rows[0].calls[0].stats.httpStatus).toBe(status);
    expect(fake).toHaveBeenCalledTimes(1);
    const log = readFileSync(path, 'utf8');
    expect(log).toContain('unknown');
    expect(log + JSON.stringify(r)).not.toContain('private@example');
  },
);

test('A03 no more sends after loss of journal', async () => {
  const fake = jest.fn(async () => {
    writeFileSync(path, 'changed');
    return { status: 200, body: search() };
  });
  expect(await smoke(path, { fake })).toMatchObject({
    attempts: 1,
    enabled: false,
    error: 'COUNTER_LOST',
  });
  expect(fake).toHaveBeenCalledTimes(1);
});

test('A03 invalid tool argument yields filtered trace and no read', async () => {
  const fake = async () => ({
    status: 200,
    body: output([
      tool('search_products', {
        query: 'private@example.test',
        op: 'LTE',
        limit: 2,
        vnd: 300,
      }),
    ]),
  });
  const r = await smoke(path, { fake });
  expect(r).toMatchObject({
    error: 'UNEXPECTED_RESULT',
    enabled: false,
    attempts: 1,
  });
  expect(r.rows[0]).toMatchObject({
    catalogReads: 0,
    decision: 'decline',
    search: { op: 'expected_LT_received_LTE', vnd: 'unscaled_thousands' },
  });
  expect(readFileSync(path, 'utf8') + JSON.stringify(r)).not.toContain('private@example');
});

import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { scoped } from '../scripts/agent-bedrock.cjs';

test('A01 staged SDK uses only the pinned signer and blocks another model before HTTP', async () => {
  const credentials = {
    accessKeyId: 'test',
    secretAccessKey: 'test',
    sessionToken: 'test',
  };
  const region = 'us-east-2';
  const auth = new BedrockRuntimeClient({ region, credentials });
  const signer = scoped(await auth.config.signer(), () => true);
  const handle = jest.fn(async (r) => {
    expect(r.headers.authorization).toContain('/us-east-2/bedrock/aws4_request');
    throw Error('NETWORK_DISABLED');
  });
  const client = new BedrockRuntimeClient({
    region,
    credentials,
    maxAttempts: 1,
    signer,
    requestHandler: { metadata: new NodeHttpHandler().metadata, handle },
  });
  const submit = (modelId: string) =>
    client.send(
      new ConverseCommand({
        modelId,
        messages: [],
        inferenceConfig: { maxTokens: 256 },
      }),
    );
  try {
    await expect(submit(conditions.model)).rejects.toThrow('NETWORK_DISABLED');
    await expect(submit('other')).rejects.toThrow('STOP');
    expect(handle).toHaveBeenCalledTimes(1);
  } finally {
    client.destroy();
    auth.destroy();
  }
});

test('A03 deadline aborts the request, closes the run and retains unconfirmed cost', async () => {
  const fake = jest.fn(
    async (_raw: string, signal: AbortSignal) =>
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(Error('test timeout')), {
          once: true,
        });
      }),
  );
  const r = await smoke(path, { fake });
  expect(r).toMatchObject({
    enabled: false,
    attempts: 1,
    heldNanoUsd: 301440,
    error: 'TIMEOUT',
  });
  expect(r.rows).toHaveLength(1);
  expect(fake).toHaveBeenCalledTimes(1);
});

test('A03 tampered quote cannot pass the source check', async () => {
  const replies = [
    search(),
    output([tool('clarify', { field: 'ml' })]),
    output([tool('search_policy', { query })]),
    output([{ text: '[]' }], 'end_turn'),
  ];
  const fake = async () => ({ status: 200, body: replies.shift() });
  const r = await smoke(path, { fake });
  expect(r).toMatchObject({
    enabled: false,
    attempts: 4,
    error: 'UNEXPECTED_RESULT',
  });
  expect(r.rows[3].ok).toBe(false);
  expect(r.rows[3].source).toBeUndefined();
});

test.each([
  ['no identity-based policy allows this action', 'denyIdentity'],
  ['explicit deny in a service control policy', 'denyOrganization'],
  ['AWS Marketplace subscription required', 'denySubscription'],
  ['not available on the Free plan', 'denyPlan'],
  ['invalid payment method', 'denyBilling'],
  ['Model is not available for this account. Contact AWS Sales.', 'denyAccountModel'],
  ['unrecognized restriction', 'denyUnknown'],
])('A03 only a bounded 403 category survives for %s', async (message, category) => {
  const fake = async () => ({
    status: 403,
    body: {
      __type: 'AccessDeniedException',
      message: 'private@example.test ' + message,
    },
  });
  const r = await smoke(path, { fake });
  expect(r).toMatchObject({ attempts: 1, error: 'DENIED', enabled: false });
  expect(r.rows[0].calls[0].stats[category]).toBe(1);
  const trace = readFileSync(path, 'utf8') + JSON.stringify(r);
  expect(trace).not.toContain('private@example.test');
  expect(trace).not.toContain(message);
});

import { diagnostic, matchesPrior, followup } from '../scripts/bedrock-staging';

test('GU-AWS-04 A05 requires a distinct approval and original journal', () => {
  const now = expires - 60_000;
  expect(approved({ ...conditions, checkedAt: now }, now, 'diagnose')).toBe(false);
  expect(approved({ ...diagnostic, checkedAt: now }, now, 'diagnose')).toBe(true);
  expect(approved({ ...diagnostic, checkedAt: now }, now)).toBe(false);
  expect(matchesPrior(path)).toBe(false);
  writeFileSync(path, '{"event":"off","error":"DENIED"}');
  expect(matchesPrior(path)).toBe(false);
});

test.each([200, 403])('A05 one call on HTTP %i, closes even on success', async (status) => {
  const fake = jest.fn(async () => ({
    status,
    body:
      status === 200
        ? search()
        : {
            __type: 'AccessDeniedException',
            message:
              'Your account is not authorized to invoke this API operation. Please contact AWS Support. private@example.test',
          },
  }));
  const r = await smoke(path, { fake }, 'diagnose');
  expect(r).toMatchObject({
    attempts: 1,
    enabled: false,
    error: status === 200 ? null : 'DENIED',
  });
  expect(r.rows).toHaveLength(1);
  if (status === 403)
    expect(r.rows[0].calls[0].stats).toMatchObject({
      denyAccount: 1,
      supportRequested: 1,
      notAuthorized: 1,
    });
  const log = readFileSync(path, 'utf8');
  expect(log).not.toMatch(/private@example|AWS Support/);
  expect(JSON.parse(log.split('\n')[0])).toMatchObject({
    limit: 1000000,
    plan: { groupLimit: 1, guestLimit: 1, output: 256 },
  });
  expect((await smoke(path, { fake }, 'diagnose')).error).toBe('NO_FRESH_COUNTER');
  expect(fake).toHaveBeenCalledTimes(1);
});

test('A05 signer blocks a second HTTP attempt', async () => {
  const sign = jest.fn();
  const signer = scoped({ sign }, () => true, 1);
  const hostname = 'bedrock-runtime.us-east-2.amazonaws.com';
  const req = {
    method: 'POST',
    protocol: 'https:',
    hostname,
    headers: { host: hostname },
    path: '/model/amazon.nova-lite-v1%3A0/converse',
    body: JSON.stringify({ inferenceConfig: { maxTokens: 256 } }),
  };
  await signer.sign(req, {});
  await expect(signer.sign(req, {})).rejects.toThrow('STOP');
  expect(sign).toHaveBeenCalledTimes(1);
});

test('A06 seed local A1, use actual A2 choice and verify policy attribution', async () => {
  const caps: number[] = [];
  const fake = jest.fn(async (raw: string) => {
    const body = JSON.parse(raw);
    const state = JSON.parse(body.messages[0].content[0].text);
    caps.push(body.inferenceConfig.maxTokens);
    if (caps.length === 1) {
      expect(state.refs).toHaveLength(2);
      expect(state.question).toBe('Chai thứ hai ở Đà Nẵng còn không?');
      return { status: 200, body: output([tool('clarify', { field: 'ml' })]) };
    }
    expect(state.question).toBe(query);
    return {
      status: 200,
      body: state.evidence
        ? output([{ text: JSON.stringify(state.evidence) }], 'end_turn')
        : output([tool('search_policy', { query })]),
    };
  });
  const r = await smoke(path, { fake }, 'followup');
  expect(r).toMatchObject({
    phase: 'A2-A4',
    attempts: 3,
    error: null,
    enabled: false,
    heldNanoUsd: 0,
  });
  expect(caps).toEqual([256, 256, 1024]);
  expect(r.rows.map((x) => x.calls.length)).toEqual([1, 0, 2]);
  expect(r.rows[0]).toMatchObject({ caseId: 'A2', field: 'ml', stockReads: 0 });
  expect(r.rows[1]).toMatchObject({
    caseId: 'A3',
    choiceMl: 30,
    stockStatus: 'in_stock',
    stockReads: 1,
  });
  expect(r.rows[2]).toMatchObject({
    caseId: 'A4',
    quoteMatch: true,
    abstain: false,
    stockReads: 1,
  });
  expect(r.rows[2].source).toMatch(/^page-/);
  expect(await smoke(path, { fake }, 'followup')).toMatchObject({
    error: 'NO_FRESH_COUNTER',
    attempts: 0,
  });
  expect(fake).toHaveBeenCalledTimes(3);
});

test('A07 prior receipt, approval and failure must not allow extra sends', async () => {
  const now = expires - 60000;
  expect(approved({ ...followup, checkedAt: now }, now, 'followup')).toBe(true);
  expect(approved({ ...diagnostic, checkedAt: now }, now, 'followup')).toBe(false);
  expect(approved({ ...conditions, checkedAt: now }, now, 'followup')).toBe(false);
  expect(matchesPrior(path, 'success')).toBe(false);
  const fake = jest.fn(async () => ({
    status: 200,
    body: output([tool('decline', {})]),
  }));
  const r = await smoke(path, { fake }, 'followup');
  expect(r).toMatchObject({
    attempts: 1,
    enabled: false,
    error: 'UNEXPECTED_RESULT',
  });
  expect(r.rows).toHaveLength(1);
  expect(r.rows[0].stockReads).toBe(0);
  expect(matchesPrior(path, 'success')).toBe(false);
});

test('A07 signer follows route, route, explain only', async () => {
  const sign = jest.fn();
  const signer = scoped({ sign }, () => true, 3);
  const hostname = 'bedrock-runtime.us-east-2.amazonaws.com';
  const send = (maxTokens: number) =>
    signer.sign(
      {
        method: 'POST',
        protocol: 'https:',
        hostname,
        headers: { host: hostname },
        path: '/model/amazon.nova-lite-v1%3A0/converse',
        body: JSON.stringify({ inferenceConfig: { maxTokens } }),
      },
      {},
    );
  await expect(send(1024)).rejects.toThrow('STOP');
  await send(256);
  await send(256);
  await expect(send(256)).rejects.toThrow('STOP');
  await send(1024);
  await expect(send(1024)).rejects.toThrow('STOP');
  expect(sign).toHaveBeenCalledTimes(3);
});

test.each(['followup', 'latency'] as const)(
  'A08 1100ms responses in %s',
  async (phase) => {
    let n = 0;
    const fake = async (raw: string) => {
      const state = JSON.parse(JSON.parse(raw).messages[0].content[0].text);
      n++;
      if (n !== 2) await new Promise((r) => setTimeout(r, 1100));
      return {
        status: 200,
        body:
          n === 1
            ? output([tool('clarify', { field: 'ml' })])
            : n === 2
              ? output([tool('search_policy', { query })])
              : output([{ text: JSON.stringify(state.evidence) }], 'end_turn'),
      };
    };
    const r = await smoke(path, { fake }, phase);
    if (phase === 'followup') {
      expect(r).toMatchObject({
        attempts: 1,
        enabled: false,
        heldNanoUsd: 301440,
        error: 'TIMEOUT',
      });
    } else {
      expect(r).toMatchObject({
        attempts: 3,
        enabled: false,
        heldNanoUsd: 0,
        error: null,
      });
      expect(r.rows.map((x) => x.ok)).toEqual([true, true, true]);
      expect(JSON.parse(readFileSync(path, 'utf8').split('\n')[0]).limit).toBe(1698560);
    }
  },
  9000,
);

test.each([0, 1])('A09 current stock reference at index %i stays bound to ordinal', async (i) => {
  let aliases: string[] = [];
  const fake = async (raw: string) => {
    const state = JSON.parse(JSON.parse(raw).messages[0].content[0].text);
    if (state.refs) {
      aliases = state.refs;
      return {
        status: 200,
        body: output([tool('check_stock', { ref: aliases[i], city: 'Đà Nẵng' })]),
      };
    }
    return {
      status: 200,
      body: state.evidence
        ? output([{ text: JSON.stringify(state.evidence) }], 'end_turn')
        : output([tool('search_policy', { query })]),
    };
  };
  const r = await smoke(path, { fake }, 'followup');
  expect(aliases[0]).toMatch(/^card_1_/);
  expect(aliases[1]).toMatch(/^card_2_/);
  expect(r.rows[0].calls[0].refIndex).toBe(i + 1);
  expect(r.rows[0].decision).toBe(i === 0 ? 'decline' : 'clarify');
  expect(r.rows[0].stockReads).toBe(0);
  expect(r.attempts).toBe(i === 0 ? 1 : 3);
  expect(readFileSync(path, 'utf8')).not.toContain(aliases[0]);
});

test('A10 multiple stock calls, invented volume and first card stay blocked', async () => {
  let hint = false;
  const fake = async (raw: string) => {
    const body = JSON.parse(raw);
    hint = body.system[0].text.includes('multiple sizes');
    const { refs } = JSON.parse(body.messages[0].content[0].text);
    return {
      status: 200,
      body: output(
        refs.map((ref: string) => tool('check_stock', { ref, city: 'Đà Nẵng', ml: 30 })),
      ),
    };
  };
  const r = await smoke(path, { fake }, 'followup');
  expect(hint).toBe(true);
  expect(r.rows[0]).toMatchObject({
    decision: 'decline',
    stockReads: 0,
    calls: [{ stats: { tools: 2 }, refIndex: 1, mlSupplied: true }],
  });
});

test.each([false, true])('A11 raw evidence only, fenced=%s', async (fenced) => {
  let explicit = false;
  const fake = async (raw: string) => {
    const body = JSON.parse(raw);
    const state = JSON.parse(body.messages[0].content[0].text);
    if (body.toolConfig) return { status: 200, body: output([tool('search_policy', { query })]) };
    explicit = body.system[0].text.includes('No Markdown');
    const json = JSON.stringify(state.evidence);
    return {
      status: 200,
      body: output([{ text: fenced ? '```json\n' + json + '\n```' : json }], 'end_turn'),
    };
  };
  const r = await smoke(path, { fake }, 'quote');
  expect(explicit).toBe(true);
  expect(r.attempts).toBe(2);
  expect(r.rows).toHaveLength(1);
  expect(r.rows[0]).toMatchObject({
    caseId: 'A4',
    catalogReads: 0,
    stockReads: 0,
    abstain: fenced,
    ok: !fenced,
  });
});

test('A12 default Bedrock accepts measured latency throughout a single conversation', async () => {
  let sends = 0;
  const fake = async (raw: string) => {
    const state = JSON.parse(JSON.parse(raw).messages[0].content[0].text);
    const n = ++sends;
    if (n === 2 || n === 4) await new Promise((r) => setTimeout(r, n === 2 ? 1100 : 1352));
    return {
      status: 200,
      body: [
        search(),
        output([tool('clarify', { field: 'ml' })]),
        output([tool('search_policy', { query })]),
        output([{ text: JSON.stringify(state.evidence) }], 'end_turn'),
      ][n - 1],
    };
  };
  const run = await smoke(path, { fake });
  expect(run).toMatchObject({
    error: null,
    attempts: 4,
    heldNanoUsd: 0,
    enabled: false,
  });
  expect(run.rows.map((r) => r.ok)).toEqual([true, true, true, true]);
}, 9000);

test('A13 fresh review and one thread from A1 through A4, no replay', async () => {
  const checkedAt = expires + 60_000;
  const review = { ...continuous, checkedAt };
  expect(approved(review, checkedAt, 'continuous')).toBe(true);
  expect(approved(review, checkedAt, 'full')).toBe(false);
  expect(approved({ ...conditions, checkedAt }, checkedAt, 'continuous')).toBe(false);
  expect(approved(review, continuous.expires, 'continuous')).toBe(false);
  expect(approved({ ...review, maxCalls: 5 }, checkedAt, 'continuous')).toBe(false);
  const fake = jest.fn(async (raw: string) => {
    const state = JSON.parse(JSON.parse(raw).messages[0].content[0].text);
    return {
      status: 200,
      body: state.evidence
        ? output([{ text: JSON.stringify(state.evidence) }], 'end_turn')
        : state.refs
          ? output([tool('clarify', { field: 'ml' })])
          : state.question === query
            ? output([tool('search_policy', { query })])
            : search(),
    };
  });
  const run = await smoke(path, { fake }, 'continuous');
  expect(run).toMatchObject({ attempts: 4, error: null, enabled: false });
  expect(run.rows.map((r) => [r.turnVersion, r.continuous, r.calls.length])).toEqual([
    [1, true, 1],
    [2, true, 1],
    [3, true, 0],
    [4, true, 2],
  ]);
  expect((await smoke(path, { fake }, 'continuous')).error).toBe('NO_FRESH_COUNTER');
  expect(fake).toHaveBeenCalledTimes(4);
  expect(readFileSync(path, 'utf8')).not.toMatch(/threadId|choiceId|staging-guest/);
});

test.each([1352, 2250])(
  'A14 A4 route 1508 ms shares the turn with explain %i ms',
  async (delay) => {
    let n = 0;
    const fake = async (raw: string, signal: AbortSignal) => {
      const state = JSON.parse(JSON.parse(raw).messages[0].content[0].text);
      const step = ++n;
      if (step >= 3)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, step === 3 ? 1508 : delay);
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(Error('timeout'));
            },
            { once: true },
          );
        });
      return {
        status: 200,
        body: [
          search(),
          output([tool('clarify', { field: 'ml' })]),
          output([tool('search_policy', { query })]),
          output([{ text: JSON.stringify(state.evidence) }], 'end_turn'),
        ][step - 1],
      };
    };
    const run = await smoke(path, { fake }, 'delivery');
    const late = delay === 2250;
    expect(run).toMatchObject({
      error: late ? 'TIMEOUT' : null,
      enabled: false,
      attempts: 4,
      heldNanoUsd: late ? 485760 : 0,
    });
    expect(run.rows[3]).toMatchObject({ abstain: late, quoteMatch: !late, ok: !late });
    expect(run.rows[3].elapsedMs).toBeLessThan(4000);
  },
  9000,
);

test('A14 the second run must deduct all four earlier sends, even the late one', async () => {
  const { verifiedRun } = await import('../scripts/bedrock-staging');
  const checkedAt = expires + 60_000;
  const review = { ...verifiedRun, checkedAt };
  expect(review.limit).toBe(2_000_000 - 139200 - 322 * 60 - 238 * 240);
  expect(approved(review, checkedAt, 'delivery')).toBe(true);
  expect(approved({ ...review, limit: 2_000_000 }, checkedAt, 'delivery')).toBe(false);
  expect(approved({ ...continuous, checkedAt }, checkedAt, 'delivery')).toBe(false);
});
