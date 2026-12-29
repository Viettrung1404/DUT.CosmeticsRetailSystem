import { eligibleOrder } from '../order-reads';
import { RmaEligibilityService } from '../../returns/application/services/rma-eligibility.service';
const day = 86400000;
function setup() {
  const rule = {
    reasonCode: 'CHANGE_OF_MIND',
    windowDays: 7,
    requiresOriginalSeal: true,
    maxUsagePercentage: 0,
    shippingFeeBearer: 'CUSTOMER',
    requiresEvidenceVideo: false,
    requiresEvidenceImage: true,
    allowStoreDropoff: true,
    allowCarrierPickup: true,
    requiresManualReview: false,
  };
  const rules = [
    rule,
    { ...rule, reasonCode: 'DAMAGED_IN_TRANSIT', windowDays: 2 },
    { ...rule, categoryId: 'b', windowDays: 2 },
  ];
  const order = {
    id: 'o',
    customerId: 'X',
    status: 'DELIVERED',
    shipments: [],
    updatedAt: new Date(0),
    items: ['a', 'b', 'c'].map((id) => ({
      id,
      quantity: 3,
      variant: { product: { categoryId: id } },
      unitPrice: 500,
      productName: 'Test',
      variantName: 'A',
    })),
    policyVersion: { rules },
  };
  const findFirst = jest.fn().mockResolvedValue(order),
    findMany = jest.fn().mockResolvedValue([
      {
        items: [
          { orderItemId: 'a', quantity: 1 },
          { orderItemId: 'c', quantity: 3 },
        ],
      },
    ]);
  return {
    order,
    findFirst,
    findMany,
    service: new RmaEligibilityService({
      order: { findFirst },
      returnOrder: { findMany },
    } as never),
  };
}
test('ORD-05 owned query, per-line reasons, exact expiry and partial returns', async () => {
  const { service, findFirst, findMany, order } = setup();
  const check = (t: number) => eligibleOrder(service, 'X', 'o', new Date(t));
  const r = await check(day * 5);
  expect(findFirst.mock.calls[0][0].where).toEqual({ id: 'o', customerId: 'X' });
  expect(findMany.mock.calls[0][0].where).toMatchObject({
    orderId: 'o',
    customerId: 'X',
    status: { notIn: ['REJECTED', 'CANCELLED'] },
  });
  expect(r.items).toMatchObject([
    {
      isEligible: true,
      availableReturnQuantity: 2,
      allowedRules: [{ reasonCode: 'CHANGE_OF_MIND', daysRemaining: 2 }],
    },
    { isEligible: false, ineligibleReason: 'RETURN_WINDOW_EXPIRED' },
    { isEligible: false, ineligibleReason: 'DUPLICATE_RMA_PENDING' },
  ]);
  expect(JSON.stringify(r)).not.toMatch(/orderItemId|unitPrice|sku|thumbnail/);
  expect((await check(2 * day)).items[1].allowedRules.map((r) => r.daysRemaining)).toEqual([0, 0]);
  expect((await check(2 * day + 1)).items[1].allowedRules).toEqual([]);
  order.policyVersion.rules = [];
  await expect(check(day)).rejects.toThrow();
  order.status = 'PROCESSING';
  expect((await check(day)).items[0].ineligibleReason).toBe('ORDER_NOT_DELIVERED');
});
test.each(['remaining', 'duplicate reason', 'label', 'pending'])(
  'P06 ORD-05 reject inconsistent %s before caching',
  async (mode) => {
    const { service } = setup();
    const data = await service.checkOwned('o', 'X', new Date(5 * day));
    const [first, , last] = data.data.items;
    if (mode === 'remaining') first.availableReturnQuantity = first.purchasedQuantity;
    if (mode === 'duplicate reason') first.allowedRules.push({ ...first.allowedRules[0] });
    if (mode === 'label') first.productName = '//example.test/tracking';
    if (mode === 'pending') last.availableReturnQuantity = 1;
    jest.spyOn(service, 'checkOwned').mockResolvedValueOnce(data);
    await expect(eligibleOrder(service, 'X', 'o')).rejects.toThrow();
  },
);
test('ORD-05 detect wrong, repeated and missing lines independent of order', async () => {
  const { service } = setup();
  const result = await service.checkOwned('o', 'X', new Date(5 * day));
  const spy = jest.spyOn(service, 'checkOwned');
  const call = () => eligibleOrder(service, 'X', 'o', new Date());
  const [a, b, c] = result.data.items;
  for (const items of [[a], [a, a, c], [a, b, c, c]]) {
    spy.mockResolvedValueOnce({ ...result, data: { ...result.data, items } });
    await expect(call()).rejects.toThrow();
  }
  spy.mockResolvedValueOnce({ ...result, data: { ...result.data, items: [c, a, b] } });
  expect((await call()).items[0].isEligible).toBe(true);
});
