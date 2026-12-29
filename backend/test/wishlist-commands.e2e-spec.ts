import { randomUUID } from 'node:crypto';
import { wishDb, auditChanges, measuredWriter } from './wishlist-lab';
import { seed } from './agent-fixture';
test('WISH-04/06 real command boundary, owner, payload and outer rollback', async () => {
  const env = await wishDb();
  try {
    const { db, peer } = env;
    const { b } = await seed(db);
    await db.role.upsert({
      where: { id: 6 },
      update: {},
      create: { id: 6, name: 'lab', displayName: 'Customer' },
    });
    const account = () =>
      db.user.create({
        data: {
          roleId: 6,
          email: randomUUID() + '@example.test',
          status: 'ACTIVE',
          emailVerified: true,
          fullName: 'Test',
          customer: { create: { fullName: 'Test' } },
        },
      });
    const x = await account(),
      y = await account();
    const counts = await auditChanges(env.observer);
    const calls = { work: 0, change: 0 };
    let entered!: () => void, release!: () => void;
    const locked = new Promise<void>((resolve) => (entered = resolve));
    const hold = new Promise<void>((resolve) => (release = resolve));
    const a = measuredWriter(db, calls, async () => {
        entered();
        await hold;
      }),
      z = measuredWriter(peer, calls);
    const key = 'agent:' + randomUUID();
    const save = (service: typeof a) => service.change(x.id, key, b.id, true);
    const first = save(a);
    await Promise.race([
      locked,
      first.then(() => {
        throw Error('missing write');
      }),
    ]);
    const second = save(z);
    try {
      const [p, q] = env.pids;
      const until = Date.now() + 3000;
      let blocked = false;
      do {
        const [row] = await env.observer.$queryRaw<
          { ok: boolean }[]
        >`SELECT ${p}::int=ANY(pg_blocking_pids(${q}::int)) AND wait_event='advisory' AS ok FROM pg_stat_activity WHERE pid=${q}::int`;
        blocked = row.ok;
      } while (!blocked && Date.now() < until);
      expect(blocked).toBe(true);
      expect(await counts()).toMatchObject({ added: 0, receipts: 0 });
    } finally {
      release();
    }
    const [r, s] = await Promise.all([first, second]);
    expect(r).toEqual({ isWishlisted: true, productId: b.id });
    expect(s).toEqual(r);
    expect(calls).toEqual({ work: 1, change: 2 });
    expect(await counts()).toMatchObject({
      added: 1,
      removed: 0,
      updated: 0,
      receipts: 1,
      transactions: 1,
    });
    const before = await db.commandReceipt.findMany();
    for (const [pid, desired] of [
      [randomUUID(), true],
      [b.id, false],
      [b.id, undefined],
    ] as const)
      await expect(a.change(x.id, key, pid, desired)).rejects.toMatchObject({ status: 409 });
    expect(await db.commandReceipt.findMany()).toEqual(before);
    await z.change(x.id, 'agent:' + randomUUID(), b.id, true);
    expect(calls.work).toBe(2);
    expect(await counts()).toMatchObject({ added: 1, receipts: 2, removed: 0, updated: 0 });
    await a.change(y.id, key, b.id, true);
    expect(await counts()).toMatchObject({ added: 2, receipts: 3 });
    await z.change(x.id, randomUUID(), b.id, false);
    expect(await save(a)).toEqual(r);
    expect(await counts()).toMatchObject({ added: 2, removed: 1, receipts: 4 });
    await expect(
      db.transaction(async () => {
        await a.change(x.id, randomUUID(), b.id, true);
        throw Error('ROLLBACK');
      }),
    ).rejects.toThrow('ROLLBACK');
    expect(await counts()).toMatchObject({ added: 2, removed: 1, updated: 0, receipts: 4 });
  } finally {
    await env.close();
  }
}, 90000);
