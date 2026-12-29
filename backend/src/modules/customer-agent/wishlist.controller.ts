import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Optional,
  Post,
  Req,
  UseGuards,
  Res,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Principal } from './order.controller';
import { CustomerOnlyGuard } from '../customer-commerce/presentation/customer-only.guard';
import { parseChat, fail } from './chat.controller';

export const WISH_RUNTIME = Symbol('lab-wishlist');
export type WishAction = 'wishlist/chat' | 'confirm' | 'cancel';
export type WishChat = { requestId: string; message: string; threadId: string; version: number };
export type WishBody = WishChat | { draftId: string };
export interface WishRuntime {
  enabled(): boolean;
  run(
    actor: Principal,
    action: WishAction,
    body: WishBody,
    proof?: string,
  ): Promise<{ kind: string }>;
}
type AuthRequest = Request & { user: Pick<Principal, 'userId' | 'sessionId'>; customerId: string };

export function verifyProof(
  proof: string | undefined,
  key: string,
  token: string,
  action: WishAction,
  input: WishBody,
) {
  const [guest, expiry, signature, ...extra] = (proof ?? '').split('.');
  const left = Number(expiry) - Date.now();
  if (
    extra.length ||
    !/^[a-f0-9]{64}$/.test(guest) ||
    !signature ||
    !/^[a-f0-9]{64}$/.test(signature) ||
    !(left > 0 && left <= 30000)
  )
    fail(403, 'INVALID_PROOF');
  const expected = createHmac('sha256', key)
    .update(JSON.stringify(['wish', guest, expiry, token, action, input]))
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) fail(403, 'INVALID_PROOF');
  return guest;
}

@Controller('agent')
@UseGuards(CustomerOnlyGuard)
export class WishController {
  constructor(@Optional() @Inject(WISH_RUNTIME) private runtime?: WishRuntime) {}
  @Post('wishlist/chat')
  async chat(
    @Req() req: AuthRequest,
    @Body() raw: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const answer = await this.dispatch(req, 'wishlist/chat', raw);
    res.status(answer.kind === 'processing' ? 202 : 200);
    return answer;
  }
  @Post('confirm')
  @HttpCode(200)
  async confirm(@Req() req: AuthRequest, @Body() raw: unknown) {
    return this.dispatch(req, 'confirm', raw);
  }
  @Post('cancel')
  @HttpCode(200)
  async cancel(@Req() req: AuthRequest, @Body() raw: unknown) {
    return this.dispatch(req, 'cancel', raw);
  }

  private async dispatch(req: AuthRequest, action: WishAction, raw: unknown) {
    if (process.env.NODE_ENV !== 'test' || !this.runtime?.enabled()) fail(503, 'AGENT_DISABLED');
    const token = /^Bearer ([^ ]+)$/.exec(req.headers.authorization ?? '')?.[1];
    const { userId, sessionId } = req.user;
    if (!token || !sessionId || !userId) fail(401, 'SESSION_EXPIRED');
    if (!req.customerId) fail(403, 'CUSTOMER_REQUIRED');
    if (req.url.includes('?') || req.headers['idempotency-key'] !== undefined)
      fail(400, 'INVALID_INPUT');
    let input: WishBody;
    if (action === 'wishlist/chat') {
      const { requestId, threadId, version, message } = parseChat(raw);
      if (!threadId || !version || !message) fail(400, 'INVALID_INPUT');
      input = { requestId, threadId, version, message };
    } else {
      const id = (raw as { draftId?: unknown })?.draftId;
      if (
        typeof id !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id) ||
        Object.keys(raw as object).length !== 1
      )
        fail(400, 'INVALID_INPUT');
      input = { draftId: id };
    }
    const proof = req.headers['x-wish-proof'];
    const result = await this.runtime.run(
      { userId, sessionId, token, customerId: req.customerId },
      action,
      input,
      typeof proof === 'string' ? proof : undefined,
    );
    if (!this.runtime.enabled()) fail(503, 'AGENT_DISABLED');
    return result;
  }
}
