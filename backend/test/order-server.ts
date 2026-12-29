import { createHmac } from 'node:crypto';
import request from 'supertest';
import { lab } from './agent-lab';
import { orderLab } from './order-lab';
async function main() {
  if (!process.send || !process.env.AGENT_TEST_KEY) throw Error('Use isolated Playwright only');
  const key = process.env.AGENT_TEST_KEY;
  const env = await lab();
  const s = await orderLab(env, process.env.AGENT_TEST_KEY, true);
  let pause: ReturnType<typeof s.hold> | undefined;
  process.once('disconnect', async () => {
    pause?.release();
    await s.close();
    await env.stop();
  });
  process.on('message', async (cmd) => {
    switch (cmd) {
      case 'hold':
        pause = s.hold();
        s.faults.logout = true;
        break;
      case 'entered':
        await pause!.entered;
        break;
      case 'release':
        pause!.release();
        break;
      case 'disable':
        await s.disable();
        break;
      case 'revoke':
        await s.revoke(s.y);
        break;
      case 'stale': {
        const res = await request(s.app.getHttpServer())
          .post('/api/v1/agent/chat')
          .set('Authorization', 'Bearer ' + s.x.token)
          .send({ requestId: 'again', message: 'xem don hang' });
        return process.send!(res.status);
      }
      case 'index': {
        const counts = await Promise.all(
          [s.x, s.y].map((a) =>
            env.redis.hLen(
              'orders:sessions:' + createHmac('sha256', key).update(a.user.id).digest('hex'),
            ),
          ),
        );
        return process.send!(counts);
      }
      case 'keys':
        return process.send!(
          await Promise.all(
            [s.x, s.y].map((a) => env.redis.exists([a.binding, a.binding + ':box'])),
          ),
        );
      case 'counts':
        return process.send!({ ...s.counters, public: s.upstream(), sdk: s.converse.counts() });
    }
    process.send!(true);
  });
  await s.app.listen(3117, '127.0.0.1');
  process.send({
    ready: true,
    redis: env.sessionRedisUrl(),
    prefix: env.prefix + 'web:',
    accounts: { x: s.x.user.email, y: s.y.user.email, password: s.password },
  });
}
main().catch(() => {
  process.exit(1);
});
