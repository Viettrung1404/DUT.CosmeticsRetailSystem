import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { CustomerOnlyGuard } from '../../customer-commerce/presentation/customer-only.guard';
import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import { WishController, verifyProof } from '../wishlist.controller';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
afterEach(() => jest.restoreAllMocks());
test.each(['confirm', 'cancel'] as const)(
  'WISH-02/06 %s closed contract, lab only',
  async (action) => {
    const send = jest.spyOn(BedrockRuntimeClient.prototype, 'send').mockImplementation(() => {
      throw Error('offline');
    });
    expect(Reflect.getMetadata(GUARDS_METADATA, WishController)).toContain(CustomerOnlyGuard);
    const run = jest.fn().mockResolvedValue({ kind: 'saved' });
    const api = new WishController({ run, enabled: () => true });
    const req: any = {
      user: { userId: 'x', sessionId: 's' },
      customerId: 'c',
      url: '/agent/' + action,
      headers: { authorization: 'Bearer token' },
    };
    const body = { draftId: randomUUID() };
    for (const bad of [
      {},
      null,
      [],
      { draftId: 'x' },
      ...[
        'userId',
        'customerId',
        'sessionId',
        'productId',
        'key',
        'desired',
        'threadId',
        'requestId',
        'choiceId',
      ].map((k) => ({ ...body, [k]: true })),
    ]) {
      await expect(api[action](req, bad)).rejects.toMatchObject({ status: 400 });
    }
    await expect(api[action]({ ...req, url: req.url + '?x=1' }, body)).rejects.toMatchObject({
      status: 400,
    });
    await expect(new WishController()[action](req, body)).rejects.toMatchObject({ status: 503 });
    expect(run).not.toHaveBeenCalled();
    await api[action](req, body);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'x', sessionId: 's', customerId: 'c' }),
      action,
      body,
      undefined,
    );
    expect(send).not.toHaveBeenCalled();
  },
);
test('WISH-02 proof cannot be replaced by public cookie', () => {
  expect(() =>
    verifyProof('public.agent.fake', 'secret', 'token', 'confirm', { draftId: randomUUID() }),
  ).toThrow();
});
test.each(['wishlist/chat', 'confirm', 'cancel'])('WISH-06 %s sanitized before guard', (path) => {
  const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  const res = { status: jest.fn().mockReturnThis(), setHeader: jest.fn(), json: jest.fn() };
  new AllExceptionsFilter().catch(Error('CANARY'), {
    switchToHttp: () => ({
      getRequest: () => ({ path: '/api/v1/agent/' + path, url: '?CANARY' }),
      getResponse: () => res,
    }),
  } as never);
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
  expect(JSON.stringify([log.mock.calls, res.json.mock.calls])).not.toContain('CANARY');
});

import { privateSession } from '../order-runtime';
import { checkDeadline } from '../wishlist-draft';
test('WISH-02/03 revoked or aged identity does not survive guards', async () => {
  jest.useFakeTimers({ now: 10000 });
  try {
    const actor = { userId: 'x', customerId: 'c', sessionId: 's', token: 't' };
    const jwt = { verifyAccessToken: jest.fn(() => ({ exp: 200, userId: 'x', sid: 's' })) };
    const session = jest.fn().mockResolvedValue({ expiresAt: new Date(60000) });
    const db = {
      userSession: { findFirst: session },
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'x', roleId: 6, status: 'ACTIVE', customer: { id: 'c' } }),
      },
    };
    const link = jest.fn().mockResolvedValue(50000);
    const check = () =>
      privateSession(db as never, { eval: link } as never, jwt as never, actor, 'binding', 'live');
    expect(await check()).toBe(50000);
    link.mockResolvedValueOnce(0);
    await expect(check()).rejects.toMatchObject({ status: 401 });
    session.mockResolvedValueOnce(null);
    await expect(check()).rejects.toMatchObject({ status: 401 });
    db.user.findUnique.mockResolvedValueOnce({ roleId: 1, status: 'ACTIVE' });
    await expect(check()).rejects.toMatchObject({ status: 403 });
    const expiry = Date.now() + 300000;
    jest.advanceTimersByTime(299999);
    expect(() => checkDeadline(Date.now(), expiry)).not.toThrow();
    jest.advanceTimersByTime(1);
    expect(() => checkDeadline(Date.now(), expiry)).toThrow();
  } finally {
    jest.useRealTimers();
  }
});
