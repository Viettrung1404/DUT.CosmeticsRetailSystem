import { randomBytes, createHmac } from 'node:crypto';
import { ChatController } from '../chat.controller';
import { decide, interpret } from '../routing';
import { Conversations, type Store, type Item } from '../conversations';
import { Shopping, stockStatus } from '../shopping';

const key = randomBytes(32).toString('hex');
function proof(subject = 'guest', exp = Date.now() + 30000) {
  const data = 'public.agent.' + subject + '.' + exp;
  return data + '.' + createHmac('sha256', key).update(data).digest('hex');
}
const body = { requestId: 'first', message: 'Tìm hai serum dưới 300k' };
const response = { status: jest.fn() } as any;
test('1.1 disabled, spoofed sessions and invalid DTOs stop before dispatch', async () => {
  const run = jest.fn().mockResolvedValue({ kind: 'results' });
  const c = new ChatController({ key, run });
  await expect(new ChatController().chat(body, proof(), response)).rejects.toMatchObject({
    status: 503,
  });
  for (const token of ['', proof('user', 0), proof() + 'x', proof().replace('guest', 'other')])
    await expect(c.chat(body, token, response)).rejects.toMatchObject({ status: 403 });
  for (const extra of [
    { role: 'ADMIN' },
    { history: [] },
    { customerId: 'x' },
    { mode: 'test' },
    { message: ' ' },
    { choiceId: 'v' },
    { threadId: 't' },
    { version: 1 },
    { threadId: 't', version: '1' },
    { message: 5 },
    { message: undefined, choiceId: 'v' },
  ])
    await expect(c.chat({ ...body, ...extra }, proof(), response)).rejects.toMatchObject({
      status: 400,
    });
  expect(run).not.toHaveBeenCalled();
  await c.chat(body, proof(), response);
  expect(run).toHaveBeenCalledWith('guest', body);
});
const context = { refs: ['a', 'b'], city: undefined };
test('1.2 D11 rejects entire proposal before any tool', async () => {
  const valid = interpret(body.message, context);
  for (const proposal of [
    [valid, valid],
    { tool: 'other' },
    { ...valid, limit: '2' },
    { ...valid, customerId: 1 },
    { ...valid, op: 'LTE' },
    null,
  ]) {
    const route = jest.fn().mockResolvedValue(proposal);
    expect((await decide({ route }, body.message, context)).tool).toBe('decline');
  }
  const message = 'Chai thứ hai ở Đà Nẵng còn không?';
  for (const wrong of [{ ref: 'a' }, { ref: 'c' }, { ml: 30 }]) {
    const route = jest.fn().mockResolvedValue({ ...interpret(message, context), ...wrong });
    expect((await decide({ route }, message, context)).tool).toBe('decline');
  }
  const route = jest.fn().mockRejectedValue(new Error());
  expect((await decide({ route }, body.message, context)).tool).toBe('decline');
  for (const m of ['Xem đơn hàng', 'lưu yêu thích', 'wishlist'])
    expect(interpret(m, context).tool).toBe('decline');
});
function memory(): Store {
  const map = new Map<string, string>();
  return {
    read: async (key) => map.get(key) ?? null,
    swap: async (key, old, value) => {
      if ((map.get(key) ?? null) !== old) return false;
      map.set(key, value);
      return true;
    },
  };
}
test('2.1 D08 isolation, 899 vs 900, replay never extends', async () => {
  let now = 100;
  const sessions = new Conversations(memory(), () => now);
  const fn = jest.fn(async () => ({ kind: 'results', text: 'ok' }));
  const result = await sessions.turn('guest', body, fn);
  const next = { threadId: result.threadId, version: 1, requestId: 'follow', message: '30 ml nhé' };
  expect(await sessions.turn('other', next, fn)).toMatchObject({ reset: true, field: 'product' });
  now += 899000;
  expect(await sessions.turn('guest', body, fn)).toEqual(result);
  now += 1000;
  expect(await sessions.turn('guest', next, fn)).toMatchObject({ reset: true });
  expect(fn).toHaveBeenCalledTimes(1);
  const broken = new Conversations({
    ...memory(),
    read: async () => {
      throw Error();
    },
  });
  await expect(broken.turn('guest', body, fn)).rejects.toMatchObject({ status: 503 });
});
test('2.2 D12 atomic reservation, replay, race and expiry mid-turn', async () => {
  let now = 1;
  const sessions = new Conversations(memory(), () => now);
  let release!: () => void, entered!: () => void;
  const pending = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (entered = r));
  const fn = jest.fn(async () => {
    entered();
    await pending;
    return { kind: 'results', text: 'ok' };
  });
  const first = sessions.turn('g', body, fn);
  await started;
  expect(await sessions.turn('g', body, fn)).toMatchObject({ kind: 'processing' });
  await expect(sessions.turn('g', { ...body, message: 'different' }, fn)).rejects.toMatchObject({
    status: 409,
  });
  release();
  const initial = await first;
  const choice = { threadId: initial.threadId, version: 1, requestId: 'two', choiceId: 'v' };
  const results = await Promise.allSettled([
    sessions.turn('g', choice, fn),
    sessions.turn('g', { ...choice, requestId: 'three', choiceId: 'w' }, fn),
  ]);
  expect(results.filter((r) => r.status === 'rejected')).toMatchObject([
    { reason: { status: 409 } },
  ]);
  expect(fn).toHaveBeenCalledTimes(2);
  const replay = await sessions.turn('g', choice, fn);
  expect(replay.version).toBe(2);
  expect(await sessions.turn('g', body, fn)).toEqual(initial);
  for (const diff of [{ choiceId: 'w' }, { version: 2 }])
    await expect(sessions.turn('g', { ...choice, ...diff }, fn)).rejects.toMatchObject({
      status: 409,
    });
  now += 899500;
  expect(
    await sessions.turn('g', { ...choice, requestId: 'new', version: 2 }, async () => {
      now += 500;
      return { kind: 'stock', text: 'late' };
    }),
  ).toMatchObject({ reset: true });
});
function fixture() {
  let now = 1000;
  const item = (id: string, prices: number[]): Item => ({
    id,
    name: id,
    slug: id,
    ref: '',
    variants: prices.map((priceVnd, i) => ({
      id: id + i,
      priceVnd,
      ml: i === prices.length - 1 ? 30 : 15,
    })),
  });
  const a = item('a', [280000]),
    b = item('b', [160000, 290000]),
    c = item('c', [300000]);
  const items = [a, b, c];
  const list = jest.fn(async () => structuredClone(items));
  const byIds = jest.fn(async (ids: string[]) =>
    structuredClone(items.filter((i) => ids.includes(i.id))),
  );
  const stock = jest.fn(async (_p: string, v: string, _city: string) => ({
    complete: true,
    rows: [{ hasInventory: true, availableQuantity: v === 'b0' ? 0 : 4 }],
  }));
  const route = jest.fn(async (...args: Parameters<typeof interpret>) => interpret(...args));
  const shopping = new Shopping(
    new Conversations(memory(), () => now),
    { route },
    { list, byIds, stock },
    20,
  );
  const controller = new ChatController({ key, run: shopping.run });
  let last: any,
    seq = 0;
  async function send(input: string | object) {
    const req = {
      requestId: 'r' + ++seq,
      ...(last ? { version: last.version, threadId: last.threadId } : {}),
      ...(typeof input === 'string' ? { message: input } : input),
    };
    last = await controller.chat(req, proof(), response);
    return last;
  }
  const search = () => send(body.message);
  const ask = () => send('Chai thứ hai ở Đà Nẵng còn không?');
  async function waiting() {
    await search();
    return ask();
  }
  return {
    a,
    b,
    c,
    items,
    list,
    byIds,
    stock,
    route,
    send,
    search,
    ask,
    waiting,
    tick: (ms: number) => (now += ms),
  };
}
test('3.1 D01 filters before limit, no implicit comparison', async () => {
  const f = fixture();
  f.items.unshift(f.items.pop()!);
  f.b.variants[1].priceVnd = 300000;
  const result = await f.send(body.message + ' và so sánh');
  expect(result.cards.map((x: any) => x.name)).toEqual(['a', 'b']);
  expect(result.cards[1].variants).toEqual([{ ml: 15, priceVnd: 160000 }]);
  expect(f.list).toHaveBeenCalledTimes(1);
  expect(f.byIds).not.toHaveBeenCalled();
  expect(f.stock).not.toHaveBeenCalled();
  expect((await f.send('Tìm ba serum dưới 300k')).cards).toHaveLength(2);
  expect((await f.send('Tìm ba serum tối đa 300k')).cards).toHaveLength(3);
  expect((await f.send('so sanh 2 loai tren')).kind).toBe('clarify');
  f.b.variants[0].priceVnd = null;
  expect((await f.search()).choices).toHaveLength(0);
  expect((await f.send('so sanh 2 loai tren')).kind).toBe('clarify');
  f.items.length = 0;
  expect((await f.search()).cards).toHaveLength(0);
});
test('3.2 D02 an ambiguous comparison asks for two products without reading catalog', async () => {
  const f = fixture();
  for (const count of ['một', 'ba', 'hai']) {
    await f.send('Tìm ' + count + ' serum tối đa 300k');
    const message = count === 'hai' ? 'So sánh chai thứ ba' : 'so sanh 2 loai tren';
    expect(await f.send(message)).toMatchObject({
      kind: 'clarify',
      text: expect.stringContaining('hai sản phẩm'),
    });
  }
  expect(f.byIds).not.toHaveBeenCalled();
  expect(f.route).toHaveBeenCalledTimes(3);
});
test('3.2 D06 ordinals refer to the two cards just compared', async () => {
  const f = fixture();
  await f.send('Tìm ba serum tối đa 300k');
  const result = await f.send('So sánh chai thứ hai và chai thứ ba');
  expect(result.rows.map((r: any) => r.name)).toEqual(['b', 'c']);
  expect(await f.ask()).toMatchObject({ kind: 'stock', name: 'c', ml: 30 });
  expect(f.stock).toHaveBeenCalledWith('c', 'c0', 'Đà Nẵng');
});
test('3.2 D02 compare current equal sizes by text or button', async () => {
  const f = fixture();
  const cards = await f.search();
  const result = await f.send({ choiceId: cards.choices[0].id });
  expect(f.route).toHaveBeenCalledTimes(1);
  expect(result.rows.map((r: any) => [r.name, r.ml, r.priceVnd, r.ingredients])).toEqual([
    ['a', 30, 280000, null],
    ['b', 30, 290000, null],
  ]);
  f.items.reverse();
  expect((await f.send('so sanh 2 loai tren')).rows).toEqual(result.rows);
  await f.search();
  expect((await f.send('So sánh 2 loại trên')).rows[0].name).toBe('b');
  f.b.variants.pop();
  expect((await f.send('so sanh 2 loai tren')).kind).toBe('unknown');
  f.items.length = 0;
  expect((await f.send('so sanh 2 loai tren')).kind).toBe('unknown');
});
test('2.1 D03 D04 D06 D08 order, pending, stale buttons and expiry', async () => {
  const f = fixture();
  await f.search();
  f.items.reverse();
  const r = await f.ask();
  expect(r.choices.map((x: any) => x.label)).toEqual(['15 ml', '30 ml']);
  expect(f.stock).not.toHaveBeenCalled();
  f.tick(899000);
  expect(await f.send('30 ml nhé')).toMatchObject({
    kind: 'stock',
    name: 'b',
    ml: 30,
    city: 'Đà Nẵng',
    status: 'in_stock',
  });
  expect(f.stock).toHaveBeenCalledWith('b', 'b1', 'Đà Nẵng');
  await f.send({ choiceId: r.choices[0].id });
  expect(f.stock).toHaveBeenCalledTimes(1);
  const g = fixture();
  await g.waiting();
  g.tick(900000);
  expect(await g.send('30 ml nhé')).toMatchObject({ field: 'product', reset: true });
  expect(g.stock).not.toHaveBeenCalled();
});
test('3.3 D05 D09 D10 price changes, ambiguous and replaced IDs', async () => {
  const f = fixture();
  const r = await f.waiting();
  f.route.mockClear();
  expect(await f.send({ choiceId: r.choices[0].id })).toMatchObject({
    ml: 15,
    status: 'out_of_stock',
  });
  expect(f.route).not.toHaveBeenCalled();
  expect(f.stock).toHaveBeenCalledWith('b', 'b0', 'Đà Nẵng');
  expect(await f.send('Chai thứ nhất ở Đà Nẵng còn không?')).toMatchObject({ name: 'a', ml: 30 });
  await f.ask();
  f.b.variants[1].priceVnd = 320000;
  expect(await f.send('30 ml nhé')).toMatchObject({ overBudget: true, priceVnd: 320000 });
  await f.ask();
  f.b.variants[1].id = 'replacement';
  await f.send('30 ml nhé');
  expect(f.stock).toHaveBeenCalledTimes(3);
  f.b.variants[0].ml = 30;
  await f.waiting();
  await f.send('30 ml nhé');
  expect(f.stock).toHaveBeenCalledTimes(3);
});
test('3.4 D07 timeout retains new price and retry selection', async () => {
  const f = fixture();
  await f.waiting();
  f.b.variants[1].priceVnd = 320000;
  f.stock.mockImplementationOnce(() => new Promise(() => {}));
  const res = await f.send('30 ml nhé');
  expect(res).toMatchObject({ kind: 'unknown', overBudget: true, priceVnd: 320000 });
  expect(f.stock).toHaveBeenCalledTimes(1);
  f.route.mockClear();
  expect(await f.send({ choiceId: res.choices[0].id })).toMatchObject({
    name: 'b',
    ml: 30,
    status: 'in_stock',
  });
  expect(f.route).not.toHaveBeenCalled();
  expect(f.stock).toHaveBeenCalledTimes(2);
});
test.each<[boolean, (number | null)[], string]>([
  [true, [], 'unknown'],
  [true, [0, 0], 'out_of_stock'],
  [true, [0, 4], 'in_stock'],
  [true, [0, null], 'unknown'],
  [true, [-1], 'unknown'],
  [false, [0], 'unknown'],
])('3.4 complete %s, balances %j', (complete, values, expected) => {
  expect(
    stockStatus({
      complete,
      rows: values.map((availableQuantity) => ({
        hasInventory: availableQuantity !== null,
        availableQuantity,
      })),
    }),
  ).toBe(expected);
});
test('1.2 controller with forced invalid adapter never invokes catalog', async () => {
  const f = fixture();
  f.route.mockReturnValueOnce([interpret(body.message, context)] as any);
  expect((await f.search()).kind).toBe('decline');
  expect(f.list).not.toHaveBeenCalled();
});
test('D03 D10 validate city and current single-option membership before guessing size', async () => {
  const f = fixture();
  await f.search();
  expect(await f.send('Chai thứ nhất còn không?')).toMatchObject({ field: 'city' });
  expect(f.stock).not.toHaveBeenCalled();
  expect(await f.send('Da Nang')).toMatchObject({ status: 'in_stock', ml: 30 });
  const g = fixture();
  await g.search();
  g.a.variants.push({ id: 'new', priceVnd: 200000, ml: 15 });
  expect(await g.send('Chai thứ nhất ở Đà Nẵng còn không?')).toMatchObject({
    kind: 'clarify',
    field: 'ml',
  });
  expect(g.stock).not.toHaveBeenCalled();
});
test('D01 formatted VND and D03 ambiguous units do not change selection', async () => {
  const f = fixture();
  expect((await f.send('Tìm hai serum dưới 300.000 đồng')).cards).toHaveLength(2);
  expect(f.list).toHaveBeenCalledWith('serum', 300000);
  await f.ask();
  await f.send('30 ml hay 15 ml còn ở Đà Nẵng?');
  expect(f.stock).not.toHaveBeenCalled();
});
test('D06 D08 old choice after a new search cannot consume the previous state', async () => {
  const f = fixture();
  const r = await f.waiting();
  f.items.length = 0;
  await f.search();
  await f.send({ choiceId: r.choices[1].id });
  expect(f.stock).not.toHaveBeenCalled();
  expect(f.route).toHaveBeenCalledTimes(3);
});

