import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, unlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import timers = require('node:timers/promises');
import { smoke } from '../scripts/groq-staging';
import { decide } from '@modules/customer-agent/routing';
import { groqModel, groqUrl } from '@modules/customer-agent/groq-transport';

const key = 'gsk_' + 'x'.repeat(32);
const salt = '1'.repeat(32);
const review = {
  model: groqModel,
  endpoint: groqUrl,
  region: 'global',
  plan: 'Free',
  extraUsd: 0,
  maxCalls: 3,
  checkedAt: Date.parse('2026-12-28T15:00:00+07:00'),
  expires: Date.parse('2026-12-28T15:30:00+07:00'),
  remainingDay: 100,
  requestsMinute: 10,
  tokensMinute: 8000,
  tokensDay: 200000,
  salt,
  maskedDigest: createHash('sha256')
    .update(salt + 'gsk_...xxxx')
    .digest('hex'),
};
let dir: string, path: string, now: number;
let post: jest.SpyInstance;
const execute = (r = review) => smoke(r, key, path);
const call = (name: string, args: object) => ({
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
});
const tool = call('search_products', { query: 'serum', op: 'LT', vnd: 300000, limit: 2 });
const message = (calls: unknown[]) => ({
  role: 'assistant',
  content: null,
  reasoning: 'PRIVATE_SENTINEL',
  tool_calls: calls,
});
const result = (calls: unknown[] = [tool]) => ({
  model: groqModel,
  choices: [{ finish_reason: 'tool_calls', message: message(calls) }],
  usage: { prompt_tokens: 310, completion_tokens: 48, total_tokens: 358 },
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'groq-fixture-'));
  path = join(dir, 'counter');
  now = review.checkedAt;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(timers, 'setTimeout').mockImplementation(async (ms) => {
    now += ms ?? 0;
  });
  post = jest.spyOn(globalThis, 'fetch').mockRejectedValue(Error('PRIVATE_SENTINEL'));
});
afterEach(() => {
  jest.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

test('G01 G05 real Shopping decisions, public wire only, button bypass and no replay', async () => {
  post
    .mockResolvedValueOnce(Response.json(result()))
    .mockResolvedValueOnce(Response.json(result([call('clarify', { field: 'ml' })])))
    .mockResolvedValueOnce(
      Response.json(result([call('search_policy', { query: 'Chính sách đổi trả thế nào?' })])),
    );
  const report = await execute();
  expect(report).toMatchObject({ error: null, enabled: false, attempts: 3, extraUsd: 0 });
  expect(report.rows.map((r) => [r.calls, r.decision])).toEqual([
    [1, 'results'],
    [1, 'clarify'],
    [0, 'stock'],
    [1, 'policy'],
  ]);
  expect(report.rows[3].source).toMatch(/^page-[a-f0-9]{64}$/);
  expect(report.rows[0]).toMatchObject({ input: 310, output: 48, listUsd: 0.00006998 });
  expect(report.rows[0]).toMatchObject({ search: { reason: 'MATCH', extra: 0 }, catalogReads: 1 });
  expect(report.rows.slice(1).every((r) => !('search' in r))).toBe(true);
  expect(report.rows[2].listUsd).toBe(0);
  for (const [url, opts] of post.mock.calls) {
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(opts.redirect).toBe('error');
    expect(opts.method).toBe('POST');
    expect(opts.headers.Authorization === 'Bearer ' + key).toBe(true);
    expect(opts.body).not.toMatch(/PRIVATE_SENTINEL|staging-guest|gsk_|hóa đơn|threadId|B30/);
    expect(JSON.parse(opts.body)).toMatchObject({
      model: groqModel,
      tool_choice: 'required',
      parallel_tool_calls: false,
      max_completion_tokens: 256,
    });
  }
  expect(JSON.stringify(report) + readFileSync(path, 'utf8')).not.toMatch(
    /PRIVATE_SENTINEL|gsk_|threadId|Authorization/,
  );
  expect((await execute()).error).toBe('NO_FRESH_COUNTER');
  expect(post).toHaveBeenCalledTimes(3);
});
test.each([
  { region: 'us' },
  { plan: 'Developer' },
  { extraUsd: 1 },
  { maxCalls: 4 },
  { remainingDay: 2 },
  { tokensMinute: 4000 },
  { tokensDay: 0 },
  { checkedAt: 0 },
  { expires: 0 },
  { maskedDigest: 'wrong' },
  { endpoint: 'https://example.invalid' },
])('G03 preflight denies %j', async (bad) => {
  expect(await execute({ ...review, ...bad })).toMatchObject({
    attempts: 0,
    error: 'NOT_APPROVED',
    enabled: false,
  });
  expect(post).not.toHaveBeenCalled();
});
test.each([
  ['WRONG_MODEL', { ...result(), model: 'wrong' }],
  ['BAD_USAGE', { ...result(), usage: {} }],
  [
    'TOKEN_LIMIT',
    { ...result(), usage: { prompt_tokens: 4200, completion_tokens: 5, total_tokens: 4205 } },
  ],
  ['INVALID_RESPONSE', result([tool, tool])],
  ['INVALID_RESPONSE', result([call('write', {})])],
  [
    'UNEXPECTED_RESULT',
    result([call('search_products', { query: 'serum', op: 'LTE', vnd: 300000, limit: 2 })]),
  ],
] as const)('G02/G04 stops after %s', async (error, body) => {
  post.mockResolvedValue(Response.json(body));
  const r = await execute();
  expect(r).toMatchObject({ enabled: false, error, attempts: 1 });
  expect(post).toHaveBeenCalledTimes(1);
});
test.each([403, 429, 503])('G02 HTTP %i no retry, unknown usage', async (status) => {
  post.mockResolvedValue(new Response('PRIVATE_SENTINEL', { status }));
  const r = await execute();
  expect(r.rows[0]).toMatchObject({ status, error: 'HTTP_' + status, listUsd: null });
  expect(post).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(r)).not.toContain('PRIVATE_SENTINEL');
});
test('G04 lost counter stops the run', async () => {
  post.mockImplementation(async () => {
    unlinkSync(path);
    return Response.json(result());
  });
  expect(await execute()).toMatchObject({ enabled: false, error: 'COUNTER_LOST', attempts: 1 });
  expect(post).toHaveBeenCalledTimes(1);
});
test('G02 timeout after dispatch consumes one attempt', async () => {
  post.mockImplementation(async () => {
    now += 900;
    throw Error('PRIVATE_SENTINEL');
  });
  expect(await execute()).toMatchObject({ enabled: false, error: 'TIMEOUT', attempts: 1 });
  expect(post).toHaveBeenCalledTimes(1);
});
test('G04 simultaneous session expiry preserves the transport timeout', async () => {
  post.mockImplementation(async () => {
    now = review.expires;
    return Response.json(result());
  });
  expect(await execute()).toMatchObject({ enabled: false, error: 'TIMEOUT', attempts: 1 });
  expect(post).toHaveBeenCalledTimes(1);
});
test('G04 expiry during cooldown blocks another attempt', async () => {
  jest.mocked(timers.setTimeout).mockImplementationOnce(async () => {
    now = review.expires;
  });
  post.mockResolvedValueOnce(Response.json(result()));
  expect(await execute()).toMatchObject({ enabled: false, error: 'STOPPED', attempts: 1 });
  expect(post).toHaveBeenCalledTimes(1);
});
test('G02 transport failure never returns raw diagnostics or invents a token count', async () => {
  const r = await execute();
  expect(r).toMatchObject({ enabled: false, error: 'NETWORK', attempts: 1 });
  expect(r.rows[0].input).toBeUndefined();
  expect(r.rows[0].listUsd).toBeNull();
  expect(r.rows[0]).toMatchObject({ search: { reason: 'NO_PROPOSAL' }, catalogReads: 0 });
  expect(JSON.stringify(r)).not.toContain('PRIVATE_SENTINEL');
});

test('H01 G1 rejects a different price boundary and explains only op', async () => {
  const args = { query: 'serum', op: 'LTE', vnd: 300000, limit: 2 };
  post.mockResolvedValue(Response.json(result([call('search_products', args)])));
  const r = await execute();
  expect(r.rows[0]).toMatchObject({
    proposed: 'search_products',
    decision: 'decline',
    error: 'UNEXPECTED_RESULT',
  });
  const trace = {
    reason: 'ARGUMENT_MISMATCH',
    query: 'match',
    op: 'expected_LT_received_LTE',
    limit: 'match',
    vnd: 'match',
    extra: 0,
  };
  expect(r.rows[0]).toMatchObject({ search: trace, catalogReads: 0 });
  expect(readFileSync(path, 'utf8')).toContain('expected_LT_received_LTE');
  expect(post).toHaveBeenCalledTimes(1);
});

test('H01 G1 redacts arbitrary values and extra field names', async () => {
  const args = { query: 'private@example.invalid', limit: '2', vnd: 300, PRIVATE_SENTINEL: 'x' };
  post.mockResolvedValue(Response.json(result([call('search_products', args)])));
  const r = await execute();
  expect(r.rows[0]).toMatchObject({
    decision: 'decline',
    search: {
      reason: 'ARGUMENT_MISMATCH',
      query: 'different',
      limit: 'wrong_type',
      vnd: 'unscaled_thousands',
      op: 'missing',
      extra: 1,
    },
  });
  expect(JSON.stringify(r) + readFileSync(path, 'utf8')).not.toMatch(
    /PRIVATE_SENTINEL|private@example|gsk_/,
  );
});

test('H02 wrong tool is distinct, and a broken observer cannot override a valid decision', async () => {
  post.mockResolvedValueOnce(Response.json(result([call('decline', {})])));
  const r = await execute();
  expect(r.rows[0]).toMatchObject({ search: { reason: 'TOOL_MISMATCH' }, catalogReads: 0 });
  const expected = { tool: 'search_products', query: 'serum', limit: 1, op: 'LTE', vnd: 150000 };
  const actual = await decide(
    { route: async () => expected },
    'Tìm một serum tối đa 150k',
    { refs: [] },
    undefined,
    () => {
      throw Error();
    },
  );
  expect(actual).toEqual(expected);
});

function diagnostic(phase: 'g1-before' | 'g1-after') {
  return smoke({ ...review, phase, maxCalls: 2, checkedAt: now }, key, path, phase);
}
test('H05 one isolated G1 at each checkpoint with a confirmed argument mismatch and cooldown', async () => {
  post
    .mockResolvedValueOnce(
      Response.json(
        result([call('search_products', { query: 'serum', op: 'LTE', vnd: 300000, limit: 2 })]),
      ),
    )
    .mockResolvedValueOnce(Response.json(result()));
  expect(await diagnostic('g1-after')).toMatchObject({ attempts: 0 });
  expect(await diagnostic('g1-before')).toMatchObject({
    enabled: false,
    attempts: 1,
    error: 'UNEXPECTED_RESULT',
  });
  expect(await diagnostic('g1-before')).toMatchObject({ attempts: 0 });
  expect(await diagnostic('g1-after')).toMatchObject({ attempts: 0 });
  now += 61000;
  expect(await diagnostic('g1-after')).toMatchObject({ enabled: false, attempts: 1, error: null });
  expect(await diagnostic('g1-after')).toMatchObject({ attempts: 0 });
  expect(post).toHaveBeenCalledTimes(2);
});
test.each(['success', 'http', 'wrongTool', 'overrun', 'timeout'])(
  'H05 block follow-up after %s',
  async (kind) => {
    const reply = kind === 'wrongTool' ? result([call('decline', {})]) : result();
    if (kind === 'overrun')
      reply.usage = { prompt_tokens: 2000, completion_tokens: 5, total_tokens: 2005 };
    if (kind === 'timeout')
      post.mockImplementationOnce(async () => {
        now += 814;
        throw Error('PRIVATE_SENTINEL');
      });
    else
      post.mockResolvedValueOnce(
        kind === 'http' ? new Response('', { status: 429 }) : Response.json(reply),
      );
    expect((await diagnostic('g1-before')).attempts).toBe(1);
    now += 61000;
    expect((await diagnostic('g1-after')).attempts).toBe(0);
    expect(post).toHaveBeenCalledTimes(1);
  },
);

test('H03 Groq explains the price boundary and units without embedding the answer', async () => {
  post.mockResolvedValueOnce(Response.json(result()));
  const r = await diagnostic('g1-before');
  expect(r.rows[0]).toMatchObject({
    search: { reason: 'MATCH' },
    decision: 'results',
    catalogReads: 1,
  });
  const body = JSON.parse(post.mock.calls[0][1].body);
  const search = body.tools.find(
    (t: { function: { name: string } }) => t.function.name === 'search_products',
  ).function;
  expect(search.description).toEqual(expect.stringMatching(/dưới.*LT\b.*tối đa.*LTE/));
  expect(search.description).toMatch(/vnd.*1000/);
  expect(search.description).toMatch(/limit/);
  expect(JSON.stringify(search)).not.toMatch(/300000|300k|hai serum/);
  expect(Buffer.byteLength(post.mock.calls[0][1].body)).toBeLessThanOrEqual(1500);
});
