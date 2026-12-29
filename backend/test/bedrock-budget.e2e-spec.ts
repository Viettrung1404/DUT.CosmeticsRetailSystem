import { target, verify } from './bedrock-db';
import { Ledger, type Book, type Accounts } from '@modules/customer-agent/bedrock-budget';
import { PostgresAccounts } from '@modules/customer-agent/bedrock-accounts';
const { schema, db } = target();
const plan = {
  key: 'lab',
  input: 100,
  output: 100,
  perMillionIn: 100000,
  perMillionOut: 200000,
  guestLimit: 6,
  groupLimit: 30,
};
const use = { inputTokens: 100, outputTokens: 10, totalTokens: 110 };
const store = new PostgresAccounts(db, 'lab');
const ledger = () => new Ledger(store, plan);
async function seed(limit = 100) {
  const now = Date.now();
  const b: Book = {
    plan,
    limit,
    spent: 0,
    held: 0,
    blocked: false,
    receipts: [],
    day: Math.floor(now / 86400000),
    until: now + 60000,
  };
  await db.$executeRaw`INSERT INTO bedrock_budget (pool,book) VALUES ('lab',${JSON.stringify(b)}::jsonb) ON CONFLICT(pool) DO UPDATE SET book=EXCLUDED.book`;
}
beforeAll(async () => {
  await verify(db, schema, true);
  await db.$executeRaw`CREATE TABLE bedrock_budget(pool text primary key,book jsonb not null)`;
});
afterAll(async () => {
  await db.$disconnect();
});
test('BR-06 missing book and ambiguous commit never reissue a permit', async () => {
  const end = Date.now() + 4000;
  await expect(ledger().reserve('a', 'g', 'route', 1, end)).rejects.toThrow();
  await seed();
  const lost: Accounts = {
    change: async (fn) => {
      await store.change(fn);
      throw Error('commit lost');
    },
  };
  await expect(new Ledger(lost, plan).reserve('a', 'g', 'route', 1, end)).rejects.toThrow(
    'commit lost',
  );
  await expect(ledger().reserve('a', 'g', 'route', 1, end)).rejects.toThrow();
  expect(await store.change((b) => b.held)).toBe(30);
});
test('BR-06 crash, late settlement, duplicate usage and blocked day', async () => {
  await seed();
  const end = Date.now() + 5000;
  const id = await ledger().reserve('a', 'g', 'route', 1, end);
  await ledger().start(id, end);
  const second = await ledger().reserve('b', 'g', 'route', 1, end);
  expect(await ledger().start(second, end)).toBe(false);
  await ledger().uncertain(id);
  await expect(ledger().start(second, end)).rejects.toThrow();
  await ledger().cancel(second);
  const lost: Accounts = {
    change: async (fn) => {
      await store.change(fn);
      throw Error('commit lost');
    },
  };
  await expect(new Ledger(lost, plan).settle(id, use)).rejects.toThrow('commit lost');
  await ledger().settle(id, use);
  expect(await store.change((b) => [b.spent, b.held])).toEqual([12, 0]);
  await store.change((b) => {
    b.day--;
  });
  await expect(ledger().reserve('x', 'h', 'route', 1, end)).rejects.toThrow();
});
import { fork } from 'node:child_process';
import { join } from 'node:path';

async function race(stage: 'route' | 'explain', winners: number) {
  const workers = ['one', 'two'].map(() =>
    fork(join(__dirname, 'bedrock-worker.ts'), [], {
      execArgv: ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    }),
  );
  const pids = new Set<number>(),
    ready = new Set<number>();
  const reasons: string[] = [];
  let denied = 0,
    transfers = 0,
    done = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('worker timeout')), 20000);
      workers.forEach((child, index) => {
        child.on('error', reject);
        let finished = false;
        child.on('exit', () => {
          if (!finished) {
            clearTimeout(timer);
            reject(Error('worker stopped'));
          }
        });
        child.on('message', (msg: any) => {
          switch (msg.type) {
            case 'boot':
              pids.add(msg.pid);
              if (pids.size === 2) workers.forEach((w) => w.send('start'));
              break;
            case 'ready':
              ready.add(index);
              if (ready.size === 2) workers.forEach((w) => w.send('race'));
              break;
            case 'insufficient':
            case 'unknown':
              reasons.push(msg.type);
              break;
            case 'denied':
              denied++;
              break;
            case 'transfer':
              transfers++;
              break;
            case 'done':
              finished = true;
              if (++done === 2) {
                clearTimeout(timer);
                resolve();
              }
              break;
            default:
              clearTimeout(timer);
              reject(Error('worker failed'));
          }
          if (msg.type === 'transfer' || msg.type === 'denied') {
            if (winners === 2) child.send('release');
            else if (transfers + denied === 2) workers.forEach((w) => w.send('release'));
          }
        });
        child.send({ schema, plan, stage, index });
      });
    });
  } finally {
    workers.forEach((w) => w.kill());
  }
  expect(pids.size).toBe(2);
  expect(ready.size).toBe(2);
  expect([transfers, denied]).toEqual([winners, 2 - winners]);
  expect(reasons).toEqual(Array(2 - winners).fill(winners === 0 ? 'unknown' : 'insufficient'));
  const b = await store.change((b) => b);
  const paid = b.receipts.filter((r) => r.state === 'paid');
  expect(paid.filter((r) => r.stage === stage)).toHaveLength(winners);
  expect(paid).toHaveLength((stage === 'route' ? 0 : 2) + winners);
  expect(b.receipts.filter((r) => r.turn !== 'prior')).toHaveLength(paid.length);
  expect(b.spent).toBe(12 * paid.length);
}
test.each([
  ['route', 30, 1],
  ['explain', 60, 1],
  ['explain', 100, 2],
] as const)(
  'BR-06 contention at %s with %i units',
  async (stage, limit, winners) => {
    await seed(limit);
    await race(stage, winners);
  },
  30000,
);
test('BR-06 lost commit with room left freezes other processes', async () => {
  await seed();
  const id = await ledger().reserve('prior', 'a', 'route', 1, Date.now() + 5000);
  await ledger().start(id, Date.now() + 5000);
  const lost: Accounts = {
    change: async (fn) => {
      await store.change(fn);
      throw Error('commit lost');
    },
  };
  await expect(new Ledger(lost, plan).uncertain(id)).rejects.toThrow('commit lost');
  await race('route', 0);
  expect(await store.change((b) => b.limit - b.held)).toBe(70);
}, 30000);
