// Run from the repository or backend. Only the scorer process gets label access.
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, join, resolve } = require('node:path');
const assert = require('node:assert/strict');

const backend = resolve(__dirname, '..');
const kit = resolve(backend, '../docs/3-planning/glowup-kit/eval');
const input = join(kit, 'inputs.jsonl');
const corpus = join(kit, 'policies.demo.jsonl');
const scorer = join(kit, 'score.mjs');
const digest = (data) => createHash('sha256').update(data).digest('hex');
function save(dir, name, data) {
  writeFileSync(join(dir, name), data, { encoding: 'utf8', flag: 'wx' });
}

async function predict(dir) {
  const goldReadable = process.permission.has('fs.read', join(kit, 'gold.jsonl'));
  assert(!goldReadable && !process.permission.has('child'));
  for (const file of [
    scorer,
    join(kit, 'baseline.demo.jsonl'),
    join(__dirname, 'agent-evaluation.e2e-spec.ts'),
  ]) {
    assert(!process.permission.has('fs.read', file));
  }
  require('node:net').Socket.prototype.connect = () => {
    throw Error('offline');
  };
  require('ts-node/register/transpile-only');
  require('tsconfig-paths').register({
    baseUrl: backend,
    paths: require('../tsconfig.json').compilerOptions.paths,
    addMatchAll: false,
  });
  const { evaluate, limits, demoSource } = require('./agent-evaluation.ts');
  const hashes = {};
  function read(file) {
    const bytes = readFileSync(file);
    hashes[basename(file)] = digest(bytes);
    return bytes
      .toString('utf8')
      .trim()
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((line) => JSON.parse(line));
  }
  const docs = read(corpus);
  demoSource(docs);
  const cases = read(input);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  const predictions = [],
    traces = [];
  for (const row of cases) {
    const { prediction, trace } = await evaluate(row, docs);
    predictions.push(JSON.stringify(prediction));
    traces.push(JSON.stringify(trace));
  }
  save(dir, 'predictions.jsonl', predictions.join('\n') + '\n');
  save(dir, 'trace.jsonl', traces.join('\n') + '\n');
  save(
    dir,
    'metadata.json',
    JSON.stringify(
      {
        version: 1,
        createdAt: new Date().toISOString(),
        node: process.version,
        backend: require('../package.json').version,
        offline: true,
        goldReadable,
        scope: 'SYNTHETIC_DEV_ONLY',
        model: 'mock',
        router: 'keyword-v1',
        nlpMeasured: false,
        bedrock: false,
        policy: 'PolicySearch.retrieve/answer/current',
        topK: 3,
        store: 'per-case memory',
        variantsMl: { A: [30], B: [15, 30] },
        limits,
        source: 'docs/3-planning/glowup-kit/eval',
        sha256: hashes,
        codeSha256: Object.fromEntries(
          [
            'test/agent-evaluation.cjs',
            'test/agent-evaluation.ts',
            ...[
              'conversations',
              'chat.controller',
              'shopping',
              'routing',
              'policy',
              'policy-source',
            ].map((name) => 'src/modules/customer-agent/' + name + '.ts'),
          ].map((file) => [file, digest(readFileSync(join(backend, file)))]),
        ),
      },
      null,
      2,
    ) + '\n',
  );
}

function main() {
  assert(process.argv.length === 2, 'offline only');
  const dir = mkdtempSync(join(tmpdir(), 'glowup-eval-'));
  const options = {
    cwd: backend,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 300000,
    env: { NODE_ENV: 'test', SystemRoot: process.env.SystemRoot ?? '' },
  };
  // ts-node probes for a package boundary beside the TS entry point.
  const allowed = [
    'node_modules',
    'src',
    'test/agent-evaluation.ts',
    'test/package.json',
    'package.json',
    'tsconfig.json',
  ].map((p) => join(backend, p));
  const worker = spawnSync(
    process.execPath,
    [
      '--permission',
      ...[__filename, ...allowed, input, corpus].map((p) => '--allow-fs-read=' + p),
      '--allow-fs-write=' + dir,
      __filename,
      '--predict',
      dir,
    ],
    options,
  );
  if (worker.status !== 0) throw Error('prediction');
  console.log(dir);
  const score = spawnSync(process.execPath, [scorer, join(dir, 'predictions.jsonl')], options);
  if (![0, 2].includes(score.status)) throw Error('scoring');
  const report = JSON.parse(score.stdout);
  // Retain diagnostic IDs, never publish a routing score for the mock.
  report.mockMisses = {};
  for (const metric of ['routing', 'exactActionArgs']) {
    if (report.scores[metric]) report.mockMisses[metric] = report.scores[metric].misses;
    delete report.scores[metric];
  }
  report.scorer = { name: 'score.mjs', sha256: digest(readFileSync(scorer)), exit: score.status };
  save(dir, 'report.json', JSON.stringify(report, null, 2) + '\n');
  process.exitCode = score.status;
}

function fail(stage) {
  console.error('Offline evaluation failed (' + stage + ').');
  process.exitCode = 1;
}
if (process.permission && process.argv[2] === '--predict' && process.argv.length === 4) {
  predict(process.argv[3]).catch(() => fail('predict'));
} else {
  try {
    main();
  } catch (e) {
    const stage = ['scoring', 'prediction'].includes(e.message) ? e.message : 'runner';
    fail(process.argv.length !== 2 ? 'offline only' : stage);
  }
}
