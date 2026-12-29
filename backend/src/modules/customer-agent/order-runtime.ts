import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import type { PrismaService } from '@infrastructure/database/prisma.service';
import type { GetCustomerOrdersUseCase } from '../orders/application/use-cases/get-customer-orders.use-case';
import type { TrackingService } from '../customer-commerce/application/tracking.service';
import type { RmaEligibilityService } from '../returns/application/services/rma-eligibility.service';
import { customerContext } from '../customer-commerce/infrastructure/commands';
import { JwtTokenService } from '../auth/infrastructure/adapters/jwt.service';
import { ChatDto, fail } from './chat.controller';
import type { OrderRuntime, Principal } from './order.controller';
import { OrderTurns, OrderStore } from './order-state';
import { listOrders, trackOrder, eligibleOrder } from './order-reads';

interface Redis {
  get(key: string): Promise<string | null>;
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
}
const denied = (): never => fail(401, 'SESSION_EXPIRED');
const unavailable = (): never => fail(503, 'SESSION_UNAVAILABLE');
const digest = (key: string, text: string) => createHmac('sha256', key).update(text).digest();
export const orderBinding = (key: string, token: string) =>
  'orders:' + digest(key, 'web:' + token).toString('hex');

export async function privateSession(
  db: PrismaService,
  client: Redis,
  jwt: JwtTokenService,
  actor: Principal,
  binding: string,
  live: string,
) {
  const { token, userId, customerId, sessionId } = actor;
  let claims;
  try {
    claims = jwt.verifyAccessToken(token) as {
      exp?: number;
      userId: string;
      sid?: string;
      sessionId?: string;
    };
  } catch {
    return denied();
  }
  if (!claims.exp || claims.userId !== userId || (claims.sessionId ?? claims.sid) !== sessionId)
    return denied();
  const session = await db.userSession.findFirst({
    where: {
      id: sessionId,
      userId,
      isRevoked: false,
      expiresAt: { gt: new Date() },
      user: { status: 'ACTIVE', emailVerified: true },
    },
    select: { expiresAt: true },
  });
  if (!session) return denied();
  if ((await customerContext(db, userId)) !== customerId) fail(403, 'CUSTOMER_REQUIRED');
  const ttl = Number(
    await client.eval(
      "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end return redis.call('PEXPIRETIME',KEYS[1])",
      { keys: [binding], arguments: [live] },
    ),
  );
  const until = Math.min(ttl, claims.exp * 1000, session.expiresAt.getTime());
  if (!Number.isFinite(until) || until <= Date.now()) return denied();
  return until;
}

// Never write outside the original login generation, even if another worker
// commits a result or the browser logs out while the business read is running.
function sealedStore(client: Redis, binding: string, live: string, key: Buffer): OrderStore {
  const box = binding + ':box';
  let snapshot: string | null = null;
  return {
    async read() {
      const raw = await client.eval(
        "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end return redis.call('GET',KEYS[2]) or ''",
        { keys: [binding, box], arguments: [live] },
      );
      if (raw === 0) return denied();
      if (typeof raw !== 'string') return unavailable();
      snapshot = raw;
      if (!raw) return null;
      const buf = Buffer.from(raw, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
      decipher.setAuthTag(buf.subarray(12, 28));
      return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString();
    },
    async swap(_old, next, until) {
      if (snapshot === null) return unavailable();
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key, iv);
      const bytes = Buffer.concat([cipher.update(next), cipher.final()]);
      const value = Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
      const ok = await client.eval(
        `
    if redis.call('GET',KEYS[1])~=ARGV[1] then return -1 end
    if (redis.call('GET',KEYS[2]) or '')~=ARGV[2] then return 0 end
    redis.call('SET',KEYS[2],ARGV[3],'PXAT',ARGV[4])
    return 1`,
        { keys: [binding, box], arguments: [live, snapshot, value, String(until)] },
      );
      if (ok === -1) return denied();
      return ok === 1;
    },
  };
}

// One lab host with multiple Redis clients. If Redis is unreachable all
// workers must drain the invalidations before issuing another private read.
export class OrderRecovery {
  private readonly live = new Set<string>();
  track(binding: string) {
    this.live.add(binding);
  }
  async disable(remove: (binding: string) => Promise<void>) {
    for (const binding of this.live) await remove(binding);
    this.live.clear();
  }
  private readonly pending = new Set<() => Promise<void>>();
  async run(remove: () => Promise<void>) {
    this.pending.add(remove);
    await this.drain();
  }
  async drain() {
    for (const remove of this.pending) {
      await remove();
      this.pending.delete(remove);
    }
  }
}