test('P06 D08 backend rejects unsafe versions and the same overlong input as BFF', async () => {
  const run = jest.fn().mockResolvedValue({ kind: 'results' });
  const controller = new ChatController({ key, run });
  for (const fields of [
    { threadId: 't', version: Number.MAX_SAFE_INTEGER + 1 },
    { message: '🌸'.repeat(501) },
  ]) {
    await expect(controller.chat({ ...body, ...fields }, proof(), response)).rejects.toMatchObject({
      status: 400,
    });
  }
  expect(run).not.toHaveBeenCalled();
});
test('P06 D03 a different product must not inherit the pending city', async () => {
  const f = fixture();
  await f.waiting();
  expect(await f.send('Chai thứ nhất còn không?')).toMatchObject({
    kind: 'clarify',
    field: 'city',
  });
  expect(f.stock).not.toHaveBeenCalled();
});
test('P06 D10 automatic selection remains conditional while waiting for a city', async () => {
  const f = fixture();
  await f.search();
  expect(await f.send('Chai thứ nhất còn không?')).toMatchObject({ field: 'city' });
  f.a.variants.push({ id: 'new', priceVnd: 230000, ml: 15 });
  expect(await f.send('Đà Nẵng')).toMatchObject({ kind: 'clarify', field: 'ml' });
  expect(f.stock).not.toHaveBeenCalled();
});
test.each(['Chai thứ tư 30 ml còn ở Đà Nẵng không?', 'Đơn #123 còn 30 ml không?'])(
  'P06 D11 unrelated or unavailable references cannot consume waiting stock (%s)',
  async (message) => {
    const f = fixture();
    await f.waiting();
    f.route.mockClear();
    await f.send(message);
    expect(f.stock).not.toHaveBeenCalled();
    expect(f.byIds).not.toHaveBeenCalled();
    expect(f.route).not.toHaveBeenCalled();
    expect(await f.send('30 ml nhé')).toMatchObject({ name: 'b', ml: 30 });
    expect(f.stock).toHaveBeenCalledTimes(1);
  },
);
test('P06 D01 D11 a compound request states that inventory is still unchecked', async () => {
  const f = fixture();
  const reply = await f.send('Tìm hai serum dưới 300k, so sánh và kiểm tra tồn ở Đà Nẵng');
  expect(reply.text).toMatch(/chưa.*tồn/i);
  expect(f.list).toHaveBeenCalledTimes(1);
  expect(f.route).toHaveBeenCalledTimes(1);
  expect(f.byIds).not.toHaveBeenCalled();
  expect(f.stock).not.toHaveBeenCalled();
});
test('P06 D11 timeout before dispatch leaves pending selection usable', async () => {
  const f = fixture();
  await f.waiting();
  f.route.mockImplementationOnce(() => new Promise(() => {}));
  expect((await f.search()).kind).toBe('decline');
  expect(f.list).toHaveBeenCalledTimes(1);
  expect(await f.send('30 ml nhé')).toMatchObject({ name: 'b', ml: 30 });
  expect(f.stock).toHaveBeenCalledTimes(1);
});

