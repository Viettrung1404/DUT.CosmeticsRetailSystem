import request from 'supertest';
import { AddToCartUseCase } from '@modules/cart/application/use-cases/add-to-cart.use-case';
import { CreateOrderUseCase } from '@modules/orders/application/use-cases/create-order.use-case';
import { PaymentsService } from '@modules/payments/application/services/payments.service';
import { createHash, randomUUID } from 'crypto';
import { wishHarness } from './wishlist-harness';
jest.setTimeout(90000);
let h: Awaited<ReturnType<typeof wishHarness>>;
beforeAll(async () => {
  h = await wishHarness();
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => h.reset());
async function expectDecision(draft: { draftId: string; threadId: string }, state: string) {
  const {
    db,
    server: {
      x,
      sample: { b },
    },
  } = h;
  const row = await db.agentWishDraft.findUniqueOrThrow({
    where: { id: draft.draftId },
    include: { owner: true },
  });
  expect(row).toMatchObject({
    state,
    productId: b.id,
    desired: true,
    thread: draft.threadId,
    owner: { userId: x.user.id, customerId: x.customerId, thread: draft.threadId },
  });
  expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(300000);
  const saved = state === 'CONFIRMED';
  const receipts = await db.commandReceipt.findMany();
  expect(receipts).toHaveLength(Number(saved));
  expect(await db.wishlist.findMany({ select: { customerId: true, productId: true } })).toEqual(
    saved ? [{ customerId: x.customerId, productId: b.id }] : [],
  );
  expect(await db.$queryRaw`SELECT count(*)::int AS n FROM wish_decisions`).toEqual([
    { n: Number(saved) },
  ]);
  if (saved) {
    expect(receipts[0]).toMatchObject({
      id: row.receiptId,
      userId: x.user.id,
      operation: 'WISHLIST',
      idempotencyKey: 'agent:' + draft.draftId,
      requestHash: createHash('sha256')
        .update(JSON.stringify({ desired: true, productId: b.id }))
        .digest('hex'),
      result: { productId: b.id, isWishlisted: true },
    });
  } else expect(row.receiptId).toBeNull();
  expect(row.endedAt === null).toBe(state === 'PENDING');
  expect(await h.counts()).toEqual({
    added: Number(saved),
    removed: 0,
    updated: 0,
    receipts: Number(saved),
    extra: 0,
    transactions: Number(saved),
  });
  return { row, receipts };
}

test('WISH-01 displayed product, OK, duplicate, buttons, no model', async () => {
  const { start, draft, source } = await h.preview();
  expect(draft).toMatchObject({ kind: 'draft_wishlist', displayName: 'Serum B' });
  await expectDecision(draft, 'PENDING');
  expect(Date.parse(draft.expiresAt)).toBe(h.time() + 300000);
  expect(await h.chat(start, 'Lưu sản phẩm thứ hai', 'pick')).toEqual(draft);
  await h.chat(start, 'Lưu sản phẩm thứ nhất', 'pick', 409);
  for (const text of ['OK', 'xác nhận'])
    expect((await h.chat(await h.latest(), text)).kind).toBe('clarify');
  expect(await h.counts()).toMatchObject({ added: 0, receipts: 0, extra: 0 });
  expect(h.calls.change).toBe(0);
  expect((await h.button('cancel', draft)).kind).toBe('cancelled');
  await h.button('confirm', draft, 409);
  expect(h.sdk()).toEqual(source);
});
test('WISH-03 supersede, replay, cancel, thread switch', async () => {
  const { draft, start } = await h.preview();
  const next = await h.chat(draft, 'Lưu sản phẩm thứ nhất');
  expect(next.displayName).toBe('Serum A');
  await h.button('confirm', draft, 409);
  await h.chat(start, 'Lưu sản phẩm thứ hai', 'pick', 409);
  const cancelled = await h.button('cancel', next);
  expect(await h.button('cancel', next)).toEqual(cancelled);
  await h.button('confirm', next, 409);
  await h.preview();
  await h.button('cancel', next, 404);
  expect(h.calls.change).toBe(0);
});
test.each([299999, 300000, 300001])('WISH-03 boundary %i', async (ms) => {
  const { draft } = await h.preview();
  h.advance(ms);
  await h.button('confirm', draft, ms < 300000 ? 200 : 410);
  expect((await h.counts()).added).toBe(ms < 300000 ? 1 : 0);
});
test('WISH-02 wrong customer/session/DTO and stopped sale', async () => {
  const { draft } = await h.preview();
  for (const action of ['confirm', 'cancel'] as const) {
    for (const person of [h.server.y, h.server.second]) await h.button(action, draft, 404, person);
    await h.button(action, { draftId: randomUUID() }, 404);
    await h.raw(action, { draftId: draft.draftId, userId: 'x' }, 400);
  }
  await h.active(false);
  await h.button('confirm', draft, 409);
  await h.active(true);
  await h.button('confirm', draft, 409);
  expect(h.calls.change).toBe(0);
});
test('WISH-04 committed result is historical after native removal and expiry', async () => {
  const { draft } = await h.preview();
  const receipt = await h.button('confirm', draft);
  expect(await h.counts()).toMatchObject({
    added: 1,
    updated: 0,
    removed: 0,
    receipts: 1,
    extra: 0,
    transactions: 1,
  });
  await h.remove();
  h.advance(300000);
  expect(await h.button('confirm', draft)).toEqual(receipt);
  expect(h.calls.change).toBe(1);
  expect((await h.counts()).added).toBe(1);
});
test('WISH-05 Nest workers have separate servers and database connections', () => {
  expect(h.server.other?.app).toBeDefined();
  expect(h.server.other?.app).not.toBe(h.server.app);
  expect(new Set(h.native.pids).size).toBe(3);
});
async function race(first: () => Promise<any>, second: () => Promise<any>, during?: () => void) {
  let enter!: () => void, release!: () => void;
  const locked = new Promise<void>((r) => (enter = r)),
    wait = new Promise<void>((r) => (release = r));
  h.hooks.set('locked', async () => {
    enter();
    await wait;
  });
  const a = first();
  await Promise.race([
    locked,
    a.then(() => {
      throw Error('missing lock');
    }),
  ]);
  const b = second();
  try {
    const [p, q] = h.native.pids;
    const until = Date.now() + 3000;
    let blocked = false;
    do {
      const [row] = await h.db.$queryRaw<
        { ok: boolean }[]
      >`SELECT ${p}::int=ANY(pg_blocking_pids(${q}::int)) OR ${q}::int=ANY(pg_blocking_pids(${p}::int)) AS ok`;
      blocked = row.ok;
    } while (!blocked && Date.now() < until);
    expect(blocked).toBe(true);
    during?.();
  } finally {
    release();
  }
  return Promise.all([a, b]);
}
test.each(['confirm', 'cancel', 'double', 'rollback', 'replace', 'after'] as const)(
  'WISH-04/05 two locked workers %s',
  async (order) => {
    const { draft, source } = await h.preview();
    const confirm = (code = 200) => h.button('confirm', draft, code);
    const cancel = (code = 200) => h.button('cancel', draft, code);
    const replace = () => h.chat(draft, 'Lưu sản phẩm thứ nhất');
    if (order === 'double') {
      const [a, b] = await race(
        () => confirm(),
        () => confirm(),
      );
      expect(a).toEqual(b);
    } else if (order === 'cancel')
      await race(
        () => cancel(),
        () => confirm(409),
      );
    else if (order === 'confirm')
      await race(
        () => confirm(),
        () => cancel(409),
      );
    else if (order === 'replace') await race(replace, () => confirm(409));
    else if (order === 'after') await race(() => confirm(), replace);
    else {
      h.hooks.set('afterWrite', async () => {
        throw Error('rollback');
      });
      await race(
        () => confirm(503),
        () => cancel(),
      );
      await confirm(409);
    }
    const saved = Number(['confirm', 'double', 'after'].includes(order));
    const decision = await expectDecision(
      draft,
      saved ? 'CONFIRMED' : order === 'replace' ? 'SUPERSEDED' : 'CANCELLED',
    );
    if (saved) expect((await confirm()).confirmedAt).toBe(decision.row.endedAt?.toISOString());
    else await confirm(409);
    expect(await expectDecision(draft, decision.row.state)).toEqual(decision);
    expect(h.calls.change).toBe(order === 'rollback' ? 1 : saved);
    expect(h.calls.work).toBe(h.calls.change);
    expect(await h.counts()).toMatchObject({
      added: saved,
      removed: 0,
      updated: 0,
      receipts: saved,
      extra: 0,
    });
    if (saved)
      expect(await h.db.wishlist.findMany()).toMatchObject([
        { productId: h.server.sample.b.id, customerId: h.server.x.customerId },
      ]);
    if (saved) {
      const rows = await h.db.$queryRaw<
        { pid: number; xid: bigint }[]
      >`SELECT pid,xid FROM wish_audit UNION SELECT pid,xid FROM wish_decisions`;
      expect(rows).toHaveLength(1);
      expect(await h.db.$queryRaw`SELECT count(*)::int AS n FROM wish_decisions`).toEqual([
        { n: 1 },
      ]);
      const [receipt] = await h.db.commandReceipt.findMany();
      expect(receipt).toMatchObject({
        operation: 'WISHLIST',
        idempotencyKey: 'agent:' + draft.draftId,
        userId: h.server.x.user.id,
        result: { productId: h.server.sample.b.id, isWishlisted: true },
      });
    }
    expect(h.sdk()).toEqual(source);
  },
);
test('WISH-03 wait until deadline and expire after work', async () => {
  const { draft } = await h.preview();
  h.hooks.set('afterWrite', async () => h.advance(300000));
  await race(
    () => h.button('confirm', draft, 410),
    () => h.button('cancel', draft, 410),
  );
  expect(h.calls.work).toBe(1);
  expect(await h.counts()).toMatchObject({ added: 0, receipts: 0 });
});
test.each(['sale', 'beforeWrite', 'afterWrite', 'beforeCommit', 'committed', 'cancel'] as const)(
  'WISH-06 lost result at %s',
  async (phase) => {
    const { draft, source } = await h.preview();
    const action = phase === 'cancel' ? 'cancel' : 'confirm';
    h.hooks.set(phase === 'cancel' ? 'committed' : phase, async () => {
      throw Error('CANARY');
    });
    await h.button(action, draft, 503);
    const row = await h.db.agentWishDraft.findUniqueOrThrow({ where: { id: draft.draftId } });
    expect(row.state).toBe(
      phase === 'committed' ? 'CONFIRMED' : phase === 'cancel' ? 'CANCELLED' : 'PENDING',
    );
    expect((await h.counts()).added).toBe(Number(phase === 'committed'));
    const result = await h.button(action, draft);
    if (row.endedAt)
      expect(result.confirmedAt ?? result.cancelledAt).toBe(row.endedAt.toISOString());
    const saved = Number(action === 'confirm');
    expect(await h.counts()).toMatchObject({ added: saved, receipts: saved, removed: 0, extra: 0 });
    expect(h.calls.work).toBe(saved + Number(['afterWrite', 'beforeCommit'].includes(phase)));
    expect(h.sdk()).toEqual(source);
  },
);
test('WISH-02/06 redis disruption, product source outage still permits cancel', async () => {
  const { draft } = await h.preview();
  h.faults.redis = true;
  await h.button('confirm', draft, 503);
  h.faults.redis = false;
  h.hooks.set('sale', async () => {
    throw Error('unavailable');
  });
  await h.button('confirm', draft, 503);
  await h.button('cancel', draft);
  expect(h.calls.change).toBe(0);
});
test('WISH-04 pending key occupied on both buttons', async () => {
  const { draft } = await h.preview();
  await h.native.db.transaction(async (tx) => {
    await tx.commandReceipt.create({
      data: {
        operation: 'WISHLIST',
        userId: h.server.x.user.id,
        idempotencyKey: 'agent:' + draft.draftId,
        requestHash: 'wrong',
        result: {},
      },
    });
  });
  for (const action of ['confirm', 'cancel'] as const)
    expect(await h.button(action, draft, 409)).toEqual({ code: 'KEY_CONFLICT' });
  expect(h.calls.work).toBe(0);
});
test('WISH-04 no-op then corrupt receipt', async () => {
  const { draft } = await h.preview();
  await h.db.wishlist.create({
    data: { customerId: h.server.x.customerId, productId: h.server.sample.b.id },
  });
  await h.db.$executeRawUnsafe('TRUNCATE wish_audit');
  await h.button('confirm', draft);
  expect(await h.counts()).toMatchObject({ added: 0, updated: 0, removed: 0, receipts: 1 });
  await h.db.commandReceipt.deleteMany();
  await h.button('confirm', draft, 503);
  expect(h.calls.change).toBe(1);
});
test('WISH-01 stale opening, changed display and D03/D04', async () => {
  const { cards, draft } = await h.preview();
  const wait = await h.search('Chai thứ hai ở Đà Nẵng còn không?', cards);
  expect(wait.field).toBe('ml');
  await h.chat(wait, 'Mở lưu yêu thích', 'invalid', 409);
  await h.button('confirm', draft, 409);
  const r = await h.search('30 ml nhé', wait);
  expect(r).toMatchObject({
    name: 'Serum B',
    ml: 30,
    status: 'in_stock',
    city: 'Đà Nẵng',
    choices: [],
  });
  expect(h.server.calls.lastVariant).toBe(h.server.b30);
  expect(h.server.calls.stock).toBe(1);
  expect(h.calls.change).toBe(0);
});
test('WISH-01 parallel opening and two competing picks', async () => {
  const cards = await h.search();
  const open = () => h.chat(cards, 'Mở lưu yêu thích', 'open');
  const [a, b] = await race(open, open);
  expect(a).toEqual(b);
  const [draft] = await race(
    () => h.chat(a, 'Lưu sản phẩm thứ hai'),
    () => h.chat(b, 'Lưu sản phẩm thứ nhất', 'other', 409),
  );
  await h.preview();
  await h.chat(cards, 'Mở lưu yêu thích', 'open', 409);
  await h.button('confirm', draft, 404);
  expect(h.calls.work).toBe(0);
});
test('WISH-06 disabled during write and disabled on entry, no resurrection', async () => {
  const { draft } = await h.preview();
  h.hooks.set('afterWrite', async () => {
    h.faults.enabled = false;
  });
  await h.button('confirm', draft, 503);
  await h.button('cancel', draft, 503);
  await h.workers[0].disable();
  h.faults.enabled = true;
  await h.button('confirm', draft, 404);
  expect((await h.counts()).receipts).toBe(0);
});
test('WISH-06 positive fake SDK control', async () => {
  await h.server.cms.seed();
  h.server.converse.enabled = true;
  const pause = h.server.policy.hold('rank');
  const question = h.search('Chính sách đổi trả thế nào?');
  await pause.entered;
  try {
    expect(h.server.converse.counts()).toEqual([1, 1, 1]);
  } finally {
    pause.release();
  }
  await question;
  expect(h.server.converse.counts()).toEqual([2, 2, 2]);
});
test.each(['afterInsert', 'afterWrite', 'beforeCommit', 'committed'])(
  'WISH-06 stop disposable process at %s',
  async (phase) => {
    const { draft } = await h.preview();
    const cut = await h.crash(draft.draftId, phase);
    expect(cut.work).toBe(1);
    const committed = phase === 'committed';
    const [record] = await h.db.agentWishDraft.findMany();
    expect(record.state).toBe(committed ? 'CONFIRMED' : 'PENDING');
    expect(await h.counts()).toMatchObject({
      added: Number(committed),
      receipts: Number(committed),
      extra: 0,
    });
    const beforeRetry = await expectDecision(draft, record.state);
    const saved = await h.button('confirm', draft);
    const afterRetry = await expectDecision(draft, 'CONFIRMED');
    if (committed) expect(afterRetry).toEqual(beforeRetry);
    if (committed) expect(saved.confirmedAt).toBe(record.endedAt?.toISOString());
    expect(h.calls.work).toBe(Number(!committed));
    expect(await h.counts()).toMatchObject({ added: 1, receipts: 1, transactions: 1 });
  },
);
test('WISH-01 A and C in four rows keep the second distinct product', async () => {
  const [a, c] = await Promise.all(
    ['A', 'C'].map((name) => h.db.product.findFirstOrThrow({ where: { name: 'Serum ' + name } })),
  );
  const ids: string[] = [];
  try {
    for (const p of [a, c]) {
      const v = await h.db.productVariant.create({
        data: {
          productId: p.id,
          sku: randomUUID(),
          price: 210000,
          costPrice: 10000,
          option1Value: '15 ml',
        },
      });
      ids.push(v.id);
    }
    const cards = await h.search('Tìm ba serum tối đa 300k');
    const compare = await h.search('So sánh thứ nhất và thứ ba', cards);
    expect(compare.rows.map((r: any) => r.name)).toEqual([
      'Serum A',
      'Serum C',
      'Serum A',
      'Serum C',
    ]);
    const open = await h.chat(compare, 'Mở lưu yêu thích');
    const draft = await h.chat(open, 'Lưu sản phẩm thứ hai');
    expect(draft.displayName).toBe('Serum C');
    expect(await h.db.agentWishDraft.findMany()).toMatchObject([
      { productId: c.id, ref: compare.rows[1].ref },
    ]);
  } finally {
    await h.db.productVariant.deleteMany({ where: { id: { in: ids } } });
  }
});
test.each(['category', 'name', 'brand', 'variant', 'replace'] as const)(
  'WISH-02/03 changed %s must invalidate',
  async (kind) => {
    const { draft } = await h.preview();
    const b = h.server.sample.b;
    const a = await h.db.product.findFirstOrThrow({ where: { name: 'Serum A' } });
    try {
      if (kind === 'category')
        await h.db.category.update({ where: { id: b.categoryId }, data: { isActive: false } });
      if (kind === 'name')
        await h.db.product.update({ where: { id: b.id }, data: { name: 'New' } });
      if (kind === 'brand')
        await h.db.product.update({
          where: { id: b.id },
          data: { brand: { create: { name: 'Lab', slug: randomUUID(), isActive: false } } },
        });
      if (kind === 'variant')
        await h.db.productVariant.updateMany({
          where: { productId: b.id },
          data: { isActive: false },
        });
      if (kind === 'replace') {
        await h.db.product.update({ where: { id: a.id }, data: { isActive: false } });
        await h.chat(draft, 'Lưu sản phẩm thứ nhất', 'replacement', 409);
      } else await h.button('confirm', draft, 409);
    } finally {
      await h.db.category.update({ where: { id: b.categoryId }, data: { isActive: true } });
      await h.db.product.update({ where: { id: a.id }, data: { isActive: true } });
      await h.db.product.update({ where: { id: b.id }, data: { name: b.name, brandId: null } });
      await h.db.productVariant.updateMany({
        where: { productId: b.id },
        data: { isActive: true },
      });
    }
    await h.button('confirm', draft, 409);
    expect(h.calls.change).toBe(0);
  },
);
test('WISH-02 expired web link, user session and role change', async () => {
  const { draft } = await h.preview();
  const x = h.server.x;
  const link = await h.env.redis.get(x.binding);
  await h.env.redis.del(x.binding);
  await h.button('confirm', draft, 401);
  await h.env.redis.set(x.binding, link, { expiration: { type: 'EX', value: 900 } });
  await h.db.user.update({ where: { id: x.user.id }, data: { roleId: 1 } });
  try {
    await h.button('confirm', draft, 403);
  } finally {
    await h.db.user.update({ where: { id: x.user.id }, data: { roleId: 6 } });
  }
  await h.db.userSession.update({ where: { id: x.sid }, data: { expiresAt: new Date(0) } });
  try {
    await h.button('cancel', draft, 401);
  } finally {
    await h.db.userSession.update({
      where: { id: x.sid },
      data: { expiresAt: new Date(Date.now() + 900000) },
    });
  }
  expect(h.calls.work).toBe(0);
});
test.each(['lostCommit', 'lostRollback'])(
  'WISH-06 connection loss around COMMIT %s',
  async (phase) => {
    const { draft } = await h.preview();
    const cut = await h.crash(draft.draftId, phase);
    expect(cut.work).toBe(1);
    const committed = phase === 'lostCommit';
    expect((await h.db.agentWishDraft.findFirstOrThrow()).state).toBe(
      committed ? 'CONFIRMED' : 'PENDING',
    );
    expect(await h.counts()).toMatchObject({
      added: Number(committed),
      receipts: Number(committed),
    });
    const beforeRetry = await expectDecision(draft, committed ? 'CONFIRMED' : 'PENDING');
    const answer = await h.button('confirm', draft);
    const afterRetry = await expectDecision(draft, 'CONFIRMED');
    expect(answer.confirmedAt).toBe(afterRetry.row.endedAt?.toISOString());
    if (committed) expect(afterRetry).toEqual(beforeRetry);
    expect(h.calls.work).toBe(Number(!committed));
    expect(await h.counts()).toMatchObject({ added: 1, receipts: 1, transactions: 1 });
  },
);
test('WISH-03 parked selection cannot revive after failed replacement replay', async () => {
  const { draft } = await h.preview();
  const a = await h.db.product.findFirstOrThrow({ where: { name: 'Serum A' } });
  await h.db.product.update({ where: { id: a.id }, data: { isActive: false } });
  try {
    await h.chat(draft, 'Lưu sản phẩm thứ nhất', 'stale', 409);
  } finally {
    await h.db.product.update({ where: { id: a.id }, data: { isActive: true } });
  }
  await h.chat(draft, 'Lưu sản phẩm thứ nhất', 'stale', 409);
  expect(await h.db.agentWishDraft.count({ where: { state: 'PENDING' } })).toBe(0);
});
test('WISH-05 confirm response held after commit, cancel loses', async () => {
  const { draft } = await h.preview();
  let entered!: () => void, release!: () => void;
  const seen = new Promise<void>((r) => (entered = r)),
    hold = new Promise<void>((r) => (release = r));
  h.hooks.set('committed', async () => {
    entered();
    await hold;
  });
  const first = h.button('confirm', draft);
  await seen;
  try {
    expect(await h.button('cancel', draft, 409)).toEqual({ code: 'ALREADY_CONFIRMED' });
  } finally {
    release();
  }
  expect(await first).toEqual(await h.button('confirm', draft));
  expect(h.calls.work).toBe(1);
});
test('WISH-06 missing session after commit never leaks historical result', async () => {
  const { draft } = await h.preview();
  const link = await h.env.redis.get(h.server.x.binding);
  h.hooks.set('committed', async () => {
    await h.env.redis.del(h.server.x.binding);
  });
  try {
    expect(await h.button('confirm', draft, 401)).toEqual({ code: 'SESSION_EXPIRED' });
    expect(await h.counts()).toMatchObject({ added: 1, receipts: 1 });
    await h.button('confirm', draft, 401);
  } finally {
    await h.env.redis.set(h.server.x.binding, link, { expiration: { type: 'EX', value: 900 } });
  }
});
test('WISH-04 matching native receipt is never claimed by the draft', async () => {
  const { draft } = await h.preview();
  const { measuredWriter } = await import('./wishlist-lab');
  const writes = { change: 0, work: 0 };
  await measuredWriter(h.native.peer, writes).change(
    h.server.x.user.id,
    'agent:' + draft.draftId,
    h.server.sample.b.id,
    true,
  );
  const prior = await h.db.commandReceipt.findMany();
  for (const action of ['confirm', 'cancel'] as const) await h.button(action, draft, 409);
  expect(writes).toEqual({ change: 1, work: 1 });
  expect(h.calls.change).toBe(0);
  expect(await h.db.commandReceipt.findMany()).toEqual(prior);
});
test.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])('WISH-06 order %s wishlist %s', async (orders, wish) => {
  h.server.faults.enabled = orders;
  h.faults.enabled = wish;
  const { x } = h.server;
  const send = (path: string, input: object) =>
    request(h.server.app.getHttpServer())
      .post('/api/v1/agent/' + path)
      .set('Authorization', 'Bearer ' + x.token)
      .send(input);
  try {
    const ord = await send('chat', {
      requestId: randomUUID(),
      message: 'Xem đơn hàng của tôi',
    }).expect(orders ? 200 : 503);
    const cards = await h.search();
    const open = await h.chat(cards, 'Mở lưu yêu thích', randomUUID(), wish ? 200 : 503);
    if (wish) {
      const draft = await h.chat(open, 'Lưu sản phẩm thứ hai');
      await h.button('cancel', draft);
    } else {
      for (const action of ['confirm', 'cancel'] as const)
        await h.button(action, { draftId: randomUUID() }, 503);
    }
    if (orders) {
      const { threadId, version, orders: items } = ord.body.data;
      const response = await send('chat', {
        threadId,
        version,
        requestId: randomUUID(),
        choiceId: items[0].trackChoiceId,
      }).expect(200);
      expect(response.body.data.kind).toBe('tracking');
    }
    expect(h.calls.work).toBe(0);
  } finally {
    h.server.faults.enabled = true;
  }
});
test('WISH-06 calibrate side effect counters then exercise the real buttons', async () => {
  const { db } = h,
    userId = h.server.x.user.id;
  const blocked = () => {
    throw Error('unexpected side effect');
  };
  const guards = [
    jest.spyOn(AddToCartUseCase.prototype, 'execute').mockImplementation(blocked),
    jest.spyOn(CreateOrderUseCase.prototype, 'execute').mockImplementation(blocked),
    jest.spyOn(PaymentsService.prototype, 'create').mockImplementation(blocked),
  ];
  try {
    expect(() => AddToCartUseCase.prototype.execute({} as never)).toThrow('unexpected side effect');
    expect(() => CreateOrderUseCase.prototype.execute({} as never)).toThrow(
      'unexpected side effect',
    );
    expect(() => Reflect.apply(PaymentsService.prototype.create, null, [])).toThrow(
      'unexpected side effect',
    );
    for (const spy of guards) {
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockClear();
    }
    await db.notification.create({ data: { userId, title: 'Lab', message: 'Test', type: 'TEST' } });
    await db.emailOutbox.create({
      data: {
        userId,
        eventKey: randomUUID(),
        recipient: 'test@example.test',
        subject: 'Lab',
        text: 'Test',
      },
    });
    await db.outboxEvent.create({
      data: { aggregateType: 'lab', aggregateId: 'test', eventType: 'test', payload: {} },
    });
    await db.userBehaviorEvent.create({
      data: { anonymousId: randomUUID(), eventType: 'ADD_TO_WISHLIST' },
    });
    expect((await h.counts()).extra).toBe(4);
    await h.reset();
    const snapshot = await h.server.snapshot();
    const { draft } = await h.preview();
    await h.button('confirm', draft);
    await h.button('confirm', draft);
    await h.button('cancel', draft, 409);
    expect(await h.server.snapshot()).toEqual(snapshot);
    expect(await h.counts()).toMatchObject({ added: 1, receipts: 1, extra: 0 });
    for (const spy of guards) expect(spy).not.toHaveBeenCalled();
  } finally {
    jest.restoreAllMocks();
  }
});
test('WISH-06 stopped worker cannot retry after the deadline', async () => {
  const { draft } = await h.preview();
  expect((await h.crash(draft.draftId, 'afterWrite')).work).toBe(1);
  h.advance(300000);
  await h.button('confirm', draft, 410);
  expect(h.calls.work).toBe(0);
  expect(await h.counts()).toMatchObject({ added: 0, receipts: 0 });
});
test('WISH-02 revoke clears scope', async () => {
  const { draft } = await h.preview();
  const { x } = h.server;
  try {
    await h.server.revoke(x);
    await h.button('confirm', draft, 401);
    expect(await h.db.agentWishScope.count()).toBe(0);
  } finally {
    // This account is a shared synthetic fixture. Start a new login for subsequent cases.
    await h.db.userSession.update({ where: { id: x.sid }, data: { isRevoked: false } });
    await h.env.redis.set(x.binding, randomUUID(), { expiration: { type: 'EX', value: 900 } });
  }
});
test.each(['confirm', 'cancel', 'pending'] as const)(
  'P06 WISH-02/06 missing public thread denies %s',
  async (phase) => {
    const { draft } = await h.preview();
    if (phase !== 'pending') await h.button(phase, draft);
    expect(await h.forgetConversation()).toBe(1);
    for (const action of ['confirm', 'cancel'] as const)
      expect(await h.button(action, draft, 404)).toEqual({ code: 'DRAFT_UNAVAILABLE' });
    const saved = Number(phase === 'confirm');
    expect(await h.counts()).toMatchObject({
      added: saved,
      receipts: saved,
      removed: 0,
      updated: 0,
      extra: 0,
    });
  },
);
test('P06 WISH-03 same login opening another thread with a new guest supersedes the previous draft', async () => {
  const { draft } = await h.preview();
  const restore = h.rotateGuest();
  const next = await h.preview();
  restore();
  await h.button('confirm', draft, 404);
  await h.button('cancel', next.draft, 404);
  expect(await h.db.agentWishScope.count()).toBe(1);
  expect(await h.db.agentWishDraft.findMany({ where: { state: 'PENDING' } })).toMatchObject([
    { id: next.draft.draftId },
  ]);
  expect(h.calls.change).toBe(0);
});
test('P06 WISH-03 confirm waits on lock to deadline', async () => {
  const { draft } = await h.preview();
  await race(
    () => h.chat(draft, 'OK'),
    () => h.button('confirm', draft, 410),
    () => h.advance(300000),
  );
  expect(h.calls.change).toBe(0);
  expect(await h.counts()).toMatchObject({ added: 0, receipts: 0, extra: 0 });
});
test('P06 WISH-01 displayed comparison B then A and a single card', async () => {
  await h.server.sample.reverse();
  const cards = await h.search();
  const compare = await h.search('So sánh thứ nhất và thứ hai', cards);
  expect(compare.rows.map((r: any) => r.name)).toEqual(['Serum B', 'Serum A']);
  const ready = await h.chat(compare, 'Mở lưu yêu thích');
  const second = await h.chat(ready, 'Lưu sản phẩm thứ hai');
  expect(second.displayName).toBe('Serum A');
  const a = await h.db.product.findFirstOrThrow({ where: { name: 'Serum A' } });
  expect(await h.db.agentWishDraft.findFirstOrThrow()).toMatchObject({
    productId: a.id,
    desired: true,
  });
  const one = await h.search('Tìm một serum dưới 300k');
  expect(one.cards).toHaveLength(1);
  const open = await h.chat(one, 'Mở lưu yêu thích');
  await h.chat(open, 'Lưu sản phẩm thứ hai', 'invalid', 409);
  await h.chat(await h.latest(), 'Lưu sản phẩm thứ nhất và thứ hai');
  await h.chat(await h.latest(), 'Lưu ' + a.id);
  await h.raw(
    'wishlist/chat',
    {
      ...(await h.latest()),
      requestId: 'forged',
      message: 'Lưu sản phẩm thứ nhất',
      tool: 'draft_wishlist',
    },
    400,
  );
  expect(await h.db.agentWishDraft.count({ where: { state: 'PENDING' } })).toBe(0);
  expect(h.calls.change).toBe(0);
});
test('P06 WISH-02 wrong proof, unauthenticated request and changed customer profile', async () => {
  const { draft, source } = await h.preview();
  const body = { draftId: draft.draftId };
  const { x } = h.server;
  for (const action of ['confirm', 'cancel'] as const) {
    await request(h.server.app.getHttpServer())
      .post('/api/v1/agent/' + action)
      .send(body)
      .expect(401);
    await h.button(action, draft, 401, h.expiredCustomer());
    await h.raw(action, body, 403, x, action === 'cancel' ? 'confirm' : 'cancel');
  }
  const profile = { where: { id: x.customerId } };
  await h.db.customer.update({ ...profile, data: { userId: null } });
  try {
    await h.db.customer.create({ data: { fullName: 'Lab', userId: x.user.id } });
    for (const action of ['confirm', 'cancel'] as const) await h.button(action, draft, 404);
  } finally {
    await h.db.customer.deleteMany({ where: { userId: x.user.id } });
    await h.db.customer.update({ ...profile, data: { userId: x.user.id } });
  }
  await expectDecision(draft, 'PENDING');
  expect(h.sdk()).toEqual(source);
});
test('P06 WISH-02/06 thread lost after commit blocks delivery', async () => {
  const { draft } = await h.preview();
  h.hooks.set('committed', async () => {
    await h.forgetConversation();
  });
  await h.button('confirm', draft, 404);
  await expectDecision(draft, 'CONFIRMED');
});
test('P06 WISH-02/06 switched thread before delivery blocks stale response', async () => {
  const { draft } = await h.preview();
  h.hooks.set('committed', async () => {
    await h.preview();
  });
  await h.button('confirm', draft, 404);
  await h.button('confirm', draft, 404);
  expect(await h.counts()).toMatchObject({ added: 1, receipts: 1, extra: 0 });
});
test('P06 WISH-03 replacement list with B still second blocks the old draft', async () => {
  const { cards, draft } = await h.preview();
  await h.db.product.update({ where: { id: h.server.sample.b.id }, data: { totalSold: 20 } });
  const next = await h.search('Tìm hai serum dưới 300k', cards);
  expect(next.cards[1].name).toBe('Serum B');
  await h.button('confirm', draft, 409);
  await expectDecision(draft, 'SUPERSEDED');
});
test('P06 WISH-05/06 a blocked cancel times out without inferring the decision', async () => {
  const { draft, source } = await h.preview();
  let entered!: () => void, release!: () => void;
  const seen = new Promise<void>((r) => (entered = r)),
    hold = new Promise<void>((r) => (release = r));
  h.hooks.set('afterWrite', async () => {
    entered();
    await hold;
  });
  const first = h.button('confirm', draft);
  await Promise.race([
    seen,
    first.then(() => {
      throw Error('missing write');
    }),
  ]);
  try {
    const response = await h.button('cancel', draft, 503);
    expect(response).toEqual({ code: 'SESSION_UNAVAILABLE' });
    await expectDecision(draft, 'PENDING');
  } finally {
    release();
  }
  const result = await first;
  expect(await h.button('confirm', draft)).toEqual(result);
  await expectDecision(draft, 'CONFIRMED');
  expect(h.sdk()).toEqual(source);
});
test('P06 WISH-06 neither older channel grants a write and new chat rejects other actions', async () => {
  const { draft } = await h.preview();
  const { x } = h.server;
  const snapshot = await h.server.snapshot();
  const message = 'Lưu sản phẩm thứ hai';
  await h.search(message);
  await request(h.server.app.getHttpServer())
    .post('/api/v1/agent/chat')
    .set('Authorization', 'Bearer ' + x.token)
    .send({ requestId: randomUUID(), message })
    .expect(200);
  const source = h.sdk();
  for (const text of ['Bỏ thích', 'Thêm vào giỏ', 'Thanh toán', 'Trả hàng'])
    expect((await h.chat(await h.latest(), text)).kind).toBe('clarify');
  expect(await h.db.agentWishDraft.count()).toBe(1);
  await expectDecision(draft, 'PENDING');
  expect(h.calls.change).toBe(0);
  expect(h.server.calls.cartWrites).toBe(0);
  expect(await h.server.snapshot()).toEqual(snapshot);
  expect(h.sdk()).toEqual(source);
});
test('P06 WISH-06 cancellation survives loss of worker after commit', async () => {
  const { draft, source } = await h.preview();
  const stop = await h.crash(draft.draftId, 'committed', 'cancel');
  expect(stop.work).toBe(0);
  expect(stop.change).toBe(0);
  const before = await expectDecision(draft, 'CANCELLED');
  const response = await h.button('cancel', draft);
  expect(response).toEqual({
    kind: 'cancelled',
    draftId: draft.draftId,
    cancelledAt: before.row.endedAt!.toISOString(),
  });
  await h.button('confirm', draft, 409);
  expect(await expectDecision(draft, 'CANCELLED')).toEqual(before);
  expect(h.sdk()).toEqual(source);
});
