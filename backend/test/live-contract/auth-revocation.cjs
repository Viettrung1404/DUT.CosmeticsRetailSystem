const assert = require('node:assert/strict');
const { execFileSync, fork } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { mkdirSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { decode } = require('jsonwebtoken');
const { backend, output, workspace, schema, serverEnv, withDatabase } = require('./environment.cjs');
const { passwordFor, requireSeed } = require('./seed.cjs');
const { people } = require('./fixtures.cjs');

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  if (child.connected) child.disconnect();
  const timeout = setTimeout(() => child.kill(), 5000);
  try {
    await exited;
  } finally {
    clearTimeout(timeout);
  }
}

async function start(name, secrets, children, topology) {
  const instance = randomBytes(16).toString('hex');
  const child = fork(resolve(__dirname, 'server.ts'), {
    execArgv: [
      '-r', resolve(__dirname, 'deny-egress.cjs'),
      '-r', resolve(backend, 'node_modules/ts-node/register/transpile-only'),
      '-r', resolve(backend, 'node_modules/tsconfig-paths/register'),
    ],
    cwd: workspace, env: serverEnv(secrets, instance), windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  children.push(child);
  const signal = AbortSignal.timeout(45000);
  const [ready] = await Promise.race([
    once(child, 'message', { signal }),
    once(child, 'exit', { signal }).then(() => { throw new Error(`Instance ${name} exited during startup`); }),
  ]);
  assert.ok(ready.instance === instance && Number.isInteger(ready.port) && ready.port > 0, 'Child readiness identity');
  const origin = `http://127.0.0.1:${ready.port}`;
  const health = (route) => fetch(`${origin}/api/v1/health/${route}`, { signal: AbortSignal.timeout(5000) });
  const live = await health('live');
  assert.ok(live.ok && live.headers.get('x-contract-instance') === instance, 'HTTP instance identity');
  const readiness = await health('ready');
  assert.equal(readiness.status, 200, 'Instance readiness');
  topology.push({ name, pid: child.pid, origin, readiness: readiness.status, scheduledJobs: ready.schedules });
  return { name, origin, child };
}

async function verifyRevocation(secrets, validate) {
  const children = [];
  const evidenceDir = resolve(output, 'auth-revocation');
  mkdirSync(evidenceDir, { recursive: true });
  const trace = [];
  const topology = [];
  const started = performance.now();
  const elapsed = () => Math.round((performance.now() - started) * 1000) / 1000;
  const mark = (event, facts = {}) => trace.push({ event, elapsedMs: elapsed(), ...facts });
  const artifact = {
    command: 'node backend/test/live-contract/run.cjs auth-test',
    baseRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: backend, encoding: 'utf8' }).trim(),
    capturedAt: new Date().toISOString(),
    topology,
    trace,
    passed: false,
  };

  async function request(api, label, path, { access, payload, statuses = [200] } = {}) {
    const method = payload ? 'POST' : 'GET';
    const headers = {};
    if (payload) headers['content-type'] = 'application/json';
    if (access) headers.authorization = `Bearer ${access}`;
    const dispatchedMs = elapsed();
    const response = await fetch(api.origin + '/api/v1' + path, {
      method, headers, body: payload && JSON.stringify(payload),
      redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    const body = await response.json();
    mark(label, { instance: api.name, method, path, dispatchedMs, status: response.status });
    assert.ok(statuses.includes(response.status), `${label} returned HTTP ${response.status}`);
    assert.equal(body.statusCode, response.status, 'HTTP envelope status');
    assert.equal(body.success, response.ok, 'HTTP envelope success');
    if (!response.ok) assert.ok(body.data === undefined, 'Denials omit user data');
    return { status: response.status, data: body.data };
  }
  async function login(api, label, persona) {
    const { data } = await request(api, label, '/auth/login', {
      payload: { email: people[persona].email, password: passwordFor(secrets.CONTRACT_PASSWORD, persona) },
    });
    assert.ok(typeof data?.accessToken === 'string' && typeof data.refreshToken === 'string', 'Login issued a token pair');
    return data;
  }
  async function me(api, label, pair, status, persona = 'a') {
    const result = await request(api, label, '/auth/me', { access: pair.accessToken, statuses: [status] });
    if (status === 200) assert.ok(result.data.id === people[persona].userId, 'Authenticated the expected principal');
  }
  const logout = (api, label, pair) => request(api, label, '/auth/logout', { payload: { refreshToken: pair.refreshToken } });
  const refresh = (api, label, pair, statuses) => request(api, label, '/auth/refresh-token', {
    payload: { refreshToken: pair.refreshToken }, statuses,
  });
  function sid(pair) {
    const id = decode(pair.accessToken)?.sid;
    assert.ok(typeof id === 'string', 'Expected a session-bound access JWT');
    return id;
  }
  async function assertStored(db, pair, isRevoked) {
    const row = await db.userSession.findUnique({ where: { id: sid(pair) }, select: { isRevoked: true } });
    assert.equal(row?.isRevoked, isRevoked, 'Persisted session revocation');
  }

  try {
    await withDatabase(async (db, identity) => {
      await requireSeed(db);
      const [state] = await db.$queryRaw`SELECT current_schema()::text AS schema, pg_is_in_recovery() AS replica`;
      assert.ok(state.schema === schema && !state.replica, 'Use the verified primary test schema');
      artifact.database = { ...identity, primary: true };
      const a = await start('A', secrets, children, topology);
      const b = await start('B', secrets, children, topology);

      const old = await login(a, 'login for cross-instance logout', 'a');
      const other = await login(b, 'login control principal', 'b');
      await Promise.all([me(a, 'warm logout A', old, 200), me(b, 'warm logout B', old, 200)]);
      await logout(a, 'logout completed on A', old);
      // Successful responses are emitted after the transaction commits. Dispatch
      // new checks immediately after that boundary, with no TTL wait.
      await Promise.all([me(a, 'after logout A', old, 401), me(b, 'after logout B', old, 401)]);
      await assertStored(db, old, true);
      await stop(b.child);
      const restarted = await start('B restarted', secrets, children, topology);
      await me(restarted, 'after B restart', old, 401);

      const rotating = await login(a, 'login for rotation', 'a');
      await Promise.all([me(a, 'warm rotation A', rotating, 200), me(restarted, 'warm rotation B', rotating, 200)]);
      const attempts = await Promise.all([
        refresh(a, 'concurrent refresh A', rotating, [200, 401]),
        refresh(restarted, 'concurrent refresh B', rotating, [200, 401]),
      ]);
      assert.equal(attempts.filter(({ status }) => status === 200).length, 1, 'Single refresh winner');
      const rotated = attempts.find(({ status }) => status === 200).data;
      const newSid = sid(rotated) !== sid(rotating);
      assert.ok(newSid, 'Refresh issued a replacement session');
      mark('rotation complete', { newSid });
      await Promise.all([
        me(a, 'old after rotation A', rotating, 401), me(restarted, 'old after rotation B', rotating, 401),
        me(a, 'new after rotation A', rotated, 200), me(restarted, 'new after rotation B', rotated, 200),
        me(restarted, 'other principal after rotation', other, 200, 'b'),
      ]);
      await assertStored(db, rotating, true);
      await assertStored(db, rotated, false);
      await assertStored(db, other, false);

      const racing = await login(a, 'login for logout/refresh race', 'a');
      await Promise.all([me(a, 'warm race A', racing, 200), me(restarted, 'warm race B', racing, 200)]);
      const [, racingRefresh] = await Promise.all([
        logout(a, 'concurrent logout A', racing),
        refresh(restarted, 'concurrent refresh B against logout', racing, [200, 401]),
      ]);
      await Promise.all([me(a, 'old after race A', racing, 401), me(restarted, 'old after race B', racing, 401)]);
      await assertStored(db, racing, true);
      if (racingRefresh.status === 200) {
        assert.ok(sid(racingRefresh.data) !== sid(racing), 'Refresh winner has a distinct session');
        await logout(restarted, 'cleanup race replacement', racingRefresh.data);
      }
      await me(a, 'other principal after race', other, 200, 'b');
      await logout(a, 'cleanup rotation replacement', rotated);
      await logout(restarted, 'cleanup control principal', other);
      artifact.passed = true;

      await validate({ origin: a.origin, evidenceDir });
    });
  } finally {
    await Promise.all(children.map(stop));
    writeFileSync(resolve(evidenceDir, 'auth-evidence.json'), JSON.stringify(artifact, null, 2) + '\n');
  }
}

module.exports = { verifyRevocation };
