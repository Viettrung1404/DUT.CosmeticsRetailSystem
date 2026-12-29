// Dedicated child. No URLs, credentials or existing databases are accepted as input.
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { vector } = require('@electric-sql/pglite/vector');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const { createClient } = require(
  require.resolve('redis', { paths: [require('node:path').resolve(__dirname, '../../frontend')] }),
);
const nonce = randomBytes(16).toString('hex');
const schema = 'agent_' + nonce;
const password = randomBytes(32).toString('hex');
let server, db, child, redis;
async function stop() {
  if (redis?.isReady) await redis.sendCommand(['SHUTDOWN', 'NOSAVE']).catch(() => {});
  child?.kill();
  await server?.stop();
  await db?.close();
  process.exit();
}
process.once('disconnect', stop);
async function main() {
  if (process.env.NODE_ENV !== 'test' || !process.send || process.env.DATABASE_URL)
    throw Error('unsafe runtime');
  if (process.argv[2] !== '--redis-only') {
    db = await PGlite.create({ extensions: { vector } });
    await db.exec('CREATE SCHEMA ' + schema + '; SET search_path TO ' + schema);
    const dir = 'prisma/migrations/';
    for (const name of fs.readdirSync(dir).sort()) {
      const path = dir + name + '/migration.sql';
      if (fs.existsSync(path)) {
        try {
          await db.exec(fs.readFileSync(path, 'utf8'));
        } catch (e) {
          throw Error('migration ' + name + ' ' + e.message);
        }
      }
    }
    server = new PGLiteSocketServer({ db, port: 55434, host: '127.0.0.1' });
    await server.start();
  }
  const win = process.platform === 'win32';
  child = spawn(
    win ? 'wsl.exe' : 'redis-server',
    win ? ['-d', 'Ubuntu', '--exec', 'redis-server', '-'] : ['-'],
    // WSL can retain the launch directory after Redis exits on Windows.
    { cwd: win ? require('node:os').tmpdir() : undefined, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Redis startup timeout')), 20000);
    child.on('error', reject);
    child.on('exit', () => reject(Error('Redis process stopped')));
    child.stdout.on('data', (data) => {
      if (String(data).includes('Ready to accept connections')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  child.stdin.end(
    [
      'port 56379',
      'bind 127.0.0.1',
      'dbfilename ' + schema + '.rdb',
      'save ""',
      'appendonly no',
      'requirepass ' + password,
      '',
    ].join('\n'),
  );
  await ready;
  redis = createClient({
    password,
    socket: { host: '127.0.0.1', port: 56379, reconnectStrategy: (n) => (n < 30 ? 250 : false) },
  });
  redis.on('error', () => {});
  await redis.connect();
  process.send({
    password,
    schema,
    prefix: 'agent:' + nonce + ':',
    pg: '127.0.0.1:55434',
    redis: '127.0.0.1:56379',
  });
}
main().catch(async (e) => {
  console.error('Agent lab failed:', e.message.replaceAll(password, '[redacted]').slice(0, 200));
  await stop();
});