test('P06 D08 expiry during the final store read returns a fresh prompt, never late data', async () => {
  let now = 0,
    expireOnRead = false;
  const store = memory();
  const sessions = new Conversations(
    {
      ...store,
      read: (guest) => {
        if (expireOnRead) now = 900000;
        return store.read(guest);
      },
    },
    () => now,
  );
  const initial = await sessions.turn('g', body, async () => ({ kind: 'results', text: 'ok' }));
  now = 899999;
  const input = { requestId: 'late', threadId: initial.threadId, version: 1, message: '30 ml nhé' };
  const action = jest.fn(async () => {
    expireOnRead = true;
    return { kind: 'stock', text: 'late' };
  });
  const result = await sessions.turn('g', input, action);
  expect(result).toMatchObject({ kind: 'clarify', field: 'product', reset: true, choices: [] });
  expect(result.threadId).not.toBe(initial.threadId);
  expect(await sessions.turn('g', input, action)).toEqual(result);
  expect(action).toHaveBeenCalledTimes(1);
});
test('P06 D07 slow price check leaves no budget for a new stock call', async () => {
  const f = fixture();
  await f.waiting();
  f.b.variants[1].priceVnd = 320000;
  f.byIds.mockImplementationOnce(async () => {
    f.tick(3999);
    return [f.b];
  });
  const result = await f.send('30 ml nhé');
  expect(result).toMatchObject({ kind: 'unknown', priceVnd: 320000, overBudget: true });
  expect(f.stock).not.toHaveBeenCalled();
  expect(result.choices[0].label).toBe('Tra lại');
});

