import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import request from 'supertest';
import { randomUUID, createHmac } from 'node:crypto';
import { lab } from './agent-lab';
import { orderLab } from './order-lab';
jest.setTimeout(120000);
let env: Awaited<ReturnType<typeof lab>>, server: Awaited<ReturnType<typeof orderLab>>;
beforeAll(async () => {
  env = await lab();
});
beforeEach(async () => {
  server = await orderLab(env);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await server?.close();
});
afterAll(async () => {
  await env?.stop();
});
const start = { requestId: 'start', message: 'Xem đơn hàng của tôi' };
const choose = (a: any, action = 'trackChoiceId') => ({
  requestId: 'choose',
  threadId: a.threadId,
  version: a.version,
  choiceId: a.orders[0][action],
});
const post = (token: string, body: object = start) =>
  request(server.app.getHttpServer())
    .post('/api/v1/agent/chat')
    .set('Authorization', 'Bearer ' + token)
    .set('x-customer-id', 'FORGED')
    .send(body);
const get = async (token: string, body: object = start) =>
  (await post(token, body).expect(200)).body.data;
function publicSend() {
  const guest = randomUUID();
  return async (input: object, previous?: { threadId: string; version: number }) => {
    const proof = 'public.agent.' + guest + '.' + (Date.now() + 30000);
    const result = await request(server.app.getHttpServer())
      .post('/api/v1/agent/public/chat')
      .set(
        'X-Agent-Proof',
        proof + '.' + createHmac('sha256', server.key).update(proof).digest('hex'),
      )
      .send({
        ...input,
        requestId: randomUUID(),
        threadId: previous?.threadId,
        version: previous?.version,
      })
      .expect(200);
    return result.body.data;
  };
}
test('P06 ORD-02/03 concurrent START reserves one list, empty customer has no choices', async () => {
  const { x, y, orders, counters } = server;
  const execute = orders.execute.bind(orders);
  let signal!: () => void, release!: () => void;
  const entered = new Promise<void>((resolve) => (signal = resolve));
  const resume = new Promise<void>((resolve) => (release = resolve));
  jest.spyOn(orders, 'execute').mockImplementationOnce(async (input) => {
    signal();
    await resume;
    return execute(input);
  });
  const first = get(x.token);
  await entered;
  try {
    const busy = await post(x.token).expect(202);
    expect(busy.body.data).toEqual({ kind: 'processing', requestId: start.requestId });
    await post(x.token, { ...start, message: 'Xem đơn hàng' }).expect(409);
  } finally {
    release();
  }
  const original = await first;
  expect(await get(x.token)).toEqual(original);
  expect(original.orders).toHaveLength(5);
  expect(counters.list).toBe(1);
  await env.db.order.updateMany({
    where: { customerId: y.customerId },
    data: { customerId: x.customerId },
  });
  expect((await get(y.token)).orders).toEqual([]);
  expect(counters.list).toBe(2);
});
test('P06 ORD-06 revocation committed while cleanup unavailable drains before Y reads', async () => {
  const { x, y, second, faults } = server;
  for (const actor of [x, y, second]) await get(actor.token);
  const state = () =>
    Promise.all([x, y, second].map((a) => env.redis.exists([a.binding, a.binding + ':box'])));
  faults.redis = true;
  await expect(server.revoke(x)).rejects.toThrow();
  expect((await env.db.userSession.findUniqueOrThrow({ where: { id: x.sid } })).isRevoked).toBe(
    true,
  );
  expect(await state()).toEqual([2, 2, 2]);
  faults.redis = false;
  expect((await get(y.token)).orders).toHaveLength(2);
  expect(await state()).toEqual([0, 2, 2]);
  await post(x.token).expect(401);
  expect(server.counters.list).toBe(3);
});
test('P06 ORD-01 private controls cannot consume the pending public size', async () => {
  const send = publicSend();
  const cards = await send({ message: 'Tìm hai serum dưới 300k và so sánh' });
  const wait = await send({ message: 'Chai thứ hai ở Đà Nẵng còn không?' }, cards);
  expect(wait.field).toBe('ml');
  const own = await get(server.x.token);
  const before = { ...server.calls };
  const rejected = await send({ choiceId: own.orders[0].trackChoiceId }, wait);
  expect(rejected.kind).toBe('clarify');
  expect(server.calls).toEqual(before);
  expect(server.counters).toEqual({ list: 1, track: 0, rma: 0 });
  const denied = await send({ message: 'Đơn vừa mua của mình đổi được không?' }, rejected);
  expect(denied.action).toBe('open_help');
  expect(server.calls).toEqual(before);
  const answer = await send({ message: '30 ml nhé' }, denied);
  expect(answer).toMatchObject({ kind: 'stock', ml: 30, city: 'Đà Nẵng' });
  expect(server.calls.stock).toBe(1);
  expect(server.calls.lastVariant === server.b30).toBe(true);
});
test('P06 ORD-02/03 scoped O1 selects the actual order for both reads in three threads', async () => {
  const { x, y, tracking, rma } = server;
  const track = jest.spyOn(tracking, 'get'),
    eligible = jest.spyOn(rma, 'checkOwned');
  const a = await get(x.token);
  await env.db.order.update({
    where: { id: x.orders[1] },
    data: { createdAt: new Date(Date.now() + 12000) },
  });
  const b = await get(x.token, { ...start, requestId: 'other' }),
    c = await get(y.token);
  expect(new Set([a.threadId, b.threadId, c.threadId]).size).toBe(3);
  let n = 0;
  for (const [owner, card, index] of [
    [x, a, 0],
    [x, b, 1],
    [y, c, 0],
  ] as const) {
    const id = owner.orders[index];
    expect(card.orders[0].ref).toBe('O1');
    const t = await get(owner.token, choose(card));
    const input = {
      requestId: 'same-rma',
      threadId: t.threadId,
      version: t.version,
      choiceId: t.choices[0].returnChoiceId,
    };
    const e = await get(owner.token, input);
    expect(e.kind).toBe('eligibility');
    expect(e.items).toHaveLength(n === 0 ? 3 : 1);
    expect(e.items.some((i: { isEligible: boolean }) => i.isEligible)).toBe(n === 0);
    expect(await get(owner.token, input)).toEqual(e);
    expect(track.mock.calls[n][0] === owner.customerId && track.mock.calls[n][1] === id).toBe(true);
    expect(eligible.mock.calls[n][0] === id && eligible.mock.calls[n][1] === owner.customerId).toBe(
      true,
    );
    n++;
  }
  expect(server.counters).toEqual({ list: 3, track: 3, rma: 3 });
  expect(server.audit).toMatchObject({ details: 6, matched: 6, writes: 0, unscoped: 0, faq: 0 });
});
test('P06 ORD-02/03 changed choice conflicts uniformly, reissued O1 cannot reuse a button', async () => {
  const { x, counters } = server;
  const first = await get(x.token);
  const pick = choose(first);
  const tracked = await get(x.token, pick);
  for (const choiceId of [first.orders[0].returnChoiceId, 'unknown']) {
    await post(x.token, { ...pick, choiceId }).expect(409, { code: 'REQUEST_CONFLICT' });
  }
  await env.db.order.update({
    where: { id: x.orders[1] },
    data: { createdAt: new Date(Date.now() + 12000) },
  });
  const next = await get(x.token, {
    ...start,
    threadId: first.threadId,
    version: tracked.version,
    requestId: 'replace',
  });
  expect(next.orders[0].ref).toBe('O1');
  expect(next.orders[0].status).not.toBe(first.orders[0].status);
  await post(x.token, pick).expect(404, { code: 'ORDER_UNAVAILABLE' });
  await post(x.token, { ...pick, version: next.version, requestId: 'old' }).expect(404, {
    code: 'ORDER_UNAVAILABLE',
  });
  expect(counters).toEqual({ list: 2, track: 1, rma: 0 });
  expect((await get(x.token, { ...choose(next), requestId: 'fresh' })).status).toBe(
    next.orders[0].status,
  );
  expect(counters.track).toBe(2);
});
test('P06 ORD-02/06 missing profile and unavailable authentication cannot serve cached orders', async () => {
  const { x, y, faults, counters } = server;
  const first = await get(x.token);
  faults.auth = true;
  for (const body of [start, choose(first)]) {
    const blocked = await post(x.token, body).expect(503);
    expect(blocked.headers['cache-control']).toBe('private, no-store');
    expect(JSON.stringify(blocked.body)).not.toMatch(/CANARY|orders|ChoiceId/);
  }
  faults.auth = false;
  await env.db.customer.update({ where: { id: x.customerId }, data: { userId: null } });
  await post(x.token, choose(first)).expect(403);
  await post(x.token).expect(403);
  expect(await env.redis.exists([x.binding, x.binding + ':box'])).toBe(0);
  expect(counters).toEqual({ list: 1, track: 0, rma: 0 });
  expect((await get(y.token)).orders).toHaveLength(2);
});
test('P06 ORD-02/06 loss of session between turns or while reading takes priority', async () => {
  const { x, second, y, tracking } = server;
  const a = await get(x.token),
    b = await get(second.token);
  await server.revoke(x);
  for (const input of [start, choose(a), choose(a, 'returnChoiceId')]) {
    await post(x.token, input).expect(401, { code: 'SESSION_EXPIRED' });
  }
  expect(server.counters).toMatchObject({ track: 0, rma: 0 });
  await env.db.order.update({ where: { id: x.orders[0] }, data: { customerId: y.customerId } });
  const lookup = tracking.get.bind(tracking);
  jest.spyOn(tracking, 'get').mockImplementationOnce(async (c, id) => {
    await env.db.userSession.update({
      where: { id: second.sid },
      data: { expiresAt: new Date(0) },
    });
    return lookup(c, id);
  });
  await post(second.token, choose(b)).expect(401, { code: 'SESSION_EXPIRED' });
  expect(await env.redis.exists([second.binding, second.binding + ':box'])).toBe(0);
  expect(server.audit.matched).toBe(0);
});
test('P06 ORD-06 private service to next public FAQ through SDK double and cache', async () => {
  const { x, converse } = server;
  await server.cms.seed();
  converse.enabled = true;
  const send = jest.spyOn(BedrockRuntimeClient.prototype, 'send');
  const a = await get(x.token);
  const t = await get(x.token, choose(a));
  const e = await get(x.token, {
    requestId: 'elig',
    threadId: t.threadId,
    version: t.version,
    choiceId: t.choices[0].returnChoiceId,
  });
  expect(e.kind).toBe('eligibility');
  expect(await get(x.token, choose(a))).toEqual(t);
  expect(converse.counts()).toEqual([0, 0, 0]);
  expect(send).not.toHaveBeenCalled();
  const markers = [
    x.token,
    x.sid,
    x.customerId,
    ...x.orders,
    a.threadId,
    a.orders[0].trackChoiceId,
    'CANARY',
    '0900000234',
    'track_order',
    'list_orders',
    'return_eligibility',
  ];
  const unsafe = (v: unknown) => markers.some((m) => JSON.stringify(v).includes(m));
  expect(unsafe(a)).toBe(true);
  expect(unsafe(await env.redis.get(x.binding + ':box'))).toBe(false);
  const faq = await publicSend()({ message: 'Chính sách đổi trả thế nào?' });
  expect(faq).toMatchObject({ kind: 'policy', abstain: false });
  expect(converse.counts()).toEqual([2, 2, 2]);
  const payloads = send.mock.calls.map(([command]) => command.input);
  expect(payloads).toHaveLength(2);
  expect(unsafe([faq, payloads])).toBe(false);
  expect(payloads[1]).not.toHaveProperty('toolConfig');
  let entries = 0;
  for await (const keys of env.redis.scanIterator({ MATCH: env.prefix + '*' })) {
    for (const key of keys) {
      entries++;
      expect(unsafe(await env.redis.get(key))).toBe(false);
    }
  }
  expect(entries).toBeGreaterThan(0);
});
test('ORD-01/02 both routes in one guarded app, no writes', async () => {
  const { x, y, counters, key } = server;
  const before = await server.snapshot();
  for (const token of ['', 'bogus']) await post(token).expect(401);
  await post(server.staff.token).expect(403);
  for (const field of ['tool', 'orderId', 'customerId', 'role', 'url'])
    await post(x.token, { ...start, [field]: 'bad' }).expect(400);
  for (const message of ['Hủy đơn', 'hoàn tiền', 'gửi yêu cầu trả hàng', 'xem đơn rồi hủy đơn']) {
    expect((await get(x.token, { message, requestId: randomUUID() })).kind).toBe('decline');
  }
  const proof = 'public.agent.guest.' + (Date.now() + 30000);
  await request(server.app.getHttpServer())
    .post('/api/v1/agent/chat')
    .set('X-Agent-Proof', proof + '.' + createHmac('sha256', key).update(proof).digest('hex'))
    .send(start)
    .expect(401);
  for (const message of [
    'Mở trang tra đơn',
    'Đơn vừa mua của mình đổi được không?',
    'Xem đơn hàng',
  ]) {
    const response = await request(server.app.getHttpServer())
      .post('/api/v1/agent/public/chat')
      .set('Authorization', 'Bearer ' + x.token)
      .set('X-Agent-Proof', proof + '.' + createHmac('sha256', key).update(proof).digest('hex'))
      .send({ requestId: randomUUID(), message })
      .expect(200);
    if (message.startsWith('Mở')) expect(response.body.data.action).toBe('open_order_tracking');
  }
  expect(counters).toMatchObject({ list: 0, track: 0, rma: 0 });
  expect(server.audit).toMatchObject({ lists: 0, details: 0, writes: 0 });
  const a = await get(x.token),
    b = await get(y.token);
  expect(Date.parse(a.expiresAt)).toBe(server.jwtExpiry(x.token));
  expect(Date.parse(a.expiresAt) - Date.now()).toBeLessThanOrEqual(600000);
  expect(a.orders.map((o: any) => o.ref)).toEqual(['O1', 'O2', 'O3', 'O4', 'O5']);
  expect(b.orders).toHaveLength(2);
  expect(a.orders[0].status).toBe('DELIVERED');
  expect(b.orders[0].status).toBe('SHIPPING');
  expect(JSON.stringify(a)).not.toMatch(/CANARY|customerId|orderNumber|payment/);
  expect(await server.snapshot()).toEqual(before);
});
test('ORD-03 cross-scope denial, stale owner, replay, CAS across workers', async () => {
  const { x, y, counters } = server;
  const a = await get(x.token),
    b = await get(y.token);
  expect(await get(x.token)).toEqual(a);
  await env.db.order.update({
    where: { id: x.orders[1] },
    data: { createdAt: new Date(Date.now() + 90000) },
  });
  const other = await get(x.token, { ...start, requestId: 'other' });
  expect(other.orders[0].status).not.toBe(a.orders[0].status);
  const pick = choose(a);
  for (const [token, body] of [
    [y.token, pick],
    [server.second.token, pick],
    [x.token, { ...pick, threadId: other.threadId }],
    [x.token, { ...pick, choiceId: 'bad' }],
  ] as const) {
    await post(token, body).expect(404, { code: 'ORDER_UNAVAILABLE' });
  }
  expect(counters.track).toBe(0);
  const hold = server.hold();
  const p = get(x.token, pick);
  await hold.entered;
  const busy = await post(x.token, pick).expect(202);
  expect(busy.body.data).toEqual({ kind: 'processing', requestId: pick.requestId });
  expect(busy.headers['cache-control']).toBe('private, no-store');
  await post(x.token, { ...pick, requestId: 'race' }).expect(409);
  hold.release();
  const r = await p;
  expect(r.status).toBe('DELIVERED');
  expect(await get(x.token, pick)).toEqual(r);
  expect(counters.track).toBe(1);
  expect((await get(y.token, choose(b))).status).toBe('SHIPPING');
  await env.db.order.update({ where: { id: x.orders[0] }, data: { customerId: y.customerId } });
  await post(x.token, pick).expect(404, { code: 'ORDER_UNAVAILABLE' });
  await post(x.token).expect(404);
  expect(counters.track).toBe(2);
});
test('ORD-03 both tools deny a newly foreign order and reveal no distinguishing headers', async () => {
  const { x, y } = server;
  const list = await get(x.token);
  const other = await get(x.token, { ...start, requestId: 'other' });
  const bad = await post(x.token, { ...choose(list), choiceId: 'unknown' }).expect(404);
  await env.db.order.update({ where: { id: x.orders[0] }, data: { customerId: y.customerId } });
  const headers = (r: typeof bad) =>
    Object.keys(r.headers)
      .filter((k) => k !== 'date' && k !== 'x-correlation-id')
      .sort()
      .map((k) => [k, r.headers[k]]);
  for (const pick of [choose(list), choose(other, 'returnChoiceId')]) {
    const denied = await post(x.token, pick).expect(404, { code: 'ORDER_UNAVAILABLE' });
    expect(headers(denied)).toEqual(headers(bad));
  }
  expect(server.counters).toMatchObject({ track: 1, rma: 1 });
  expect(server.audit).toMatchObject({ details: 2, matched: 0, unscoped: 0, writes: 0 });
});
test('ORD-04/05 projections from real services, no mutation', async () => {
  const { x, counters } = server;
  const before = await server.snapshot();
  const a = await get(x.token);
  const t = await get(x.token, choose(a));
  expect(t.shipments.map((s: any) => s.status)).toEqual(['DELIVERED', 'IN_TRANSIT']);
  expect(t.shipments[0].events[0].occurredAt).toBe(server.delivery.toISOString());
  expect(t.shipments[1].deliveredAt).toBeNull();
  const e = await get(x.token, {
    threadId: t.threadId,
    version: t.version,
    choiceId: t.choices[0].returnChoiceId,
    requestId: 'return',
  });
  expect(e.items).toHaveLength(3);
  expect(e.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        isEligible: true,
        availableReturnQuantity: 2,
        allowedRules: [expect.objectContaining({ reasonCode: 'CHANGE_OF_MIND' })],
      }),
      expect.objectContaining({ ineligibleReason: 'RETURN_WINDOW_EXPIRED' }),
      expect.objectContaining({ ineligibleReason: 'DUPLICATE_RMA_PENDING' }),
    ]),
  );
  expect(JSON.stringify([t, e])).not.toMatch(/CANARY|unitPrice|sku|trackingUrl|orderId/);
  expect(counters).toMatchObject({ list: 1, track: 1, rma: 1 });
  expect(server.audit).toMatchObject({ details: 2, matched: 2, unscoped: 0, writes: 0, faq: 0 });
  expect(server.audit.owners).toBeGreaterThan(0);
  expect(server.converse.counts()).toEqual([0, 0, 0]);
  expect(server.audit.auth).toBeGreaterThan(0);
  expect(await server.snapshot()).toEqual(before);
  await env.db.order.update({ where: { id: x.orders[0] }, data: { status: 'COMPLETED' } });
  const changed = await server.snapshot();
  expect((await get(x.token, choose(a))).status).toBe(t.status);
  const fresh = await get(x.token, {
    threadId: e.threadId,
    version: e.version,
    choiceId: e.choices[0].trackChoiceId,
    requestId: 'fresh',
  });
  expect(fresh.status).toBe('COMPLETED');
  expect(counters.track).toBe(2);
  expect(await server.snapshot()).toEqual(changed);
});
test('P06 ORD-05 replay preserves quantity but a fresh evaluation sees changed returns', async () => {
  const { x, counters } = server;
  const initial = choose(await get(x.token), 'returnChoiceId');
  const result = await get(x.token, initial);
  const eligible = (card: typeof result) =>
    card.items
      .filter((item: { isEligible: boolean }) => item.isEligible)
      .map((item: { availableReturnQuantity: number }) => item.availableReturnQuantity);
  expect(eligible(result)).toEqual([2]);
  const claim = await env.db.returnOrder.findFirstOrThrow({
    where: { orderId: x.orders[0], customerId: x.customerId },
    include: { items: true },
  });
  const line = claim.items.find((item) => item.productVariantId === server.b30)!;
  await env.db.returnOrderItem.update({ where: { id: line.id }, data: { quantity: 2 } });
  expect(await get(x.token, initial)).toEqual(result);
  expect(counters.rma).toBe(1);
  const fresh = await get(x.token, {
    threadId: result.threadId,
    version: result.version,
    choiceId: result.choices[0].returnChoiceId,
    requestId: 'next-evaluation',
  });
  expect(eligible(fresh)).toEqual([1]);
  expect(Date.parse(fresh.checkedAt)).toBeGreaterThan(Date.parse(result.checkedAt));
  expect(counters.rma).toBe(2);
  expect(server.audit).toMatchObject({ writes: 0, faq: 0, unscoped: 0 });
});
test('ORD-03 lost ownership during tracking blocks a duplicate in progress', async () => {
  const { x, y } = server;
  const pick = choose(await get(x.token));
  const hold = server.hold();
  const original = post(x.token, pick).then((r) => r.status);
  await hold.entered;
  await env.db.order.update({ where: { id: x.orders[0] }, data: { customerId: y.customerId } });
  const duplicate = await post(x.token, pick);
  hold.release();
  expect(await original).toBe(404);
  expect(duplicate.status).toBe(404);
  expect(duplicate.body).toEqual({ code: 'ORDER_UNAVAILABLE' });
  expect(server.counters.track).toBe(1);
});
test('ORD-03 owner changed after save before initial delivery and replay', async () => {
  const { x, y, checkpoints } = server;
  let duplicateStatus = 0;
  checkpoints.afterCommit = async () => {
    checkpoints.afterCommit = async () => {
      await env.db.order.update({ where: { id: x.orders[3] }, data: { customerId: y.customerId } });
      duplicateStatus = (await post(x.token)).status;
    };
  };
  await post(x.token).expect(404, { code: 'ORDER_UNAVAILABLE' });
  expect(duplicateStatus).toBe(404);
  expect(server.counters.list).toBe(1);
});
test('ORD-06 committed revocation cleans idle receipts without another HTTP call', async () => {
  const { x, y, second, sessions } = server;
  for (const a of [x, y, second]) await get(a.token);
  const state = () =>
    Promise.all([x, y, second].map((a) => env.redis.exists([a.binding, a.binding + ':box'])));
  expect(await state()).toEqual([2, 2, 2]);
  await sessions.revokeAllByUserIdExcept(x.user.id, second.sid);
  expect(await state()).toEqual([0, 2, 2]);
  expect(await sessions.consume(second.sid, x.user.id, 'invalid')).toBe(false);
  expect(await state()).toEqual([0, 2, 2]);
  expect(await sessions.consume(second.sid, x.user.id, second.refreshToken)).toBe(true);
  expect(await state()).toEqual([0, 2, 0]);
  await sessions.revokeAllByUserId(y.user.id);
  expect(await state()).toEqual([0, 0, 0]);
});
test('ORD-02/06 changed role before lookup and revoke after commit', async () => {
  const { x, y, checkpoints, counters } = server;
  checkpoints.beforeRead = async () => {
    await env.db.user.update({ where: { id: x.user.id }, data: { roleId: 1 } });
  };
  await post(x.token).expect(403);
  expect(counters.list).toBe(0);
  delete checkpoints.beforeRead;
  let commits = 0;
  checkpoints.afterCommit = async () => {
    commits++;
    server.checkpoints.afterCommit = () => server.revoke(y);
  };
  await post(y.token).expect(401);
  expect(commits).toBe(1);
  expect(counters.list).toBe(1);
  expect(await env.redis.exists(y.binding + ':box')).toBe(0);
});
test('ORD-06 revoked before guard and while held', async () => {
  const { x, y } = server;
  const a = await get(x.token);
  await get(x.token, { ...start, requestId: 'thread2' });
  await get(y.token);
  await get(server.second.token);
  const hold = server.hold();
  const p = post(x.token, choose(a)).then((r) => r.status);
  await hold.entered;
  await server.revoke(x);
  expect(await env.redis.exists(x.binding + ':box')).toBe(0);
  hold.release();
  expect(await p).toBe(401);
  await post(x.token).expect(401);
  expect(await env.redis.exists(x.binding + ':box')).toBe(0);
  expect(await env.redis.exists(y.binding + ':box')).toBe(1);
  expect(await env.redis.exists(server.second.binding + ':box')).toBe(1);
});
test('ORD-06 guard rejects committed direct revocation and removes idle state', async () => {
  const { x } = server;
  await get(x.token);
  await env.db.userSession.update({ where: { id: x.sid }, data: { isRevoked: true } });
  await post(x.token).expect(401);
  expect(await env.redis.exists([x.binding, x.binding + ':box'])).toBe(0);
});
test('ORD-01/06 disable in flight, recover from a store outage without old receipts', async () => {
  const { x, y } = server;
  const a = await get(x.token);
  await get(y.token);
  const hold = server.hold();
  const p = post(x.token, choose(a)).then((r) => r.status);
  await hold.entered;
  await server.disable();
  hold.release();
  expect(await p).toBe(503);
  await post(x.token).expect(503);
  server.faults.enabled = true;
  expect(await env.redis.exists(x.binding + ':box')).toBe(0);
  expect(await env.redis.exists(y.binding + ':box')).toBe(0);
  const b = await get(y.token);
  server.faults.redis = true;
  await post(y.token, choose(b)).expect(503);
  server.faults.redis = false;
  await post(y.token, choose(b)).expect(404);
  expect(server.counters.track).toBe(1);
});
test('ORD-06 private errors, no-store before guard, no cache or SDK escape', async () => {
  const { x } = server;
  const logs = jest.spyOn(console, 'error').mockImplementation(() => {});
  const marker = 'ORDER_CANARY';
  const bad = await request(server.app.getHttpServer())
    .post('/api/v1/agent/chat?x=' + marker)
    .set('x-request-id', marker)
    .send(start)
    .expect(401);
  expect(bad.headers['cache-control']).toBe('private, no-store');
  expect(JSON.stringify([bad.body, bad.headers])).not.toContain(marker);
  server.converse.enabled = true;
  const a = await get(x.token);
  const box = await env.redis.get(x.binding + ':box');
  expect(box).toBeTruthy();
  expect(box).not.toContain(x.orders[0]);
  expect(box).not.toContain(a.orders[0].trackChoiceId);
  server.faults.redis = true;
  await post(x.token).expect(503);
  server.faults.redis = false;
  server.faults.enabled = false;
  await post(x.token).expect(503);
  expect(server.converse.counts()).toEqual([0, 0, 0]);
  expect(JSON.stringify(logs.mock.calls)).not.toMatch(/CANARY|0900000234|Bearer /);
});
