'use strict';
// P15 has no web listener. Use the staging CLI only, never bootstrap Nest or load .env.
const { readFileSync, lstatSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { resolve } = require('node:path');
const backend = resolve(__dirname, '..');
async function main() {
  if (
    process.env.NODE_DEBUG ||
    process.env.NODE_OPTIONS ||
    process.env.NODE_EXTRA_CA_CERTS ||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0'
  )
    throw Error();
  process.chdir(backend);
  for (const k of Object.keys(process.env)) {
    if (!/^(systemroot|windir|path|temp|tmp|pathext|comspec)$/i.test(k)) delete process.env[k];
  }
  process.env.NODE_ENV = 'staging';
  const local = resolve(backend, '.env.groq.local');
  const stat = lstatSync(local);
  if (!stat.isFile() || stat.size > 4096) throw Error();
  const key = parseEnv(readFileSync(local, 'utf8')).GROQ_API_KEY;
  if (!/^gsk_[A-Za-z0-9_-]{28,200}$/.test(key ?? '')) throw Error();
  if (process.argv.length === 2) {
    console.log(
      JSON.stringify({ credentialLoaded: true, enabled: false, attempts: 0, mode: 'preflight' }),
    );
    return;
  }
  const flag = process.argv[2];
  if (
    process.argv.length !== 3 ||
    !['--live', '--g1-before', '--g1-after'].includes(flag) ||
    process.stdin.isTTY
  )
    throw Error();
  const review = JSON.parse(readFileSync(0, 'utf8'));
  require('ts-node/register/transpile-only');
  require('tsconfig-paths').register({
    baseUrl: backend,
    paths: require('../tsconfig.json').compilerOptions.paths,
    addMatchAll: false,
  });
  const { smoke } = require('./groq-staging.ts');
  const phase = flag === '--live' ? undefined : flag.slice(2);
  const journal = phase ? 'groq-p15-diagnostic' : 'groq-p15-once.jsonl';
  const report = await smoke(review, key, resolve(backend, '../.tmp', journal), phase);
  console.log(JSON.stringify(report));
  if (report.error) process.exitCode = 1;
}
main().catch(() => {
  console.error(
    JSON.stringify({ enabled: false, error: 'PREFLIGHT_OR_RUN_FAILED', checkJournal: true }),
  );
  process.exitCode = 1;
});