export class PrivateOrders implements OrderRuntime {
  constructor(
    private db: PrismaService,
    private client: Redis,
    private key: string,
    private jwt: JwtTokenService,
    private list: GetCustomerOrdersUseCase,
    private tracking: TrackingService,
    private rma: RmaEligibilityService,
    private active: () => boolean,
    private recovery = new OrderRecovery(),
  ) {}
  enabled() {
    return process.env.NODE_ENV === 'test' && this.key.length >= 32 && this.active();
  }
  private index(userId: string) {
    return 'orders:sessions:' + digest(this.key, userId).toString('hex');
  }
  async invalidate({ userId, id, except }: { userId: string; id?: string; except?: string }) {
    const hash = (sid?: string) => (sid ? digest(this.key, 'sid:' + sid).toString('hex') : '');
    await this.recovery.run(async () => {
      await this.client.eval(
        `
   local sessions=redis.call('HGETALL',KEYS[1])
   for i=1,#sessions,2 do
    local sid=sessions[i+1]
    if (ARGV[1]=='' or sid==ARGV[1]) and sid~=ARGV[2] then
      local binding=sessions[i]
      redis.call('DEL',binding,binding..':box',binding..':index')
      redis.call('HDEL',KEYS[1],binding)
    end
   end
   return 1`,
        { keys: [this.index(userId)], arguments: [hash(id), hash(except)] },
      );
    });
  }
  async disable() {
    await this.recovery.disable((binding) => this.discard(binding));
  }
  async clear(token: string) {
    try {
      this.jwt.verifyAccessToken(token);
    } catch {
      return;
    }
    const binding = orderBinding(this.key, token);
    await this.recovery.run(async () => {
      await this.client.eval(
        `
        local idx=redis.call('GET',KEYS[1]..':index')
        if idx then redis.call('HDEL',idx,KEYS[1]) end
        return redis.call('DEL',KEYS[1],KEYS[2],KEYS[1]..':index')`,
        {
          keys: [binding, binding + ':box'],
          arguments: [],
        },
      );
    });
  }
  private async discard(binding: string) {
    await this.recovery.run(async () => {
      await this.client.eval(
        "redis.call('SET',KEYS[1],ARGV[1],'XX','KEEPTTL') return redis.call('DEL',KEYS[2])",
        { keys: [binding, binding + ':box'], arguments: [randomBytes(24).toString('hex')] },
      );
    });
  }
  async run(actor: Principal, input: ChatDto) {
    const { userId, customerId, sessionId, token } = actor;
    const binding = orderBinding(this.key, token);
    try {
      if (!this.enabled()) fail(503, 'AGENT_DISABLED');
      await this.recovery.drain();
      const live = await this.client.get(binding);
      if (!live) return denied();
      this.recovery.track(binding);
      // Register before the DB recheck. Revocation either sees the index or
      // precedes the recheck and blocks this request. Never recreate a web link.
      const indexed = await this.client.eval(
        `
    if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end
    redis.call('HSET',KEYS[2],KEYS[1],ARGV[2])
    local expiry=redis.call('PEXPIRETIME',KEYS[1])
    redis.call('SET',KEYS[1]..':index',KEYS[2],'PXAT',expiry)
    if redis.call('PEXPIRETIME',KEYS[2])<expiry then redis.call('PEXPIREAT',KEYS[2],expiry) end
    return 1`,
        {
          keys: [binding, this.index(userId)],
          arguments: [live, digest(this.key, 'sid:' + sessionId).toString('hex')],
        },
      );
      if (indexed !== 1) return denied();
      const scope = digest(
        this.key,
        JSON.stringify(['orders', live, userId, customerId, sessionId]),
      );
      const check = async (ids: string[]) => {
        if (!this.enabled()) fail(503, 'AGENT_DISABLED');
        const until = await privateSession(this.db, this.client, this.jwt, actor, binding, live);
        if (ids.length) {
          const owned = await this.db.order.findMany({
            where: { customerId, id: { in: ids } },
            select: { id: true },
          });
          if (owned.length !== ids.length) fail(404, 'ORDER_UNAVAILABLE');
        }
        return until;
      };
      const turns = new OrderTurns(
        sealedStore(this.client, binding, live, scope),
        check,
        {
          list: () => listOrders(this.list, customerId),
          track: (id) => trackOrder(this.tracking, customerId, id),
          eligible: (id) => eligibleOrder(this.rma, customerId, id),
        },
        scope.toString('hex'),
      );
      return await turns.turn(input);
    } catch (error) {
      if (error instanceof HttpException) {
        if ([401, 403].includes(error.getStatus())) await this.clear(token).catch(() => undefined);
        const detail = error.getResponse();
        if (
          error.getStatus() === 503 &&
          typeof detail === 'object' &&
          'code' in detail &&
          ['AGENT_DISABLED', 'SESSION_UNAVAILABLE'].includes(String(detail.code))
        )
          await this.discard(binding).catch(() => undefined);
        throw error;
      }
      await this.discard(binding).catch(() => undefined);
      return unavailable();
    }
  }
}