test('P06 D03 D04 a size after chai is not an ordinal or a different location', async () => {
  const f = fixture();
  await f.waiting();
  expect(await f.send('Chai 30 ml còn không?')).toMatchObject({
    name: 'b',
    city: 'Đà Nẵng',
    status: 'in_stock',
  });
  expect(f.stock).toHaveBeenCalledTimes(1);
});

describe('GU-STOCK-01 resolution across turns', () => {
  const duplicate = (item: Item) =>
    item.variants.unshift({ id: 'another', ml: 30, priceVnd: 410000 });
  const productFallback = (reply: any, item: Item) => {
    expect(reply).toMatchObject({
      kind: 'unknown',
      destination: 'PRODUCT',
      slug: item.slug,
      choices: [],
      text: expect.stringMatching(/trang sản phẩm/i),
    });
    expect(reply).not.toHaveProperty('status');
    expect(reply).not.toHaveProperty('priceVnd');
  };
  test('R01 ambiguous before search, even with one affordable size match', async () => {
    const f = fixture();
    duplicate(f.b);
    productFallback(await f.waiting(), f.b);
    expect(f.stock).not.toHaveBeenCalled();
  });
  test.each(['R02 text', 'R03 button', 'explicit size', 'retry', 'missing volume'])(
    '%s cannot use an ambiguous or unidentified size after revalidation',
    async (mode) => {
      const f = fixture();
      const wait = await f.waiting();
      let input: string | object = '30 ml nhé';
      if (mode === 'R03 button')
        input = { choiceId: wait.choices.find((c: any) => c.label === '30 ml').id };
      if (mode === 'explicit size') input = 'Chai thứ hai 30 ml ở Đà Nẵng còn không?';
      if (mode === 'retry') {
        f.stock.mockRejectedValueOnce(new Error('timeout'));
        const unknown = await f.send(input);
        input = { choiceId: unknown.choices[0].id };
        f.stock.mockClear();
      }
      if (mode === 'missing volume') delete f.b.variants[1].ml;
      else duplicate(f.b);
      f.route.mockClear();
      f.byIds.mockClear();
      const result = await f.send(input);
      expect(f.stock).not.toHaveBeenCalled();
      expect(f.byIds).toHaveBeenCalledTimes(1);
      if (mode !== 'explicit size') expect(f.route).not.toHaveBeenCalled();
      productFallback(result, f.b);
    },
  );
  test.each(['R04 unchanged', 'R06 reversed'])(
    '%s selects the original variant by ID',
    async (mode) => {
      const f = fixture();
      const wait = await f.waiting();
      if (mode.includes('reversed')) f.b.variants.reverse();
      const r = await f.send({ choiceId: wait.choices.find((c: any) => c.label === '30 ml').id });
      expect(r).toMatchObject({
        kind: 'stock',
        ml: 30,
        priceVnd: 290000,
        status: 'in_stock',
        choices: [],
      });
      expect(f.stock).toHaveBeenCalledTimes(1);
      expect(f.stock).toHaveBeenCalledWith('b', 'b1', 'Đà Nẵng');
    },
  );
  test.each(['deleted', 'hidden', 'new id', 'slug changed', 'different product'])(
    'R05 %s never selects a substitute or links a stale product',
    async (mode) => {
      const f = fixture();
      const wait = await f.waiting();
      if (mode === 'deleted') f.b.variants.pop();
      if (mode === 'hidden') f.items.length = 0;
      if (mode === 'new id') f.b.variants[1].id = 'replacement';
      if (mode === 'slug changed') {
        f.b.slug = 'unrelated';
        duplicate(f.b);
      }
      if (mode === 'different product') f.byIds.mockResolvedValueOnce([f.a]);
      const r = await f.send({ choiceId: wait.choices[1].id });
      expect(r).toMatchObject({
        kind: 'unknown',
        choices: [],
        text: expect.stringMatching(/chọn lại/i),
      });
      expect(r).not.toHaveProperty('slug');
      expect(f.stock).not.toHaveBeenCalled();
    },
  );
  test('R07 no pending action survives a product fallback', async () => {
    const f = fixture();
    const wait = await f.waiting();
    duplicate(f.b);
    const r = await f.send('30 ml nhé');
    f.b.variants.shift();
    for (const next of ['30 ml nhé', { choiceId: wait.choices[1].id }])
      expect(await f.send(next)).toMatchObject({ kind: 'clarify', field: 'product', choices: [] });
    expect(f.byIds).toHaveBeenCalledTimes(1);
    expect(f.stock).not.toHaveBeenCalled();
    productFallback(r, f.b);
  });
  test('R08 replay keeps the original resolution despite another catalog edit', async () => {
    const f = fixture();
    const wait = await f.waiting();
    const input = { requestId: 'select', version: wait.version, choiceId: wait.choices[1].id };
    duplicate(f.b);
    const r = await f.send(input);
    f.b.variants.shift();
    expect(await f.send(input)).toEqual(r);
    await expect(f.send({ ...input, choiceId: wait.choices[0].id })).rejects.toMatchObject({
      status: 409,
    });
    expect(f.byIds).toHaveBeenCalledTimes(1);
    expect(f.stock).not.toHaveBeenCalled();
    productFallback(r, f.b);
  });
  test('ambiguous size while waiting for the city clears the pending selection', async () => {
    const f = fixture();
    duplicate(f.b);
    await f.search();
    expect(await f.send('Chai thứ hai 15 ml còn không?')).toMatchObject({ field: 'city' });
    productFallback(await f.send('30 ml nhé'), f.b);
    expect((await f.send('15 ml')).field).toBe('product');
    expect(f.stock).not.toHaveBeenCalled();
  });
  test('D10 single option becomes ambiguous before automatic selection', async () => {
    const f = fixture();
    await f.search();
    duplicate(f.a);
    productFallback(await f.send('Chai thứ nhất ở Đà Nẵng còn không?'), f.a);
    expect(f.stock).not.toHaveBeenCalled();
  });
});

