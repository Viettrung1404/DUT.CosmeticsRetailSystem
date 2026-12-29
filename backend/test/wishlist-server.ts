import { wishHarness } from './wishlist-harness';
async function start() {
  if (!process.send || !process.env.AGENT_TEST_KEY) throw Error('test lab only');
  const h = await wishHarness(true, process.env.AGENT_TEST_KEY);
  const s = h.server;
  await s.cms.seed();
  s.faults.enabled = process.env.WISH_WITH_ORDERS === '1';
  process.once('disconnect', async () => {
    await h.close();
    process.exit();
  });
  process.on('message', async (cmd) => {
    if (cmd === 'counts')
      process.send!({
        ...(await h.counts()),
        ...h.calls,
        cart: s.calls.cartWrites,
        requests: s.requests,
        stock: s.calls.stock,
        selectedB30: s.calls.lastVariant === s.b30,
        sdk: s.converse.counts(),
      });
    else if (cmd === 'off') {
      h.faults.enabled = false;
      await h.workers[0].disable();
      process.send!(true);
    } else if (cmd === 'on') {
      h.faults.enabled = true;
      process.send!(true);
    }
  });
  await s.app.listen(3117, '127.0.0.1');
  process.send({
    ready: true,
    redis: h.env.sessionRedisUrl(),
    prefix: h.env.prefix + 'web:',
    accounts: { x: s.x.user.email, y: s.y.user.email, password: s.password },
  });
}
start().catch(() => process.exit(1));
