const { spawn, spawnSync } = require('node:child_process');
const { mkdirSync, readFileSync, writeFileSync, existsSync, openSync, closeSync, unlinkSync } = require('node:fs');
const { resolve } = require('node:path');
const { randomBytes } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { backend, output, workspace, schema, origin, compose, localRuntime,
  settings, withDatabase, serverEnv } = require('./environment.cjs');
const { passwordFor, requireSeed, seed, setDrift } = require('./seed.cjs');
const fixtures = require('./fixtures.cjs');

const instanceFile = resolve(output, 'instance');
const stopFile = resolve(output, 'stop-request');
const lockFile = resolve(output, 'command.lock');

async function probe(route = 'live') {
  return fetch(`${origin}/api/v1/health/${route}`, {
    redirect: 'error', signal: AbortSignal.timeout(1200),
  }).catch(() => null);
}

async function ownServer() {
  const response = await probe();
  if (!response) return false;
  if (!response.ok || !existsSync(instanceFile) ||
      response.headers.get('x-contract-instance') !== readFileSync(instanceFile, 'utf8')) {
    throw new Error('Port 3101 responded without this harness instance. It will not be used or stopped.');
  }
  return true;
}

async function ready() {
  if (!(await ownServer()) || !(await probe('ready'))?.ok) throw new Error('Contract API is not ready.');
}

function migrate(secrets) {
  const result = spawnSync(process.execPath, [resolve(backend, 'node_modules/prisma/build/index.js'),
    'migrate', 'deploy', '--schema', resolve(backend, 'prisma/schema.prisma')], {
    cwd: workspace, env: serverEnv(secrets), stdio: 'inherit', windowsHide: true, timeout: 120000,
  });
  if (result.error || result.status !== 0) throw new Error('Prisma migration failed.');
}

async function prepare(secrets, reset) {
  await withDatabase(async (db, isolation) => {
    if (reset) {
      if (await ownServer()) throw new Error('Stop the contract API before resetting its schema.');
      await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
    console.log(JSON.stringify(isolation));
    migrate(secrets);
    const [state] = await db.$queryRaw`SELECT current_schema()::text AS name`;
    if (state.name !== schema) throw new Error('Migrated schema differs from the contract schema.');
    console.log(`Fixture ${fixtures.version}: ${await seed(db, secrets.CONTRACT_PASSWORD)}`);
    const [migrations] = await db.$queryRaw`SELECT count(*)::int AS applied FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const [vector] = await db.$queryRaw`SELECT extversion AS version FROM pg_extension WHERE extname='vector'`;
    writeFileSync(resolve(output, 'database-isolation.json'), JSON.stringify({
      ...isolation, migrations: migrations.applied, vector: vector.version, fixture: fixtures.version,
    }, null, 2) + '\n');
  });
}

async function start(secrets) {
  if (await ownServer()) return ready();
  await withDatabase(requireSeed);
  const instance = randomBytes(16).toString('hex');
  writeFileSync(instanceFile, instance);
  const logfile = resolve(output, 'server.log');
  const log = openSync(logfile, 'w');
  let child;
  try {
    child = spawn(process.execPath, [
      '-r', resolve(__dirname, 'deny-egress.cjs'),
      '-r', resolve(backend, 'node_modules/ts-node/register/transpile-only'),
      '-r', resolve(backend, 'node_modules/tsconfig-paths/register'),
      resolve(__dirname, 'server.ts'),
    ], { cwd: workspace, env: serverEnv(secrets, instance), detached: true, windowsHide: true,
      stdio: ['ignore', log, log] });
  } finally {
    closeSync(log);
  }
  try {
    let spawnError;
    child.once('error', (error) => { spawnError = error; });
    for (let attempt = 0; attempt < 90; attempt += 1) {
      if (spawnError || child.exitCode !== null) break;
      if (await ownServer()) {
        await ready();
        child.unref();
        console.log(`Contract API ready at ${origin}/api/v1`);
        return;
      }
      await wait(500);
    }
    throw new Error(`Contract API failed to become ready. Inspect ${logfile}.`);
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function stopServer() {
  if (!(await ownServer())) return;
  writeFileSync(stopFile, readFileSync(instanceFile, 'utf8'));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await wait(250);
    if (!(await ownServer())) return;
  }
  throw new Error('Contract API did not shut down.');
}

async function command(operation) {
  if (operation === 'stop') {
    await stopServer();
    compose(['stop'], { stdio: 'inherit' });
    return;
  }
  const secrets = settings(operation === 'setup');
  switch (operation) {
    case 'setup':
      await ownServer();
      compose(['up', '-d', '--wait', '--wait-timeout', '90'], { stdio: 'inherit' });
      await prepare(secrets, false);
      await start(secrets);
      break;
    case 'start':
      compose(['up', '-d', '--wait', '--wait-timeout', '90'], { stdio: 'inherit' });
      await start(secrets);
      break;
    case 'seed':
      await prepare(secrets, false);
      break;
    case 'reset':
      await stopServer();
      compose(['up', '-d', '--wait', '--wait-timeout', '90'], { stdio: 'inherit' });
      await prepare(secrets, true);
      await start(secrets);
      break;
    case 'health':
      await ready();
      await withDatabase((_db, identity) => console.log(JSON.stringify(identity)));
      console.log(`${origin}/api/v1/health/ready → 200`);
      break;
    case 't0':
    case 't1':
      await withDatabase((db) => setDrift(db, operation));
      console.log(`Fixture set to ${operation.toUpperCase()}`);
      break;
    case 'test':
      await ready();
      await withDatabase(requireSeed);
      await require('./validate.cjs').validate(secrets, (stage) => withDatabase((db) => setDrift(db, stage)));
      break;
    case 'auth-test':
      await require('./auth-revocation.cjs').verifyRevocation(secrets,
        (options) => require('./validate.cjs').validate(secrets, (stage) => withDatabase((db) => setDrift(db, stage)), options));
      break;
    case 'token': {
      const persona = process.argv[3];
      if (!Object.hasOwn(fixtures.people, persona)) throw new Error('Use token a or token b.');
      const person = fixtures.people[persona];
      await ready();
      await withDatabase(requireSeed);
      const response = await fetch(`${origin}/api/v1/auth/login`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: person.email, password: passwordFor(secrets.CONTRACT_PASSWORD, persona) }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.data?.accessToken !== 'string') throw new Error('Test login failed.');
      console.log(result.data.accessToken);
      break;
    }
    default:
      throw new Error('Usage: node backend/test/live-contract/run.cjs setup|start|stop|seed|reset|health|test|auth-test|t0|t1|token a|token b');
  }
}

async function main() {
  localRuntime();
  const fd = openSync(lockFile, 'wx');
  try {
    writeFileSync(fd, String(process.pid));
    await command(process.argv[2]);
  } finally {
    closeSync(fd);
    unlinkSync(lockFile);
  }
}

main().catch((error) => {
  console.error(error.code === 'EEXIST' && error.path === lockFile ?
    `Contract command in progress. Check the PID in ${lockFile} if the previous command ended abruptly.` : error.message);
  process.exitCode = 1;
});
