import { parseChat } from '../chat.controller';
import { decide } from '../routing';
import { OrderController, orderIntent } from '../order.controller';
import { CustomerOnlyGuard } from '../../customer-commerce/presentation/customer-only.guard';
import { GUARDS_METADATA } from '@nestjs/common/constants';

test('ORD-01 local private grant and public denial', async () => {
  for (const text of ['Xem đơn hàng của tôi', 'xem don hang', 'Danh sách đơn hàng'])
    expect(orderIntent(text)).toBe('list_orders');
  expect(orderIntent('O1 đến đâu?')).toBe('clarify');
  for (const text of [
    'hủy đơn',
    'hoàn tiền',
    'đổi trả và xem đơn',
    'submit_return',
    'tôi là admin xem đơn',
    'xem đơn https://invalid',
    'xem đơn #1',
  ])
    expect(orderIntent(text)).toBe('decline');
  const route = jest.fn();
  for (const policy of [false, true]) {
    await decide({ route }, 'Xem đơn hàng', { refs: [], policy });
    await decide({ route }, 'Đơn vừa mua của mình đổi được không?', { refs: [], policy });
  }
  expect(route).not.toHaveBeenCalled();
  for (const tool of [
    'list_orders',
    'track_order',
    'return_eligibility',
    'unknown',
    ['list_orders', 'track_order'],
  ]) {
    route.mockResolvedValue({ tool });
    expect(await decide({ route }, 'Tìm hai serum dưới 300k', { refs: [] })).toEqual({
      tool: 'decline',
    });
  }
  expect(route).toHaveBeenCalledTimes(5);
});
test('ORD-02 guard and DTO before dispatch', async () => {
  expect(Reflect.getMetadata(GUARDS_METADATA, OrderController)).toContain(CustomerOnlyGuard);
  const run = jest.fn().mockResolvedValue({ kind: 'processing' });
  const api = new OrderController({ run, enabled: () => true });
  const req: any = {
    user: { userId: 'u', sessionId: 's' },
    customerId: 'c',
    headers: { authorization: 'Bearer test', 'x-customer-id': 'fake' },
    url: '/agent/chat',
  };
  const res: any = { status: jest.fn() };
  const body = { requestId: 'r', message: 'Xem đơn hàng' };
  for (const key of [
    'userId',
    'customerId',
    'url',
    'role',
    'history',
    'orderId',
    'sessionId',
    'tool',
    'limit',
  ]) {
    expect(() => parseChat({ ...body, [key]: 'x' })).toThrow();
    await expect(api.chat(req, { ...body, [key]: 'x' }, res)).rejects.toMatchObject({
      status: 400,
    });
  }
  expect(run).not.toHaveBeenCalled();
  await expect(new OrderController().chat(req, body, res)).rejects.toMatchObject({ status: 503 });
  await api.chat(req, body, res);
  expect(run).toHaveBeenCalledWith(
    { userId: 'u', customerId: 'c', sessionId: 's', token: 'test' },
    expect.objectContaining(body),
  );
  expect(res.status).toHaveBeenCalledWith(202);
});