describe('Scenario checks', () => {
  test('S01 S04 S05 exact cards, one tool per turn and empty search invalidates old refs', async () => {
    const f = fixture();
    const r = await f.send('Tìm hai serum dưới 300k và so sánh giúp mình');
    expect(r.cards).toMatchObject([
      { name: 'a', variants: [{ ml: 30, priceVnd: 280000 }] },
      {
        name: 'b',
        variants: [
          { ml: 15, priceVnd: 160000 },
          { ml: 30, priceVnd: 290000 },
        ],
      },
    ]);
    expect(r.text).toMatch(/so sánh/i);
    expect(r.choices).toMatchObject([{ label: 'So sánh' }]);
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.byIds).not.toHaveBeenCalled();
    expect((await f.send({ choiceId: r.choices[0].id })).kind).toBe('comparison');
    expect(f.byIds).toHaveBeenCalledTimes(1);
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.route).toHaveBeenCalledTimes(1);
    f.b.variants.forEach((v) => (v.priceVnd = null));
    const one = await f.search();
    expect(one.cards.map((c: any) => c.name)).toEqual(['a']);
    expect(one.choices).toEqual([]);
    expect(one.text).toMatch(/chưa tìm đủ/i);
    f.a.variants[0].priceVnd = null;
    expect(await f.search()).toMatchObject({
      cards: [],
      choices: [],
      text: expect.stringMatching(/chưa tìm đủ/i),
    });
    expect(await f.send('Chai thứ nhất ở Đà Nẵng còn không?')).toMatchObject({ field: 'product' });
    expect(f.byIds).toHaveBeenCalledTimes(1);
    expect(f.stock).not.toHaveBeenCalled();
  });
  test('S06 S07 S08 B/A with either spelling, then missing common sizes, changed slug and hidden item', async () => {
    const f = fixture();
    f.items.reverse();
    await f.search();
    for (const text of ['so sanh 2 loai tren', 'So sánh 2 loại trên']) {
      f.byIds.mockClear();
      const r = await f.send(text);
      expect(r.rows.map((x: any) => [x.name, x.ml, x.priceVnd, x.ingredients])).toEqual([
        ['b', 30, 290000, null],
        ['a', 30, 280000, null],
      ]);
      expect(r.text).toMatch(/chưa có dữ liệu thành phần/i);
      expect(f.byIds).toHaveBeenCalledTimes(1);
    }
    f.a.variants[0].ml = 60;
    expect(await f.send('so sanh 2 loai tren')).toMatchObject({
      kind: 'unknown',
      text: expect.stringMatching(/cùng dung tích.*chọn lại/i),
    });
    f.a.variants[0].ml = 30;
    f.a.slug = 'changed';
    expect(await f.send('so sanh 2 loai tren')).toMatchObject({
      kind: 'unknown',
      text: expect.stringMatching(/chọn lại/i),
    });
    f.items.pop();
    expect(await f.send('so sanh 2 loai tren')).toMatchObject({
      kind: 'unknown',
      text: expect.stringMatching(/chọn lại/i),
    });
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.stock).not.toHaveBeenCalled();
  });
  test('S11 S12 reject unknown ml, old buttons after comparison or a new list without tools', async () => {
    const f = fixture();
    const old = await f.waiting();
    const ask = await f.send('90 ml');
    expect(ask).toMatchObject({ field: 'ml', choices: [{ label: '15 ml' }, { label: '30 ml' }] });
    expect(ask.choices[1].id).not.toBe(old.choices[1].id);
    expect(f.route).toHaveBeenCalledTimes(2);
    expect(f.byIds).not.toHaveBeenCalled();
    await f.send('so sanh 2 loai tren');
    expect((await f.send({ choiceId: ask.choices[1].id })).kind).toBe('clarify');
    expect((await f.send('30 ml nhé')).field).toBe('product');
    const wait = await f.ask();
    await f.search();
    expect((await f.send({ choiceId: wait.choices[0].id })).kind).toBe('clarify');
    expect(f.route).toHaveBeenCalledTimes(5);
    expect(f.byIds).toHaveBeenCalledTimes(1);
    expect(f.stock).not.toHaveBeenCalled();
  });
  test('S16 S17 both sizes still offered when only one affordable, missing city and missing option', async () => {
    const f = fixture();
    f.b.variants[1].priceVnd = 320000;
    expect((await f.waiting()).choices.map((x: any) => x.label)).toEqual(['15 ml', '30 ml']);
    expect((await f.send('Chai thứ nhất còn không?')).field).toBe('city');
    delete f.b.variants[1].ml;
    expect(await f.waiting()).toMatchObject({
      destination: 'PRODUCT',
      slug: f.b.slug,
      choices: [],
    });
    expect(f.stock).not.toHaveBeenCalled();
  });
  test('S23 S24 expiry before stock and expired replay must both reset without a lookup', async () => {
    const f = fixture();
    const wait = await f.waiting();
    const input = {
      message: '30 ml nhé',
      requestId: 'turn',
      version: wait.version,
      threadId: wait.threadId,
    };
    f.tick(899999);
    f.byIds.mockImplementationOnce(async () => {
      f.tick(1);
      return [f.b];
    });
    const reset = await f.send(input);
    expect(reset).toMatchObject({ reset: true, field: 'product', choices: [] });
    expect(reset.threadId).not.toBe(wait.threadId);
    expect(f.stock).not.toHaveBeenCalled();
    const g = fixture();
    const p = await g.waiting();
    const choice = {
      choiceId: p.choices[0].id,
      version: p.version,
      threadId: p.threadId,
      requestId: 'choice',
    };
    expect((await g.send(choice)).status).toBe('out_of_stock');
    g.tick(900000);
    expect(await g.send(choice)).toMatchObject({ reset: true, field: 'product', choices: [] });
    expect(g.stock).toHaveBeenCalledTimes(1);
  });
  test('S30 S31 S32 reject proposals as a whole, retain B and original budget', async () => {
    const f = fixture();
    await f.waiting();
    f.list.mockClear();
    const valid = interpret(body.message, context);
    for (const proposal of [
      { tool: 'other' },
      [valid, valid],
      { ...valid, limit: '2' },
      { ...valid, op: 'LTE' },
    ]) {
      f.route.mockResolvedValueOnce(proposal as any);
      expect(await f.search()).toMatchObject({ kind: 'decline', destination: 'SEARCH' });
    }
    for (const patch of [{ ml: 30 }, { ref: 'unknown' }, { ref: 'first' }]) {
      f.route.mockImplementationOnce(async (m, c) => ({
        ...interpret(m, c),
        ...patch,
        ...(patch.ref === 'first' ? { ref: c.refs[0] } : {}),
      }));
      expect(await f.ask()).toMatchObject({ kind: 'decline', destination: 'SEARCH' });
    }
    f.route.mockClear();
    for (const message of ['Xem đơn hàng', 'Lưu yêu thích'])
      expect(await f.send(message)).toMatchObject({ kind: 'decline', destination: 'SEARCH' });
    expect(f.route).not.toHaveBeenCalled();
    expect(f.stock).not.toHaveBeenCalled();
    expect(f.list).not.toHaveBeenCalled();
    expect(f.byIds).not.toHaveBeenCalled();
    f.b.variants[1].priceVnd = 300000;
    expect(await f.send('30 ml nhé')).toMatchObject({ name: 'b', overBudget: true });
  });
  test('S33 catalog failure never fabricates cards or stock', async () => {
    const f = fixture();
    f.list.mockRejectedValueOnce(new Error('offline'));
    const r = await f.search();
    expect(r).toMatchObject({
      kind: 'unknown',
      destination: 'SEARCH',
      text: expect.stringMatching(/chưa xác minh/i),
    });
    expect(r).not.toHaveProperty('cards');
    expect(r).not.toHaveProperty('status');
    expect(f.stock).not.toHaveBeenCalled();
  });
});
