import { sign as signToken } from 'jsonwebtoken';
import { fork } from 'node:child_process';
import { join } from 'node:path';
import { once } from 'node:events';
import request from 'supertest';
import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { Conversations } from '@modules/customer-agent/conversations';
import { PrivateWishlist } from '@modules/customer-agent/wishlist-runtime';
import { AgentWishlist } from '@modules/customer-commerce/application/agent-wishlist';
import { OPEN_WISH } from '@modules/customer-agent/wishlist-draft';
import { WishAction } from '@modules/customer-agent/wishlist.controller';
import { lab } from './agent-lab';
import { orderLab } from './order-lab';
import { wishDb, measuredWriter, auditChanges } from './wishlist-lab';

export async function wishHarness(web = false, key = randomBytes(32).toString('hex')) {
  const native = await wishDb();
  const env = await lab(native).catch(async (error) => {
    await native.close();
    throw error;
  });
  let closeServer: (() => Promise<void>) | undefined;
  try {
    const db = native.observer;
    const calls = { change: 0, work: 0 };
    const faults = { enabled: true, redis: false };
    let clock = Date.now(),
      guest = randomBytes(32).toString('hex'),
      turn = 0;
    const hooks = new Map<string, () => Promise<void>>();
    let workers: PrivateWishlist[] = [];
    const secret = randomBytes(32).toString('hex');
    const server = await orderLab(
      env,
      key,
      web,
      (jwt) => {
        class Worker extends PrivateWishlist {
          protected now() {
            return web ? super.now() : Promise.resolve(clock);
          }
          protected async checkpoint(phase: string) {
            const fn = hooks.get(phase);
            if (fn) {
              hooks.delete(phase);
              await fn();
            }
          }
        }
        workers = [native.db, native.peer].map(
          (conn) =>
            new Worker(
              conn,
              {
                get: (k) => env.redis.get(k),
                eval: (s, o) => {
                  if (faults.redis) throw Error('offline');
                  return env.redis.eval(s, o);
                },
              },
              key,
              jwt,
              new Conversations(env.store()),
              new AgentWishlist(conn, measuredWriter(conn, calls)),
              () => faults.enabled,
            ),
        );
        return web ? [workers[0]] : workers;
      },
      (scope) => workers[0].invalidate(scope),
      secret,
    );
    closeServer = server.close;
    const counts = await auditChanges(db);
    await db.$executeRawUnsafe('CREATE TABLE wish_decisions (xid bigint,pid int)');
    await db.$executeRawUnsafe(`CREATE FUNCTION count_decision() RETURNS trigger LANGUAGE plpgsql AS $audit$
 BEGIN
 INSERT INTO wish_decisions VALUES (txid_current(),pg_backend_pid());
 RETURN NULL;
 END $audit$`);
    await db.$executeRawUnsafe(
      `CREATE TRIGGER decided AFTER UPDATE ON agent_wish_drafts FOR EACH ROW WHEN (NEW.state='CONFIRMED') EXECUTE FUNCTION count_decision()`,
    );
    const { sample, x } = server;
    const sdk = () => [
      ...server.converse.counts(),
      server.calls.route,
      ...(server.other?.converse.counts() ?? []),
      server.other?.calls.route ?? 0,
    ];
    const active = (isActive: boolean) =>
      db.product.update({ where: { id: sample.b.id }, data: { isActive } });
    const remove = () =>
      db.wishlist.deleteMany({ where: { customerId: x.customerId, productId: sample.b.id } });
    async function reset() {
      clock = Date.now();
      guest = randomBytes(32).toString('hex');
      hooks.clear();
      faults.enabled = true;
      faults.redis = false;
      await db.agentWishScope.deleteMany();
      await db.wishlist.deleteMany();
      await db.commandReceipt.deleteMany();
      await db.product.update({
        where: { id: sample.b.id },
        data: { totalSold: 20, isActive: true },
      });
      await db.$executeRawUnsafe('TRUNCATE wish_audit,wish_decisions');
      calls.change = calls.work = 0;
      server.reset();
    }
    const sign = (s: string) => createHmac('sha256', key).update(s).digest('hex');
    async function raw(
      action: WishAction,
      input: object,
      status = 200,
      person = x,
      signedAction = action,
    ) {
      const expiry = String(Date.now() + 30000);
      const proof =
        guest +
        '.' +
        expiry +
        '.' +
        sign(JSON.stringify(['wish', guest, expiry, person.token, signedAction, input]));
      const listener = server.other && turn++ % 2 ? server.other : server;
      const result = await request(listener.app.getHttpServer())
        .post('/api/v1/agent/' + action)
        .set('Authorization', 'Bearer ' + person.token)
        .set('x-wish-proof', proof)
        .send(input)
        .expect('Cache-Control', 'private, no-store')
        .expect(status);
      return result.body.data ?? result.body;
    }
    const button = (
      action: 'confirm' | 'cancel',
      d: { draftId: string },
      status = 200,
      person = x,
    ) => raw(action, { draftId: d.draftId }, status, person);
    const chat = (prev: any, message: string, requestId: string = randomUUID(), status = 200) =>
      raw(
        'wishlist/chat',
        { requestId, threadId: prev.threadId, version: prev.version, message },
        status,
      );
    async function latest() {
      const o = await db.agentWishScope.findFirstOrThrow();
      return { threadId: o.thread, version: Number(o.version) };
    }
    async function search(message = 'Tìm hai serum dưới 300k', prev?: any) {
      const proof = 'public.agent.' + guest + '.' + (Date.now() + 30000);
      const r = await request(server.app.getHttpServer())
        .post('/api/v1/agent/public/chat')
        .set('X-Agent-Proof', proof + '.' + sign(proof))
        .send({
          message,
          requestId: randomUUID(),
          ...(prev ? { version: prev.version, threadId: prev.threadId } : {}),
        })
        .expect(200);
      return r.body.data;
    }
    async function preview() {
      const cards = await search();
      await sample.reverse();
      const source = sdk();
      const start = await chat(cards, OPEN_WISH);
      const draft = await chat(start, 'Lưu sản phẩm thứ hai', 'pick');
      return { cards, start, draft, source };
    }
    async function crash(draftId: string, phase: string, action: 'confirm' | 'cancel' = 'confirm') {
      const child = fork(join(__dirname, 'wishlist-worker.ts'), [], {
        silent: true,
        execArgv: ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register'],
      });
      const exit = once(child, 'exit');
      try {
        const ready = once(child, 'message');
        child.send({
          draftId,
          phase,
          action,
          guest,
          key,
          secret,
          schema: native.schema,
          prefix: env.prefix,
          redis: env.sessionRedisUrl(),
          actor: { userId: x.user.id, sessionId: x.sid, customerId: x.customerId, token: x.token },
        });
        const [report] = await Promise.race([ready, exit]);
        if (!report?.pid || report.phase !== phase) throw Error('Worker did not reach checkpoint');
        const [{ busy }] = await db.$queryRaw<
          { busy: boolean }[]
        >`SELECT EXISTS (SELECT FROM pg_stat_activity WHERE pid=${report.pid}::int AND datname=current_database()) AS busy`;
        if ((!phase.startsWith('lost') && !busy) || native.pids.includes(report.pid))
          throw Error('Not a separate live process');
        child.kill();
        await exit;
        const until = Date.now() + 5000;
        while (
          (await db.$queryRaw<any[]>`SELECT 1 FROM pg_stat_activity WHERE pid=${report.pid}::int`)
            .length
        )
          if (Date.now() > until) throw Error('Still alive');
        return report;
      } finally {
        if (child.connected) child.kill();
      }
    }
    return {
      expiredCustomer: () => ({
        ...x,
        token: signToken({ userId: x.user.id, sessionId: x.sid, exp: 1 }, secret),
      }),
      forgetConversation: () => env.redis.del(env.prefix + guest),
      rotateGuest() {
        const previous = guest;
        guest = randomBytes(32).toString('hex');
        return () => {
          guest = previous;
        };
      },
      crash,
      server,
      db,
      env,
      workers,
      native,
      hooks,
      faults,
      search,
      preview,
      raw,
      button,
      chat,
      counts,
      calls,
      latest,
      active,
      remove,
      reset,
      sdk,
      time: () => clock,
      advance: (ms: number) => {
        clock += ms;
      },
      close: async () => {
        await server.close();
        await env.stop();
        await native.close();
      },
    };
  } catch (error) {
    await closeServer?.();
    await env.stop();
    await native.close();
    throw error;
  }
}
