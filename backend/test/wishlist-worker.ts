import { createServer, createConnection } from 'node:net';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { JwtTokenService } from '@modules/auth/infrastructure/adapters/jwt.service';
import { PrivateWishlist } from '@modules/customer-agent/wishlist-runtime';
import { Conversations } from '@modules/customer-agent/conversations';
import { AgentWishlist } from '@modules/customer-commerce/application/agent-wishlist';
import { measuredWriter } from './wishlist-lab';
import { target, verify } from './bedrock-db';
import { checkTargets } from './agent-lab';
import type { Principal } from '@modules/customer-agent/order.controller';

// Disposable loopback client only. Do not record protocol data.
// Drop the COMMIT request, or forward it and drop its acknowledgement.
async function commitCut(url: string, commit: boolean) {
  const host = '127.0.0.1';
  let armed = false,
    cut = false;
  const relay = createServer((client) => {
    const upstream = createConnection({ host, port: 55434 });
    const close = () => {
      client.destroy();
      upstream.destroy();
    };
    for (const socket of [client, upstream]) {
      socket.on('error', close);
      socket.on('close', close);
    }
    client.on('data', (chunk) => {
      if (armed && !cut && chunk.includes('COMMIT')) {
        cut = true;
        if (!commit) {
          close();
          return;
        }
      }
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => {
      if (cut) {
        close();
        return;
      }
      client.write(chunk);
    });
  });
  relay.listen(0, host);
  await once(relay, 'listening');
  const address = relay.address();
  if (!address || typeof address === 'string') throw Error();
  const proxy = new URL(url);
  proxy.port = String(address.port);
  return {
    url: proxy.toString(),
    arm: () => {
      armed = true;
    },
    interrupted: () => cut,
  };
}
if (!process.send || process.env.NODE_ENV !== 'test') throw Error('Private lab worker only');
process.once('disconnect', () => process.exit(1));
process.once(
  'message',
  async ({
    schema,
    redis,
    prefix,
    key,
    secret,
    guest,
    actor,
    draftId,
    phase,
    action,
  }: {
    schema: string;
    redis: string;
    prefix: string;
    key: string;
    secret: string;
    guest: string;
    actor: Principal;
    draftId: string;
    phase: string;
    action: 'confirm' | 'cancel';
  }) => {
    try {
      const clientUrl = new URL(redis);
      if (clientUrl.protocol !== 'redis:' || clientUrl.host !== '127.0.0.1:56379') throw Error();
      checkTargets({
        schema: 'agent_' + prefix.split(':')[1],
        prefix,
        redis: clientUrl.host,
        pg: '127.0.0.1:55434',
      });
      const { url } = target(schema);
      const relay = phase.startsWith('lost')
        ? await commitCut(url, phase === 'lostCommit')
        : undefined;
      process.env.DATABASE_URL = relay?.url ?? url;
      const db = new PrismaService();
      delete process.env.DATABASE_URL;
      const pid = await verify(db, schema);
      const client = require(
        require.resolve('redis', { paths: [join(__dirname, '../../frontend')] }),
      ).createClient({ url: redis });
      await client.connect();
      const calls = { change: 0, work: 0 };
      async function stop(point: string) {
        if (point === 'beforeCommit') relay?.arm();
        if (point !== phase) return;
        process.send!({ pid, phase, ...calls });
        await new Promise<void>(() => {});
      }
      class Worker extends PrivateWishlist {
        protected checkpoint(point: string) {
          return stop(point);
        }
      }
      const commerce = new AgentWishlist(
        db,
        measuredWriter(db, calls, () => stop('afterInsert')),
      );
      const runtime = new Worker(
        db,
        client,
        key,
        new JwtTokenService(new ConfigService({ JWT_SECRET: secret })),
        new Conversations({ read: (g) => client.get(prefix + g), swap: async () => false }),
        commerce,
        () => true,
      );
      const expiry = String(Date.now() + 30000),
        input = { draftId };
      const sig = createHmac('sha256', key)
        .update(JSON.stringify(['wish', guest, expiry, actor.token, action, input]))
        .digest('hex');
      try {
        await runtime.run(actor, action, input, guest + '.' + expiry + '.' + sig);
      } catch (e) {
        if (!relay?.interrupted()) throw e;
        await stop(phase);
      }
    } finally {
      process.exit(1);
    }
  },
);
