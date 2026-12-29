import { Ledger, type Accounts, type Book, type Plan } from '../bedrock-budget';
const plan: Plan = {
  key: 'approved-lab',
  input: 100,
  output: 100,
  perMillionIn: 100000,
  perMillionOut: 200000,
  groupLimit: 30,
  guestLimit: 6,
};
const usage = { inputTokens: 100, outputTokens: 10, totalTokens: 110 };
function wallet(limit = 100) {
  let now = 1000;
  const book: Book = {
    plan,
    day: 0,
    until: 86000000,
    limit,
    spent: 0,
    held: 0,
    receipts: [],
    blocked: false,
  };
  const accounts: Accounts = { change: async (fn) => fn(book, now) };
  return { book, ledger: new Ledger(accounts, plan), advance: (n: number) => (now += n) };
}
test('BR-06 holds before sending and reconciles once, even after timeout, no rate refund', async () => {
  const { book, ledger: l, advance } = wallet();
  const a = await l.reserve('one', 'guest', 'route', 10, 5000);
  expect(book.held).toBe(30);
  expect(await l.start(a, 5000)).toBe(true);
  await l.settle(a, usage);
  await l.settle(a, usage);
  expect(book).toMatchObject({ spent: 12, held: 0 });
  const b = await l.reserve('one', 'guest', 'explain', 10, 5000);
  await l.start(b, 5000);
  await l.uncertain(b);
  expect(book).toMatchObject({ spent: 12, held: 30 });
  await expect(l.reserve('two', 'other', 'route', 10, 5000)).rejects.toThrow();
  await l.settle(b, usage);
  expect(book).toMatchObject({ spent: 24, held: 0 });
  await expect(l.reserve('one', 'guest', 'route', 10, 5000)).rejects.toThrow();
  advance(86400000);
  await expect(l.reserve('two', 'guest', 'route', 10, 90000000)).rejects.toThrow();
});
test('BR-06 no verified state, no estimate, closed time window or no money', async () => {
  for (const bad of [
    { limit: 29 },
    { until: 999 },
    { day: 1 },
    { held: 1 },
    { receipts: undefined },
    { spent: undefined },
    { blocked: true },
  ]) {
    const { ledger: l, book } = wallet();
    Object.assign(book, bad);
    await expect(l.reserve('r', 'g', 'route', 1, 5000)).rejects.toThrow();
  }
  for (const bytes of [0, 16385])
    await expect(wallet().ledger.reserve('r', 'g', 'route', bytes, 5000)).rejects.toThrow();
  await expect(wallet().ledger.reserve('r', 'g', 'route', 1, 1000)).rejects.toThrow();
  await expect(wallet().ledger.reserve('r', 'g', 'explain', 1, 5000)).rejects.toThrow();
  for (const invalid of [
    { input: 0 },
    { perMillionIn: NaN },
    { perMillionOut: 0 },
    { output: 0 },
  ]) {
    const { ledger: l, book } = wallet();
    book.plan = { ...plan, ...invalid };
    await expect(l.reserve('r', 'g', 'route', 10, 5000)).rejects.toThrow();
  }
});
test('BR-06 full release only before dispatch, charge rounded up, both rates enforced', async () => {
  const { book, advance } = wallet();
  const p = { ...plan, perMillionIn: 1, guestLimit: 1, groupLimit: 2 };
  book.plan = p;
  const l = new Ledger({ change: async (f) => f(book, 1000) }, p);
  const a = await l.reserve('a', 'g', 'route', 10, 5000);
  expect(book.held).toBe(21);
  await l.cancel(a);
  expect(book.held).toBe(0);
  await expect(l.start(a, 5000)).rejects.toThrow();
  await expect(l.reserve('b', 'g', 'route', 10, 5000)).rejects.toThrow();
  const b = await l.reserve('b', 'h', 'route', 10, 5000);
  await l.start(b, 5000);
  await l.cancel(b);
  expect(book.held).toBe(21);
  await expect(l.reserve('c', 'i', 'route', 10, 5000)).rejects.toThrow();
  await l.settle(b, usage);
  expect(book.spent).toBe(3);
  advance(60000);
});
test('BR-06 inconsistent usage and overruns lock the group', async () => {
  for (const u of [
    { ...usage, totalTokens: 0 },
    { inputTokens: 100, outputTokens: 200, totalTokens: 300 },
  ]) {
    const { book, ledger: l } = wallet();
    const id = await l.reserve('r', 'g', 'route', 20, 5000);
    await l.start(id, 5000);
    await expect(l.settle(id, u)).rejects.toThrow();
    await expect(l.reserve('other', 'g', 'route', 20, 5000)).rejects.toThrow();
    expect(book.held === 30 || book.spent === 50).toBe(true);
  }
});
test('BR-06 corrupt receipt and vanished counters must not restore quota', async () => {
  const { ledger, book } = wallet();
  const id = await ledger.reserve('a', 'g', 'route', 1, 5000);
  await ledger.start(id, 5000);
  await ledger.settle(id, usage);
  delete book.receipts[0].cost;
  book.spent = 0;
  await expect(ledger.reserve('b', 'h', 'route', 1, 5000)).rejects.toThrow();
});
test('BR-06 lost store after transfer retains the maximum until recovery', async () => {
  const { book } = wallet();
  let down = false;
  const l = new Ledger(
    {
      change: async (f) => {
        if (down) throw Error('offline');
        return f(book, 1000);
      },
    },
    plan,
  );
  const id = await l.reserve('a', 'g', 'route', 1, 5000);
  await l.start(id, 5000);
  down = true;
  await expect(l.settle(id, usage)).rejects.toThrow();
  await expect(l.uncertain(id)).rejects.toThrow();
  expect(book.held).toBe(30);
  down = false;
  const second = await l.reserve('b', 'g', 'route', 1, 5000);
  expect(await l.start(second, 5000)).toBe(false);
  await l.settle(id, usage);
  expect(book.spent).toBe(12);
  await expect(l.settle(id, { inputTokens: 1, outputTokens: 1, totalTokens: 2 })).rejects.toThrow();
  expect(book.blocked).toBe(true);
});
