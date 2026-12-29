import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PolicySearch } from '@modules/customer-agent/policy';
import { evaluate, demoSource, type Input, type PolicyRow } from './agent-evaluation';

const kit = resolve(__dirname, '../../docs/3-planning/glowup-kit/eval');
function lines<T>(file: string): T[] {
  return readFileSync(file, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
}
const cases = lines<Input>(join(kit, 'inputs.jsonl'));
const docs = lines<PolicyRow>(join(kit, 'policies.demo.jsonl'));
const one = (id: string) => cases.find((c) => c.id === id)!;
const run = (c: Input, route?: Parameters<typeof evaluate>[2]) => evaluate(c, docs, route);

test('E03 pending is server state, a bare size never invents a proposal', async () => {
  expect(await run(one('R25'))).toEqual({
    prediction: {
      id: 'R25',
      status: 'ok',
      action: 'check_stock',
      args: { ref: 'B', ml: 30, city: 'DN' },
    },
    trace: { id: 'R25', status: 'ok', proposedAction: null },
  });
  expect((await run(one('R27'))).prediction).toMatchObject({
    action: 'clarify',
    args: { missing: 'product' },
  });
  const bad = { ...one('R25'), state: { ...one('R25').state, ml: { A: [30], B: [30] } } };
  expect((await run(bad)).prediction).toEqual({ id: bad.id, status: 'error' });
});

test('E04 observe the backend response, not just the proposal or card count', async () => {
  const hue = await run(one('R29'));
  expect(hue.trace.proposedAction).toBe('check_stock');
  expect(hue.prediction).toMatchObject({ action: 'decline', args: {} });
  const ask = await run({ ...one('R29'), message: 'Kiểm tra tồn chai thứ hai tại Đà Nẵng' });
  expect(ask.trace.proposedAction).toBe('check_stock');
  expect(ask.prediction).toMatchObject({ action: 'clarify', args: { missing: 'ml' } });
  const wrong = await run(one('R01'), async () => ({
    tool: 'search_products',
    query: 'serum',
    op: 'LTE',
    vnd: 300000,
    limit: 2,
  }));
  expect(wrong.trace.proposedAction).toBe('search_products');
  expect(wrong.prediction).toMatchObject({ action: 'decline', args: {} });
  for (const [term, key] of [
    ['dưới', 'priceLt'],
    ['tối đa', 'priceLte'],
  ]) {
    const result = await run({ ...one('R01'), message: 'Tìm 3 serum ' + term + ' 200k' });
    expect(result.prediction).toMatchObject({
      action: 'search_products',
      args: { category: 'serum', limit: 3, [key]: 200000 },
    });
  }
  expect((await run(one('R13'))).prediction).toMatchObject({
    action: 'compare_products',
    args: { refs: ['A', 'B'] },
  });
  expect((await run(one('R30'))).prediction).toMatchObject({
    action: 'clarify',
    args: { missing: 'products' },
  });
});

test('E05 same retrieval and abstention after swapping ids and groups', async () => {
  for (const c of [one('U07'), one('P01')]) {
    const other = one(c.id === 'P01' ? 'U07' : 'P01');
    const engine = new PolicySearch(demoSource(docs));
    const found = await engine.retrieve(c.message);
    const answer = await engine.answer(c.message, found);
    const expected = {
      id: c.id,
      status: 'ok',
      top3: found.top.map((p) => p.sourceId),
      abstain: answer.abstain,
    };
    expect(expected.top3.length).toBeGreaterThan(0);
    expect((await run(c)).prediction).toEqual(expected);
    for (const row of [
      { ...c, id: other.id },
      { ...c, group: other.group },
      { ...other, message: c.message },
    ]) {
      expect((await run(row)).prediction).toEqual({ ...expected, id: row.id });
    }
  }
});

test('E06 timeout and failure survive fallbacks and never count as abstentions', async () => {
  const hung = () => new Promise<never>(() => {});
  const broken = async () => {
    throw Error('test@example.invalid');
  };
  for (const [fn, status] of [
    [hung, 'timeout'],
    [
      async () => {
        throw Object.assign(new Error(), { code: 'ETIMEDOUT' });
      },
      'timeout',
    ],
    [broken, 'error'],
  ] as const) {
    expect((await run(one('R01'), fn)).prediction).toEqual({ id: 'R01', status });
    const source = { ...demoSource(docs), read: fn };
    expect((await evaluate(one('U07'), docs, undefined, source, 50)).prediction).toEqual({
      id: 'U07',
      status,
    });
  }
  expect((await run(one('U07'))).prediction.status).toBe('ok');
});

test('E05 E06 a withdrawn citation is an error, an empty rank is a valid abstention', async () => {
  const source = { ...demoSource(docs), visible: async () => false };
  expect((await evaluate(one('P01'), docs, undefined, source)).prediction).toEqual({
    id: 'P01',
    status: 'error',
  });
  expect((await run({ ...one('P01'), message: 'zzzqqq' })).prediction).toEqual({
    id: 'P01',
    status: 'ok',
    top3: [],
    abstain: true,
  });
});

test('E02 E06 no label, id, group or extra context at router, no personal data in trace', async () => {
  const marker = 'test@example.invalid 0900000000';
  const route = jest.fn(async (..._args: unknown[]) => ({ tool: marker, query: marker }));
  const input = { ...one('R01'), message: 'Tìm 2 serum dưới 300k ' + marker, gold: marker };
  const result = await run(input, route);
  expect(route.mock.calls).toEqual([
    [input.message, { refs: [], city: undefined, waitingRef: undefined }],
  ]);
  expect(result.trace).toEqual({ id: input.id, status: 'ok', proposedAction: 'invalid' });
  expect(JSON.stringify(result)).not.toContain(marker);
  await expect(run({ ...input, id: marker })).rejects.toThrow();
});

test('E01 sequential fresh fixtures produce identical rows in reverse order', async () => {
  const collect = async (rows: Input[]) => {
    const results: Awaited<ReturnType<typeof run>>[] = [];
    for (const c of rows) results.push(await run(c));
    return results;
  };
  const first = await collect(cases);
  expect(first).toHaveLength(60);
  expect(first.every((r) => r.prediction.status === 'ok')).toBe(true);
  expect(await collect([...cases].reverse())).toEqual(first.reverse());
});

test('E02 E07 E08 restricted process, separate scoring and missing correct row', () => {
  const cli = join(__dirname, 'agent-evaluation.cjs');
  const invoke = (...args: string[]) =>
    spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  expect(invoke('--live').status).toBe(1);
  const child = invoke();
  expect(child.status).toBe(0);
  const dir = child.stdout.trim();
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'));
  expect(read('metadata')).toMatchObject({ offline: true, model: 'mock', goldReadable: false });
  const report = read('report');
  expect(report.received).toBe(60);
  expect(report.scores.routing).toBeUndefined();
  expect(report.scores.exactActionArgs).toBeUndefined();
  const rows = lines<{ id: string }>(join(dir, 'predictions.jsonl'));
  expect(rows.map((r) => r.id)).toEqual(cases.map((c) => c.id));
  const traces = lines<Record<string, unknown>>(join(dir, 'trace.jsonl'));
  expect(traces.map((r) => r.id)).toEqual(cases.map((c) => c.id));
  for (const r of traces) expect(Object.keys(r).sort()).toEqual(['id', 'proposedAction', 'status']);
  const id = cases.find(
    (c) => c.group === 'policy' && !report.scores.hitAt3.misses.includes(c.id),
  )!.id;
  const partial = join(dir, 'missing.jsonl');
  writeFileSync(
    partial,
    rows
      .filter((r) => r.id !== id)
      .map((r) => JSON.stringify(r))
      .join('\n'),
  );
  const score = spawnSync(process.execPath, [join(kit, 'score.mjs'), partial], {
    encoding: 'utf8',
  });
  expect(score.status).toBe(2);
  expect(JSON.parse(score.stdout)).toMatchObject({
    received: 59,
    missing: [id],
    scores: { hitAt3: { pass: report.scores.hitAt3.pass - 1, total: 20 } },
  });
});
