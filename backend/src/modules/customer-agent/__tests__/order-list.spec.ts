import { listOrders } from '../order-reads';
import { GetCustomerOrdersUseCase } from '../../orders/application/use-cases/get-customer-orders.use-case';
import { PrismaOrderRepository } from '../../orders/infrastructure/repositories/prisma-order.repository';
test.each([0, 2, 7])('ORD-02 list %i bound at source', async (n) => {
  const rows = Array.from({ length: n }, (_, i) => ({
    id: 'row' + i,
    customerId: 'X',
    createdAt: new Date(10000 - i),
    status: 'DELIVERED',
    shippingAddress: 'private',
    orderNumber: 'secret',
  }));
  const order = {
    findMany: jest.fn(({ take }) => Promise.resolve(rows.slice(0, take))),
    count: jest.fn().mockResolvedValue(n),
  };
  const useCase = new GetCustomerOrdersUseCase(new PrismaOrderRepository({ order } as never));
  const list = await listOrders(useCase, 'X');
  expect(order.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { customerId: 'X' },
      skip: 0,
      take: 5,
      orderBy: { createdAt: 'desc' },
    }),
  );
  expect(order.count).toHaveBeenCalledWith({ where: { customerId: 'X' } });
  expect(list).toHaveLength(Math.min(n, 5));
  expect(JSON.stringify(list)).not.toMatch(/private|secret/);
});
test('ORD-02 malformed list cannot issue options', async () => {
  for (const orders of [
    [{ id: 'Y', customerId: 'Y' }],
    Array(6).fill({ id: 'x', customerId: 'X' }),
  ])
    await expect(listOrders({ execute: async () => ({ orders }) } as never, 'X')).rejects.toThrow();
});
