import { fork } from 'node:child_process';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { Store } from '@modules/customer-agent/conversations';

type Target = { schema: string; prefix: string; pg: string; redis: string };
export function checkTargets(t: Target) {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.DATABASE_URL ||
    t.pg !== '127.0.0.1:55434' ||
    t.redis !== '127.0.0.1:56379' ||
    !/^agent_[a-f0-9]{32}$/.test(t.schema) ||
    t.prefix !== 'agent:' + t.schema.slice(6) + ':'
  )
    throw Error('Isolated test targets required');
}
export async function lab(native?: { observer: PrismaClient; schema: string }) {
  if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_URL)
    throw Error('Use a clean test process');
  const child = fork(join(__dirname, 'agent-infra.cjs'), native ? ['--redis-only'] : [], {
    execArgv: [],
  });
  const t = await new Promise<Target & { password: string }>((resolve, reject) => {
    child.once('message', resolve);
    child.once('exit', () => reject(Error('Isolated servers not available')));
  });
  checkTargets(t);
  const db =
    native?.observer ??
    new PrismaClient({
      datasourceUrl:
        'postgresql://postgres@' +
        t.pg +
        '/postgres?sslmode=disable&connection_limit=1&schema=' +
        t.schema,
    });
  const redis = require(
    require.resolve('redis', { paths: [join(__dirname, '../../frontend')] }),
  ).createClient({
    password: t.password,
    socket: { host: '127.0.0.1', port: 56379, reconnectStrategy: false },
  });
  redis.on('error', () => {});
  async function stop() {
    if (!native) await db.$disconnect();
    if (redis.isOpen) redis.destroy();
    if (child.connected)
      await new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        child.disconnect();
      });
  }
  try {
    await redis.connect();
    const [{ schema }] = await db.$queryRaw<
      { schema: string }[]
    >`SELECT current_schema() AS schema`;
    if (schema !== (native?.schema ?? t.schema)) throw Error('Unexpected schema');
  } catch (e) {
    await stop();
    throw e;
  }
  function store(): Store {
    return {
      read: (guest) => redis.get(t.prefix + guest),
      swap: async (guest, old, value, expiresAt) =>
        1 ===
        (await redis.eval(
          "if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'PX',ARGV[3]) return 1",
          {
            keys: [t.prefix + guest],
            arguments: [old ?? '', value, String(Math.max(1, expiresAt - Date.now()))],
          },
        )),
    };
  }
  return {
    db,
    redis,
    store,
    prefix: t.prefix,
    sessionRedisUrl: () => `redis://:${t.password}@${t.redis}`,
    stop,
  };
}
