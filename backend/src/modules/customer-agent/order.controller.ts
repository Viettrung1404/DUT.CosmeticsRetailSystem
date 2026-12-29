import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import {
  ArgumentsHost,
  Catch,
  ForbiddenException,
  UnauthorizedException,
  UseFilters,
  Body,
  Controller,
  Inject,
  Optional,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { JwtPayload } from '@core/guards/jwt-auth.guard';
import { CustomerOnlyGuard } from '../customer-commerce/presentation/customer-only.guard';
import { ChatDto, fail, parseChat } from './chat.controller';
import { folded } from './routing';

export const PRIVATE_ORDERS = Symbol('private-order-lab');
export type Principal = { userId: string; customerId: string; sessionId: string; token: string };
export interface OrderRuntime {
  clear?(token: string): Promise<void>;
  enabled(): boolean;
  run(actor: Principal, body: ChatDto): Promise<{ kind: string }>;
}
export function orderIntent(message: string) {
  const s = folded(message);
  if (
    /^(?:(?:cho toi |cho minh )?xem (?:danh sach )?|danh sach |liet ke )(?:cac )?don(?: hang)?(?: cua (?:toi|minh))?[.!?]?$/.test(
      s,
    )
  )
    return 'list_orders';
  return /^(?:o[1-5]\b|theo doi don|kiem tra doi tra|don (?:cua |vua )?)/.test(s) &&
    !/huy|hoan|gui|https?:/.test(s)
    ? 'clarify'
    : 'decline';
}
@Catch(UnauthorizedException, ForbiddenException)
export class OrderGuardFilter {
  constructor(@Optional() @Inject(PRIVATE_ORDERS) private readonly orders?: OrderRuntime) {}
  async catch(error: UnauthorizedException | ForbiddenException, host: ArgumentsHost) {
    const request = host.switchToHttp().getRequest<Request>();
    const token = /^Bearer ([^ ]+)$/.exec(request.headers.authorization ?? '')?.[1];
    // Only the exact opaque binding of a previously verified bearer can match.
    if (token && process.env.NODE_ENV === 'test')
      await this.orders?.clear?.(token).catch(() => undefined);
    new AllExceptionsFilter().catch(error, host);
  }
}
@Controller('agent')
@UseFilters(OrderGuardFilter)
@UseGuards(CustomerOnlyGuard)
export class OrderController {
  constructor(@Optional() @Inject(PRIVATE_ORDERS) private readonly runtime?: OrderRuntime) {}
  @Post('chat')
  async chat(
    @Req() req: Request & { user: JwtPayload; customerId: string },
    @Body() raw: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (process.env.NODE_ENV !== 'test' || !this.runtime?.enabled()) fail(503, 'AGENT_DISABLED');
    const { userId, sessionId } = req.user;
    const token = req.headers.authorization?.split(' ')[1];
    if (!sessionId || !userId || !token) fail(401, 'SESSION_EXPIRED');
    if (!req.customerId) fail(403, 'CUSTOMER_REQUIRED');
    if (req.url.includes('?')) fail(400, 'INVALID_INPUT');
    const result = await this.runtime.run(
      { userId, sessionId, customerId: req.customerId, token },
      parseChat(raw),
    );
    if (!this.runtime.enabled()) fail(503, 'AGENT_DISABLED');
    res.status(result.kind === 'processing' ? 202 : 200);
    return result;
  }
}
