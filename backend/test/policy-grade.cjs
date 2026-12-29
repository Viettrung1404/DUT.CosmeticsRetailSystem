// Test-only process. Open the sealed predictions before reading any labels.
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const predictions = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const digest = (s) => createHash('sha256').update(s).digest('hex');
const kit = '../docs/3-planning/glowup-kit/eval/';
const lines = (s) =>
  s
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
const raw = readFileSync(kit + 'gold.jsonl', 'utf8');
assert.equal(digest(raw), '82714e4b0814c0c9f6ee901d56b5ae553907f6779e1b9224d0f1d6c110599124');
const labels = lines(raw);
assert.equal(labels.length, 60);
const docs = lines(readFileSync(kit + 'policies.demo.jsonl', 'utf8'));
const keys = (prefix, n) =>
  Array.from({ length: n }, (_, i) => prefix + String(i + 1).padStart(2, '0'));
assert.deepEqual(
  docs.map((d) => d.id),
  keys('F', 10),
);
const ids = [...keys('P', 20), ...keys('U', 10)];
const byId = new Map(predictions.map((r) => [r.id, r]));
assert.equal(byId.size, predictions.length);
for (const id of byId.keys()) assert(ids.includes(id));
const expected = new Map(
  docs.map((d) => [
    d.id,
    {
      sourceId: d.id,
      sectionId: digest(JSON.stringify([d.id, []])),
      version: digest(JSON.stringify(d)),
      text: d.text,
      headingPath: [d.title],
      title: d.title,
      url: '/faq',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
  ]),
);
// Each synthetic document is a single indivisible provision. Require the full
// original passage (including conditions), its exact claim and the requested fact.
const facts = [
  '7 ngày kể từ khi nhận',
  'kèm hóa đơn',
  '500.000 đồng sau giảm giá',
  '25.000 đồng',
  '24 giờ kể từ thông báo',
  'trình mã nhận hàng',
  'tối đa một mã',
  'hết hạn không thể dùng lại',
  'Chờ xác nhận',
  'trên trang đơn hàng',
  'dưới 2.000.000 đồng',
  'tiền mặt',
  '3 đến 5 ngày làm việc từ lúc duyệt',
  'tài khoản đã thanh toán',
  '10.000 đồng mua hàng hợp lệ',
  '12 tháng từ ngày tích',
  'ảnh kiện hàng và ảnh sản phẩm',
  '48 giờ sau nhận hàng',
  'Chờ xác nhận',
  'trên trang chi tiết',
];
const result = {
  total: 20,
  unknown: 10,
  hit: 0,
  correct: 0,
  refused: 0,
  falseRefusals: 0,
  unsupported: 0,
  errors: 0,
  cited: 0,
  valid: 0,
  cases: {},
};
for (const [index, id] of ids.entries()) {
  const matches = labels.filter((l) => l.id === id);
  assert.equal(matches.length, 1);
  const { source, abstain } = matches[0];
  const doc = expected.get(source);
  if (index < 20) assert(doc.text.includes(facts[index]));
  else assert.equal(abstain, true);
  const row = byId.get(id);
  const top = row?.top.slice(0, 3) ?? [];
  const rank = [...new Set(top.map((p) => p.sourceId))];
  const hit = index < 20 && rank.includes(source);
  const section = hit && top.some((p) => isDeepStrictEqual(p, doc));
  const a = row?.answer;
  const error = row?.error || (!a ? 'missing' : null);
  const refusal =
    !error &&
    a.abstain === true &&
    a.kind === 'policy' &&
    a.action === 'open_help' &&
    a.text === 'Mình chưa xác minh được thông tin này. Bạn có thể mở Trợ giúp.' &&
    isDeepStrictEqual(a.claims, []) &&
    isDeepStrictEqual(a.citations, []);
  const cited = a?.citations?.length ?? 0;
  const citation = section && cited === 1 && isDeepStrictEqual(a.citations[0], doc);
  const supported =
    !error &&
    citation &&
    a.kind === 'policy' &&
    a.abstain === false &&
    a.text === doc.text &&
    isDeepStrictEqual(a.claims, [{ text: doc.text, citationIndexes: [0] }]);
  const pass = index < 20 ? supported : refusal;
  result.cases[id] = {
    rank,
    hit,
    section,
    citation,
    pass,
    error,
    required: facts[index] ?? 'abstain',
  };
  if (hit) result.hit++;
  if (error) result.errors++;
  if (supported) {
    result.correct++;
    result.valid++;
  }
  if (refusal) index < 20 ? result.falseRefusals++ : result.refused++;
  if (a && !supported && !refusal) result.unsupported++;
  result.cited += cited;
}
process.stdout.write(JSON.stringify(result));
