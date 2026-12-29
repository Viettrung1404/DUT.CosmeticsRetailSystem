import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { PolicySearch, unverified } from '../policy';
import { hash, type Passage } from '../policy-source';

const kit = resolve('../docs/3-planning/glowup-kit/eval');
const dir = mkdtempSync(join(tmpdir(), 'policy-'));
function rows<T>(name: string, sha: string, count: number) {
  const file = readFileSync(join(kit, name + '.jsonl'));
  expect(createHash('sha256').update(file).digest('hex').toUpperCase()).toBe(sha);
  const data: T[] = file
    .toString()
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  expect(data.length).toBe(count);
  return data;
}
type Prediction = {
  id: string;
  top: Passage[];
  answer?: ReturnType<typeof unverified> | Awaited<ReturnType<PolicySearch['answer']>>;
  error?: string;
  searchMs?: number;
  answerMs?: number;
};
const predictions: Prediction[] = [];
beforeAll(async () => {
  const docs = rows<{ id: string; title: string; text: string; synthetic: boolean }>(
    'policies.demo',
    '48ED94EEF9ADFDB2EDC7649ED866B05A6496856954EDCEC31C587EDB3E2A3B39',
    10,
  ).map((row) => {
    expect(row.synthetic).toBe(true);
    return {
      sourceId: row.id,
      title: row.title,
      html: row.text,
      version: hash(row),
      updatedAt: '2026-11-01T00:00:00.000Z',
      url: '/faq',
      synthetic: true,
    };
  });
  const input = rows<{ id: string; message: string; group: string }>(
    'inputs',
    '1AE170893F9D0B3E2D70B97B2A7B78AF0CCDC110ED86F203057AF0ABDF6C04DA',
    60,
  );
  for (const { id, message, group } of input) {
    if (!['policy', 'unanswerable'].includes(group)) continue;
    const engine = new PolicySearch({ read: async () => docs, visible: async () => true });
    const row: Prediction = { id, top: [] };
    predictions.push(row);
    const start = performance.now();
    try {
      const found = await engine.retrieve(message);
      const middle = performance.now();
      row.searchMs = middle - start;
      row.top = structuredClone(found.top);
      const answer = await engine.answer(message, found);
      if (!answer.abstain && !(await engine.current(found.mark, answer.citations)))
        throw Error('stale');
      row.answer = answer;
      row.answerMs = performance.now() - middle;
    } catch {
      row.error = row.searchMs === undefined ? 'retrieval' : 'answer';
    }
  }
  expect(new Set(predictions.map((p) => p.id)).size).toBe(30);
  writeFileSync(join(dir, 'predictions.json'), JSON.stringify(predictions), { flag: 'wx' });
});
function grade(data?: Prediction[]) {
  const file = join(dir, data ? 'mutations.json' : 'predictions.json');
  if (data) writeFileSync(file, JSON.stringify(data));
  return JSON.parse(
    execFileSync(process.execPath, ['test/policy-grade.cjs', file], { encoding: 'utf8' }),
  );
}
test('K14 K15 judge rejects false text despite identical flags, sources and rank', () => {
  const baseline = grade();
  const copy = structuredClone(predictions);
  const p = copy.find((x) => x.id === 'P15')!;
  const u = copy.find((x) => x.id === 'U07')!;
  expect(p.answer?.text).toContain('10.000');
  expect(u.answer?.abstain).toBe(true);
  p.answer!.text = 'Mỗi 100 đồng được một điểm';
  u.answer!.text += ' VIP chắc chắn được nhân đôi điểm.';
  const failed = grade(copy);
  expect(failed.hit).toBe(baseline.hit);
  expect(failed.correct).toBe(baseline.correct - 1);
  expect(failed.refused).toBe(baseline.refused - 1);
  expect(failed.unsupported).toBe(2);
});
test('K15 missing, timeout after search, wrong citation, false refusal and distinct after cutoff', () => {
  const baseline = grade();
  const copy = structuredClone(predictions);
  const p = copy.find((x) => x.id === 'P15')!;
  const u = copy.find((x) => x.id === 'U07')!;
  delete p.answer;
  p.error = 'timeout';
  expect(grade(copy.filter((x) => x !== u))).toMatchObject({
    hit: baseline.hit,
    total: 20,
    unknown: 10,
    refused: 9,
    errors: 2,
  });
  delete p.error;
  p.answer = unverified();
  expect(grade(copy).falseRefusals).toBe(baseline.falseRefusals + 1);
  p.answer = structuredClone(predictions.find((x) => x.id === p.id)!.answer!);
  p.answer.citations[0].sourceId = 'other';
  expect(grade(copy).correct).toBe(baseline.correct - 1);
  p.answer.citations = [];
  expect(grade(copy).correct).toBe(baseline.correct - 1);
  const other = copy.find((x) => x.id === 'P01')!.top.find((x) => x.sourceId !== 'F08')!;
  p.top = [other, { ...other, sectionId: 'second' }, { ...other, sectionId: 'third' }, ...p.top];
  expect(grade(copy).hit).toBe(baseline.hit - 1);
});
test('K05 K09 K10 K14 K15 offline policy subset', () => {
  const report = grade();
  if (process.env.P07_REPORT === '1')
    writeFileSync('../p07-report.json', JSON.stringify({ report, predictions }, null, 2));
  const { cases, ...summary } = report;
  console.log(
    summary,
    Object.values(cases).filter((c: any) => !c.pass),
  );
  expect(report.hit).toBeGreaterThanOrEqual(17);
  expect(report.refused).toBe(10);
  expect(report.unsupported).toBe(0);
  expect(report.errors).toBe(0);
});
