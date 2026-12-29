import { createHmac, randomUUID } from 'node:crypto';

import { AgentWishScope } from '@prisma/client';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { AgentWishlist } from '../customer-commerce/application/agent-wishlist';
import { JwtTokenService } from '../auth/infrastructure/adapters/jwt.service';
import { Conversations } from './conversations';
import { fail } from './chat.controller';
import { Principal } from './order.controller';
import { privateSession, orderBinding } from './order-runtime';
import { WishRuntime, WishBody, WishChat, WishAction, verifyProof } from './wishlist.controller';
import { checkDeadline, OPEN_WISH, wishIntent } from './wishlist-draft';

const missing = (): never => fail(404, 'DRAFT_UNAVAILABLE');
const conflict = (code = 'SUPERSEDED'): never => fail(409, code);
const denied = (): never => fail(401, 'SESSION_EXPIRED');
type Reply = { kind: string; draftId?: string; [key: string]: unknown };
type Context = {
  guest: string;
  scope: string;
  binding: string;
  actor: Principal;
  live: () => Promise<number>;
};

export class PrivateWishlist implements WishRuntime {
  constructor(
    private db: PrismaService,
    private client: Parameters<typeof privateSession>[1],
    private key: string,
    private jwt: JwtTokenService,
    private conversations: Conversations,
    private service: AgentWishlist,
    public enabled: () => boolean,
  ) {}
  protected async checkpoint(_phase: string) {}
  protected async now() {
    const [row] = await this.db.$queryRaw<{ ts: Date }[]>`SELECT clock_timestamp() AS ts`;
    return row.ts.getTime();
  }
  private hash(parts: unknown) {
    return createHmac('sha256', this.key).update(JSON.stringify(parts)).digest('hex');
  }
  async disable() {
    await this.db.agentWishScope.deleteMany();
  }
  async invalidate({ userId, id, except }: { userId: string; id?: string; except?: string }) {
    await this.db.agentWishScope.deleteMany({
      where: {
        userId,
        binding: id
          ? this.hash(['sid', id])
          : except
            ? { not: this.hash(['sid', except]) }
            : undefined,
      },
    });
  }

