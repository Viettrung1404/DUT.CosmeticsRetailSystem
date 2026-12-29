import { PrismaAdminOrderRepository } from '../prisma-admin-order.repository';

describe('Xuất kho đơn nhiều món', () => {
  const run = async (batchesOf: Record<string, object[]>) => {
    const items = ['v1', 'v2'].map((v) => ({ id: `item-${v}`, productVariantId: v, productName: v, variantName: '', quantity: 2 }));
    const tx: any = {
      orderItem: { findMany: jest.fn().mockResolvedValue(items) },
      $queryRaw: jest.fn((_sql: TemplateStringsArray, _store: string, variant: string) => Promise.resolve(batchesOf[variant] ?? [])),
      batch: { update: jest.fn() },
      inventory: { update: jest.fn() },
      orderItemBatch: { createMany: jest.fn() },
      inventoryTransaction: { createMany: jest.fn(), create: jest.fn() },
    };
    const repo = new PrismaAdminOrderRepository({} as never);
    jest.spyOn(repo as any, 'lockInventories').mockResolvedValue(items.map((i) => ({ id: `inv-${i.productVariantId}`, product_variant_id: i.productVariantId, quantity: 10 })));
    await (repo as any).deductStockForShipping(tx, { id: 'o1', store_id: 's1', order_type: 'ONLINE', order_number: 'ORD1' }, 'u1');
    return tx;
  };
  const batch = (id: string) => [{ id, quantity: 10, expiry_date: new Date('2030-01-01') }];

  it('mỗi món ghi lô và lịch sử kho đúng một lần', async () => {
    const tx = await run({ v1: batch('b1'), v2: batch('b2') });
    expect(tx.orderItemBatch.createMany).toHaveBeenCalledTimes(1);
    expect(tx.orderItemBatch.createMany.mock.calls[0][0].data).toEqual([
      { orderItemId: 'item-v1', batchId: 'b1', quantity: 2 },
      { orderItemId: 'item-v2', batchId: 'b2', quantity: 2 },
    ]);
    expect(tx.inventoryTransaction.createMany).toHaveBeenCalledTimes(1);
    expect(tx.inventoryTransaction.createMany.mock.calls[0][0].data.map((t: any) => [t.productVariantId, t.quantity])).toEqual([['v1', -2], ['v2', -2]]);
    expect(tx.inventory.update).toHaveBeenCalledTimes(2);
  });

  it('món chưa có lô và món có lô không ghi lặp nhau', async () => {
    const tx = await run({ v2: batch('b2') });
    expect(tx.inventoryTransaction.create).toHaveBeenCalledTimes(1);
    expect(tx.inventoryTransaction.createMany.mock.calls[0][0].data).toHaveLength(1);
  });
});
