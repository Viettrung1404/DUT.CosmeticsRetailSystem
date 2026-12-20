const id = (number) => `c0710000-0000-4000-8000-${String(number).padStart(12, '0')}`;

const fixtures = {
  version: 'glowup-live-contract-v1',
  query: 'Contract Serum',
  category: { id: id(1), slug: 'contract-skincare' },
  brand: { id: id(2), slug: 'contract-brand' },
  stores: {
    east: { id: id(10), code: 'CONTRACT_EAST', type: 'STORE' },
    west: { id: id(11), code: 'CONTRACT_WEST', type: 'STORE' },
    warehouse: { id: id(12), code: 'STORE_ONLINE', type: 'WAREHOUSE' },
  },
  people: {
    a: { userId: id(20), customerId: id(21), email: 'contract-a@example.test' },
    b: { userId: id(22), customerId: id(23), email: 'contract-b@example.test' },
  },
  products: {
    full: { id: id(30), slug: 'contract-serum-full', name: 'Contract Serum Full',
      evidence: 'synthetic_full_manifest', ingredients: ['Aqua', 'Glycerin', 'Niacinamide'] },
    partial: { id: id(31), slug: 'contract-serum-partial', name: 'Contract Serum Partial',
      evidence: 'partial', ingredients: ['Panthenol'] },
    missing: { id: id(32), slug: 'contract-serum-missing', name: 'Contract Serum Missing',
      evidence: 'missing', ingredients: [] },
    inactive: { id: id(33), slug: 'contract-serum-inactive', name: 'Contract Serum Inactive',
      evidence: 'missing', ingredients: [], isActive: false },
  },
  variants: {
    exact: { id: id(40), product: 'full', sku: 'CONTRACT-FULL-30', price: 100000, size: '30ml',
      stock: { east: 10, west: 3, warehouse: 20 } },
    above: { id: id(41), product: 'full', sku: 'CONTRACT-FULL-50', price: 100001, size: '50ml',
      stock: { east: 5, west: 5, warehouse: 5 } },
    zero: { id: id(42), product: 'partial', sku: 'CONTRACT-PARTIAL-30', price: 80000, size: '30ml',
      stock: { east: 0, west: 4, warehouse: 4 } },
    warehouseOnly: { id: id(43), product: 'missing', sku: 'CONTRACT-MISSING-30', price: 90000, size: '30ml',
      stock: { warehouse: 6 } },
    inactive: { id: id(44), product: 'inactive', sku: 'CONTRACT-INACTIVE-30', price: 20000, size: '30ml',
      stock: { east: 4 } },
  },
  promotion: { id: id(50), discount: 5000, product: 'partial' },
  coupons: {
    public: { id: id(51), code: 'CONTRACT-PUBLIC', discount: 10000 },
    privateA: { id: id(52), code: 'CONTRACT-A-ONLY', discount: 20000, owner: 'a' },
    expired: { id: id(53), code: 'CONTRACT-EXPIRED', discount: 15000, expired: true },
  },
  orders: {
    a: { id: id(60), itemId: id(62), shipmentId: id(64), number: 'CONTRACT-ORDER-A', status: 'DELIVERED' },
    b: { id: id(61), itemId: id(63), shipmentId: id(65), number: 'CONTRACT-ORDER-B', status: 'SHIPPING' },
  },
  absentId: id(99),
  guestSession: id(70),
  budget: 100000,
  drift: { price: 120000, eastStock: 0 },
};

module.exports = fixtures;
