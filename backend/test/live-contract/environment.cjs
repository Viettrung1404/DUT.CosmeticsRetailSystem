const { resolve } = require('node:path');
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { randomBytes, createHash } = require('node:crypto');
const { parseEnv } = require('node:util');
const { PrismaClient } = require('@prisma/client');
const { isolatedEnv, testDatabaseUrl } = require('../readiness-env.cjs');

const backend = resolve(__dirname, '../..');
const output = resolve(backend, '../.tmp/backend-live-contract');
const workspace = resolve(output, 'runtime');
const schema = 'readiness_ai_contract_v1';
const origin = 'http://127.0.0.1:3101';
const project = 'glowup-live-contract';
const databaseName = 'glowup_readiness_test';
const role = 'glowup_test';
const databaseUrl = testDatabaseUrl(
  `postgresql://${role}:local_readiness_only@127.0.0.1:55434/${databaseName}?schema=${schema}&connection_limit=5`,
);
const secretFile = resolve(backend, '.env.test');

function settings(create = false) {
  if (!existsSync(secretFile) && create) {
    const keys = ['CONTRACT_PASSWORD', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];
    const keyValues = keys.map((key) => `${key}=${randomBytes(32).toString('hex')}`);
    writeFileSync(secretFile, keyValues.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  }
  const values = parseEnv(readFileSync(secretFile, 'utf8'));
  const required = ['CONTRACT_PASSWORD', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];
  if (Object.keys(values).length !== required.length ||
      required.some((key) => !/^[a-f0-9]{64}$/.test(values[key] ?? '')) ||
      new Set(required.map((key) => values[key])).size !== required.length) {
    throw new Error('Expected three distinct generated local values in backend/.env.test.');
  }
  return values;
}

function docker(args, options = {}) {
  const env = isolatedEnv(process.env, []);
  const context = process.platform === 'win32' ? 'desktop-linux' : 'default';
  const endpoint = spawnSync('docker', ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'], {
    cwd: workspace, env, encoding: 'utf8', windowsHide: true, timeout: 10000,
  });
  if (endpoint.status !== 0 || !['npipe:////./pipe/dockerDesktopLinuxEngine', 'unix:///var/run/docker.sock']
    .includes(endpoint.stdout.trim())) {
    throw new Error('Start the local Linux Docker engine. The contract harness requires a local Docker socket.');
  }
  const result = spawnSync('docker', ['--context', context, ...args], {
    cwd: workspace, env, encoding: 'utf8', windowsHide: true, timeout: 180000, ...options,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Docker ${args[0]} failed${result.stderr?.trim() ? `: ${result.stderr.trim()}` : ''}`);
  }
  return result.stdout?.trim();
}

function compose(args, options) {
  return docker(['compose', '-p', project, '-f', resolve(backend, 'test/compose.readiness.yml'),
    '-f', resolve(backend, 'test/compose.contract.yml'), ...args], options);
}

function localRuntime() {
  mkdirSync(workspace, { recursive: true });
  if (existsSync(resolve(workspace, '.env')) || existsSync(resolve(backend, 'prisma/.env'))) {
    throw new Error('Unexpected .env in contract runtime or Prisma schema directory.');
  }
}

async function withDatabase(action) {
  localRuntime();
  const container = compose(['ps', '-q', 'postgres']);
  if (!/^[a-f0-9]{12,64}$/.test(container)) {
    throw new Error('Expected one running PostgreSQL container in the contract Compose project.');
  }
  const [state] = JSON.parse(docker(['inspect', container]));
  const ports = state.NetworkSettings.Ports?.['5432/tcp'];
  if (state.Config.Labels['com.docker.compose.project'] !== project ||
      state.Config.Labels['com.docker.compose.service'] !== 'postgres' ||
      state.State.Health?.Status !== 'healthy' ||
      ports?.length !== 1 || ports[0].HostIp !== '127.0.0.1' || ports[0].HostPort !== '55434' ||
      !state.Mounts.some((mount) => mount.Name === `${project}_contract_postgres` &&
        mount.Destination === '/var/lib/postgresql/data')) {
    throw new Error('PostgreSQL container, volume or loopback port differs from the contract configuration.');
  }
  const serverId = docker(['exec', container, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1',
    '-U', role, '-d', databaseName, '-c', 'SELECT system_identifier::text FROM pg_control_system()']);
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    const [actual] = await db.$queryRaw`SELECT current_database() AS db, current_user AS role,
      current_schema()::text AS schema,
      (SELECT system_identifier::text FROM pg_control_system()) AS "serverId"`;
    if (!/^\d+$/.test(serverId) || actual.serverId !== serverId ||
        actual.db !== databaseName || actual.role !== role ||
        (actual.schema !== null && actual.schema !== schema)) {
      throw new Error('TCP database identity does not match the isolated PostgreSQL container and schema.');
    }
    const fingerprint = createHash('sha256').update(serverId).digest('hex').slice(0, 16);
    return await action(db, { project, db: actual.db, role: actual.role, schema,
      endpoint: '127.0.0.1:55434', clusterFingerprint: fingerprint,
      dockerAndTcpIdentityMatch: true, volume: `${project}_contract_postgres` });
  } finally {
    await db.$disconnect();
  }
}

function serverEnv(secrets, instance) {
  return {
    ...isolatedEnv(process.env, []),
    PORT: '3101',
    DATABASE_URL: databaseUrl,
    JWT_SECRET: secrets.JWT_SECRET,
    JWT_REFRESH_SECRET: secrets.JWT_REFRESH_SECRET,
    PUBLIC_WEB_URL: origin,
    CORS_ALLOWED_ORIGINS: origin,
    PUBLIC_STORE_DIRECTORY_ENABLED: 'true',
    SHIPPING_MOCK_ENABLED: 'false',
    OUTBOX_RELAY_ENABLED: 'false',
    CHECKPOINT_DISABLE: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
    TS_NODE_PROJECT: resolve(backend, 'tsconfig.json'),
    CONTRACT_INSTANCE: instance,
  };
}

module.exports = { backend, output, workspace, schema, origin, databaseUrl,
  compose, localRuntime, settings, withDatabase, serverEnv };
