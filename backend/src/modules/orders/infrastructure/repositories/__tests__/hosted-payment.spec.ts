import { PrismaAdminOrderRepository } from '../prisma-admin-order.repository';

describe('Hosted SePay Test orders', () => {
  it('blocks shipment confirmation even for a verified test transaction', async () => {
    const payment = { paymentMethod: 'SEPAY', requestSnapshot: { mode: 'sandbox', hostedTest: true } };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'order', status: 'PENDING' }]),
      payment: { findFirst: jest.fn().mockResolvedValue(payment) },
      orderItem: { findMany: jest.fn() },
    };
    const repository = new PrismaAdminOrderRepository({
      transaction: (run: (client: typeof tx) => Promise<void>) => run(tx),
    } as any);
    await expect(repository.confirm({ orderId: 'order' } as any)).rejects.toThrow(
      'Đơn SePay thử nghiệm không được xác nhận giao hàng',
    );
    expect(tx.orderItem.findMany).not.toHaveBeenCalled();
  });
});