  async run(actor: Principal, action: WishAction, input: WishBody, proof?: string) {
    const { userId, customerId, sessionId, token } = actor;
    const guest = verifyProof(proof, this.key, token, action, input);
    const link = orderBinding(this.key, token);
    const login = await this.client.get(link);
    if (!login) return denied();
    const live = async () => {
      if (!this.enabled()) fail(503, 'AGENT_DISABLED');
      return privateSession(this.db, this.client, this.jwt, actor, link, login);
    };
    const binding = this.hash(['sid', sessionId]);
    // Rotating the public cookie must not open a second decision slot for this login.
    const scope = this.hash(['wish', userId, customerId, binding, login]);
    const ctx = { scope, guest, binding, actor, live };
    await live();
    try {
      const {
        reply: result,
        thread,
        generation,
      } = await this.db.transaction(
        async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL lock_timeout='4s'");
          await tx.$queryRaw`SELECT id FROM users WHERE id=${userId}::uuid FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${sessionId}::uuid FOR SHARE`;
          await tx.agentWishScope.deleteMany({
            where: { expiresAt: { lte: new Date(await this.now()) } },
          });
          if ('message' in input && input.message === OPEN_WISH) {
            const display = await this.conversations.display(guest, input.threadId, input.version);
            if (!display) return conflict();
            await tx.agentWishScope.createMany({
              skipDuplicates: true,
              data: [
                {
                  scope,
                  userId,
                  customerId,
                  binding,
                  thread: input.threadId,
                  sourceVersion: input.version,
                  version: 0,
                  generation: randomUUID(),
                  expiresAt: new Date(Math.min(display.expires, await live())),
                },
              ],
            });
          }
          await tx.$queryRaw`SELECT scope FROM agent_wish_scopes WHERE scope=${scope} FOR UPDATE`;
          await this.checkpoint('locked');
          await live();
          const owner = await tx.agentWishScope.findUnique({ where: { scope } });
          if (
            !owner ||
            owner.userId !== userId ||
            owner.customerId !== customerId ||
            owner.binding !== binding ||
            owner.expiresAt.getTime() <= (await this.now())
          )
            return missing();
          const reply =
            'draftId' in input
              ? await this.button(ctx, owner, action, input.draftId)
              : await this.turn(ctx, owner, input);
          await live();
          await this.checkpoint('beforeCommit');
          return { reply, thread: owner.thread, generation: owner.generation };
        },
        { timeout: 12000 },
      );
      await this.checkpoint('committed');
      if ('draftId' in input) {
        // Another tab can switch threads as soon as the transaction releases the lock.
        const current = await this.db.agentWishScope.findUnique({ where: { scope } });
        if (
          !current ||
          current.thread !== thread ||
          current.generation !== generation ||
          current.expiresAt.getTime() <= (await this.now()) ||
          !(await this.conversations.hasThread(guest, thread))
        )
          return missing();
      }
      if ('error' in result && typeof result.error === 'string') return conflict(result.error);
      return result;
    } finally {
      await live();
    }
  }

  private async turn(c: Context, o: AgentWishScope, input: WishChat): Promise<Reply> {
    const { threadId: thread, requestId, message, version } = input;
    const { scope, guest } = c;
    const opening = message === OPEN_WISH;
    const inputHash = this.hash([opening, version, message]);
    const prior = await this.db.agentWishTurn.findUnique({
      where: { scope_thread_requestId: { scope, thread, requestId } },
    });
    const sourceVersion = opening ? version : Number(o.sourceVersion);
    if (!opening && thread !== o.thread) return missing();
    const display = await this.conversations.display(guest, thread, sourceVersion);
    if (!display) return conflict();
    if (prior) {
      if (prior.inputHash !== inputHash || prior.generation !== o.generation)
        return conflict('REQUEST_CONFLICT');
      const answer = prior.answer as Reply;
      if (answer.draftId) {
        const d = await this.db.agentWishDraft.findUnique({ where: { id: answer.draftId } });
        if (!d || d.state !== 'PENDING') return conflict();
        checkDeadline(await this.now(), d.expiresAt.getTime());
      }
      return answer;
    }
    if (!opening && Number(o.version) !== version) return conflict('TURN_CONFLICT');
    const rotate = thread !== o.thread || Number(o.sourceVersion) !== sourceVersion;
    const generation = rotate ? randomUUID() : o.generation;
    const choice = opening ? null : wishIntent(message);
    const item = choice && display.items[choice.index];
    if (rotate || choice)
      await this.db.agentWishDraft.updateMany({
        where: { scope, state: 'PENDING' },
        data: { state: 'SUPERSEDED', endedAt: new Date(await this.now()) },
      });
    const next = Number(o.version) + 1;
    const answer: Reply = {
      requestId,
      threadId: thread,
      version: next,
      kind: opening ? 'ready' : 'clarify',
    };
    if (choice && !item) Object.assign(answer, { kind: 'error', error: 'PRODUCT_CHANGED' });
    if (item) {
      if (!(await this.service.sale(item.id, item.name, item.slug))) {
        // Commit the replacement even when the new product cannot be saved.
        Object.assign(answer, { kind: 'error', error: 'PRODUCT_CHANGED' });
      } else {
        const created = await this.now();
        const draft = await this.db.agentWishDraft.create({
          data: {
            scope,
            thread,
            generation,
            id: randomUUID(),
            productId: item.id,
            ref: item.ref,
            slug: item.slug,
            name: item.name,
            createdAt: new Date(created),
            expiresAt: new Date(created + 300000),
          },
        });
        Object.assign(answer, {
          kind: 'draft_wishlist',
          draftId: draft.id,
          displayName: draft.name,
          expiresAt: draft.expiresAt.toISOString(),
          confirmLabel: 'Xác nhận lưu',
          cancelLabel: 'Hủy',
        });
      }
    }
    await this.db.agentWishScope.update({
      where: { scope },
      data: {
        generation,
        thread,
        sourceVersion,
        version: next,
        expiresAt: new Date(Math.min(display.expires, await c.live())),
      },
    });
    await this.db.agentWishTurn.create({
      data: {
        scope,
        thread,
        requestId,
        generation,
        inputHash,
        answer: JSON.parse(JSON.stringify(answer)),
      },
    });
    return answer;
  }

  private async button(
    c: Context,
    o: AgentWishScope,
    action: WishAction,
    draftId: string,
  ): Promise<Reply> {
    const { scope, actor, guest } = c;
    await this.db
      .$queryRaw`SELECT id FROM agent_wish_drafts WHERE scope=${scope} AND id=${draftId}::uuid FOR UPDATE`;
    const d = await this.db.agentWishDraft.findFirst({
      where: { scope, id: draftId, thread: o.thread },
    });
    if (!d || !(await this.conversations.hasThread(guest, o.thread))) return missing();
    if (d.generation !== o.generation || d.state === 'SUPERSEDED') return conflict();
    if (d.state === 'EXPIRED') fail(410, 'DRAFT_EXPIRED');
    const confirm = action === 'confirm';
    const save = await this.service.command(actor.userId, actor.customerId, d);
    if (d.state === 'CONFIRMED')
      return confirm
        ? { kind: 'saved', draftId, confirmedAt: d.endedAt!.toISOString() }
        : conflict('ALREADY_CONFIRMED');
    if (d.state === 'CANCELLED')
      return confirm
        ? conflict('CANCELLED')
        : { kind: 'cancelled', draftId, cancelledAt: d.endedAt!.toISOString() };
    const decision = async () => {
      const until = await c.live();
      const source = await this.conversations.display(guest, o.thread, Number(o.sourceVersion));
      if (
        !source?.items.some(
          (p) => p.id === d.productId && p.ref === d.ref && p.name === d.name && p.slug === d.slug,
        )
      )
        return conflict();
      const now = await this.now();
      if (now >= until) return denied();
      if (now >= o.expiresAt.getTime()) return missing();
      checkDeadline(now, d.expiresAt.getTime());
      return new Date(now);
    };
    const check = await this.conversations.display(guest, o.thread, Number(o.sourceVersion));
    if (!check) {
      await this.db.agentWishDraft.update({
        where: { id: draftId },
        data: { state: 'SUPERSEDED', endedAt: new Date(await this.now()) },
      });
      return { kind: 'error', error: 'SUPERSEDED' };
    }
    await decision();
    let receiptId: string | null = null;
    if (confirm) {
      await this.checkpoint('sale');
      if (!(await this.service.sale(d.productId, d.name, d.slug))) {
        await this.db.agentWishDraft.update({
          where: { id: draftId },
          data: { state: 'SUPERSEDED', endedAt: new Date(await this.now()) },
        });
        return { kind: 'error', error: 'PRODUCT_CHANGED' };
      }
      receiptId = await save(async () => {
        await this.checkpoint('beforeWrite');
        await decision();
      });
      await this.checkpoint('afterWrite');
    }
    const endedAt = await decision();
    const update = await this.db.agentWishDraft.updateMany({
      where: { id: draftId, scope, state: 'PENDING', expiresAt: { gt: endedAt } },
      data: { endedAt, receiptId, state: confirm ? 'CONFIRMED' : 'CANCELLED' },
    });
    if (update.count !== 1) fail(503, 'TURN_UNCERTAIN');
    return confirm
      ? { kind: 'saved', draftId, confirmedAt: endedAt.toISOString() }
      : { kind: 'cancelled', draftId, cancelledAt: endedAt.toISOString() };
  }
}
