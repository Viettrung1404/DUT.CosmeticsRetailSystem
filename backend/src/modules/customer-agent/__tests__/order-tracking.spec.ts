import { trackOrder } from '../order-reads';
import { TrackingService } from '../../customer-commerce/application/tracking.service';
const at = new Date(8000);
const trip = {
  status: 'IN_TRANSIT',
  events: [{ status: 'PICKED_UP', occurredAt: at, receivedAt: new Date(9000) }],
  handedOverAt: null,
  deliveredAt: null,
  trackingUrl: 'secret',
};
test('ORD-04 separate order, shipment and event dates', async () => {
  const findFirst = jest.fn().mockResolvedValue({
    id: 'o',
    status: 'PARTIALLY_DELIVERED',
    shipments: [trip, { ...trip, status: 'DELIVERED', deliveredAt: at }],
  });
  const service = new TrackingService({
    order: { findFirst },
    setting: { findUnique: async () => null },
  } as never);
  const r = await trackOrder(service, 'X', 'o');
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: 'o', customerId: 'X' } }),
  );
  expect(r).toMatchObject({
    status: 'PARTIALLY_DELIVERED',
    shipments: [
      { status: 'IN_TRANSIT', deliveredAt: null, events: [{ occurredAt: at.toISOString() }] },
      { status: 'DELIVERED', deliveredAt: at.toISOString() },
    ],
  });
  expect(JSON.stringify(r)).not.toMatch(/secret|receivedAt|trackingUrl/);
  findFirst.mockResolvedValueOnce({ id: 'o', status: 'CONFIRMED', shipments: [] });
  expect((await trackOrder(service, 'X', 'o')).shipments).toEqual([]);
});
test.each([
  { id: 'y' },
  { shipments: undefined },
  { shipments: [{ ...trip, deliveredAt: 'bad' }] },
])('ORD-04 invalid service body', async (change) => {
  await expect(
    trackOrder(
      { get: async () => ({ id: 'o', status: 'DELIVERED', shipments: [], ...change }) } as never,
      'X',
      'o',
    ),
  ).rejects.toThrow();
});
