import { OrderTurns } from '../order-state';
import { fail } from '../chat.controller';
const start = { requestId: 'first', message: 'xem don hang' };
const choose = (r: any) => ({
  threadId: r.threadId,
  version: r.version,
  requestId: 'second',
  choiceId: r.orders[0].trackChoiceId,
});
function fixture() {
  let now = 0,
    saved: string | null = null;
  const store = {
    read: jest.fn(async () => saved),
    swap: jest.fn(async (old: string | null, next: string) => {
      if (old !== saved) return false;
      saved = next;
      return true;
    }),
  };
  const check = jest.fn(async (_ids: string[]) => 10000000);
  const reads = {
    list: jest
      .fn()
      .mockResolvedValue([{ id: 'raw', createdAt: new Date().toISOString(), status: 'SHIPPING' }]),
    track: jest.fn().mockResolvedValue({ status: 'SHIPPING', shipments: [] }),
    eligible: jest.fn(),
  };
  const run = (body: any) =>
    new OrderTurns(store, check, reads, 'k'.repeat(32), () => now).turn(body) as Promise<any>;
  return { run, store, check, reads, at: (ms: number) => (now = ms) };
}
test('ORD-02/03 START, scoped choices, list replacement, replay', async () => {
  const { run, reads } = fixture();
  const a = await run(start);
  expect(JSON.stringify(a)).not.toContain('raw');
  expect(await run(start)).toEqual(a);
  expect(reads.list).toHaveBeenCalledTimes(1);
  const b = await run({ ...start, requestId: 'other' });
  const choice = choose(a);
  await expect(run({ ...choice, threadId: b.threadId })).rejects.toMatchObject({ status: 404 });
  expect(reads.track).not.toHaveBeenCalled();
  const r = await run(choice);
  expect(r.kind).toBe('tracking');
  expect(await run(choice)).toEqual(r);
  expect(reads.track).toHaveBeenCalledTimes(1);
  await expect(run({ ...choice, version: 9 })).rejects.toMatchObject({ status: 409 });
  await expect(run({ ...choice, requestId: 'new' })).rejects.toMatchObject({ status: 404 });
  await run({ ...start, requestId: 'replace', threadId: a.threadId, version: r.version });
  await expect(run(start)).rejects.toMatchObject({ status: 404 });
  await expect(run(choice)).rejects.toMatchObject({ status: 404 });
});
test('ORD-03 duplicate and different contenders while reserved', async () => {
  const { run, reads } = fixture();
  const a = await run(start),
    choice = choose(a);
  let resume!: () => void, entered!: () => void;
  const wait = new Promise<void>((r) => (entered = r));
  reads.track.mockImplementationOnce(async () => {
    entered();
    await new Promise<void>((r) => (resume = r));
    return { status: 'DELIVERED', shipments: [] };
  });
  const p = run(choice);
  await wait;
  expect(await run(choice)).toEqual({ kind: 'processing', requestId: choice.requestId });
  await expect(run({ ...choice, requestId: 'other' })).rejects.toMatchObject({ status: 409 });
  resume();
  expect((await p).kind).toBe('tracking');
  expect(reads.track).toHaveBeenCalledTimes(1);
});
test.each([899000, 900000])('ORD-02 absolute expiry %i', async (ms) => {
  const { run, at, reads } = fixture();
  const a = await run(start);
  at(ms);
  if (ms < 900000) expect((await run(choose(a))).expiresAt).toBe(a.expiresAt);
  else {
    await expect(run(choose(a))).rejects.toMatchObject({ status: 404 });
    expect(reads.track).not.toHaveBeenCalled();
  }
});
test('ORD-03/06 revoke during work or before replay and Redis failure', async () => {
  const { run, check, store, reads } = fixture();
  const a = await run(start);
  check.mockImplementation(async (ids) => {
    if (ids.length) fail(404, 'ORDER_UNAVAILABLE');
    return 10000000;
  });
  await expect(run(start)).rejects.toMatchObject({ status: 404 });
  expect(reads.list).toHaveBeenCalledTimes(1);
  check.mockResolvedValue(10000000);
  const b = await run({ ...start, requestId: 't' });
  reads.track.mockImplementationOnce(async () => {
    check.mockImplementation(async () => fail(401, 'SESSION_EXPIRED'));
    return { status: 'SHIPPING', shipments: [] };
  });
  await expect(run(choose(b))).rejects.toMatchObject({ status: 401 });
  check.mockResolvedValue(10000000);
  store.read.mockRejectedValueOnce(Error('private'));
  await expect(run(start)).rejects.toMatchObject({ status: 503 });
  expect(JSON.stringify(a)).not.toContain('private');
});
test('P06 ORD-06 expired authentication overrides a concurrent missing order', async () => {
  const { run, reads, check } = fixture();
  const a = await run(start);
  reads.track.mockImplementationOnce(async () => {
    check.mockImplementation(async () => fail(401, 'SESSION_EXPIRED'));
    fail(404, 'ORDER_UNAVAILABLE');
  });
  await expect(run(choose(a))).rejects.toMatchObject({ status: 401 });
});
test('ORD-02 expiry while held cannot renew choices', async () => {
  const { at, run, reads } = fixture();
  const a = await run(start);
  at(899000);
  reads.track.mockImplementationOnce(async () => {
    at(900000);
    return { status: 'DELIVERED', shipments: [] };
  });
  await expect(run(choose(a))).rejects.toMatchObject({ status: 404 });
  await expect(run(choose(a))).rejects.toMatchObject({ status: 404 });
  expect(reads.track).toHaveBeenCalledTimes(1);
});
test('ORD-03 uncertain lease cannot start a second read', async () => {
  const { at, run, reads } = fixture();
  reads.list.mockImplementationOnce(async () => {
    at(4001);
    return [];
  });
  await expect(run(start)).rejects.toMatchObject({ status: 503 });
  await expect(run(start)).rejects.toMatchObject({ status: 503 });
  expect(reads.list).toHaveBeenCalledTimes(1);
});
test('ORD-05 timeout, late result and new request evaluate eligibility independently', async () => {
  jest.useFakeTimers();
  try {
    const { run, reads } = fixture();
    let release!: (value: object) => void;
    reads.eligible
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      )
      .mockResolvedValueOnce({ items: [{ availableReturnQuantity: 1 }] });
    const a = await run(start);
    const input = { ...choose(a), choiceId: a.orders[0].returnChoiceId };
    const pending = run(input);
    await jest.advanceTimersByTimeAsync(3000);
    const result = await pending;
    expect(result).toMatchObject({ kind: 'unverified', operation: 'eligibility' });
    release({ items: [{ availableReturnQuantity: 3 }] });
    expect(await run(input)).toEqual(result);
    const next = await run({ ...start, requestId: 'new' });
    const fresh = await run({ ...choose(next), choiceId: next.orders[0].returnChoiceId });
    expect(fresh.items).toEqual([{ availableReturnQuantity: 1 }]);
    expect(reads.eligible).toHaveBeenCalledTimes(2);
    expect(reads.track).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
test('ORD-04/05 timeout is not a business result, late work does not commit', async () => {
  jest.useFakeTimers();
  try {
    const { run, reads } = fixture();
    const a = await run(start);
    reads.track.mockImplementation(() => new Promise(() => {}));
    const pending = run(choose(a));
    await jest.advanceTimersByTimeAsync(3000);
    const r = await pending;
    expect(r.kind).toBe('unverified');
    expect(r.status).toBeUndefined();
    expect(await run(choose(a))).toEqual(r);
  } finally {
    jest.useRealTimers();
  }
});
