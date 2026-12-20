const { hash } = require('bcrypt');
const { createHmac } = require('node:crypto');
const f = require('./fixtures.cjs');
const marker = 'live_contract_fixture';
const dates = {
  startDate: new Date('2020-01-01T00:00:00Z'),
  endDate: new Date('2099-01-01T00:00:00Z'),
};

async function requireSeed(db) {
  const setting = await db.setting.findUnique({ where: { key: marker } });
  if (setting?.value !== f.version) throw new Error('Run setup to install the expected contract fixtures.');
}

const passwordFor = (secret, persona) => createHmac('sha256', secret).update(persona).digest('hex');

async function seed(db, secret) {
  const current = await db.setting.findUnique({ where: { key: marker } });
  if (current) {
    await requireSeed(db);
    return 'already seeded';
  }
  const passwords = await Promise.all(Object.keys(f.people).map(async (persona) =>
    [persona, await hash(passwordFor(secret, persona), 10)]));
  const hashes = Object.fromEntries(passwords);
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.role.create({ data: { id: 6, name: 'Customer', displayName: 'Customer', dataScope: 'SELF' } });
    for (const [key, person] of Object.entries(f.people)) {
      const fullName = `Contract Customer ${key.toUpperCase()}`;
      await tx.user.create({ data: {
        id: person.userId, email: person.email, fullName, roleId: 6, emailVerified: true, passwordHash: hashes[key],
        customer: { create: { id: person.customerId, fullName, totalPoints: key === 'a' ? 100000 : 0 } },
      } });
    }
    await tx.category.create({ data: { ...f.category, name: 'Contract Skincare' } });
    await tx.brand.create({ data: { ...f.brand, name: 'Contract Brand' } });
    await tx.store.createMany({ data: Object.entries(f.stores).map(([key, store]) => ({
      ...store, name: `Contract ${key}`, address: 'Synthetic test address', city: 'Contract City', district: 'Contract District',
    })) });
    for (const { id, slug, name, ingredients, isActive } of Object.values(f.products)) {
      await tx.product.create({ select: { id: true }, data: {
        id, slug, name, sku: slug.toUpperCase(), isActive, brandId: f.brand.id, categoryId: f.category.id,
        basePrice: Object.values(f.variants).find((v) => f.products[v.product].id === id).price,
        option1Name: 'Size',
        ingredients: { create: ingredients.map((ingredientName, i) => ({ ingredientName, isKeyIngredient: i === 0 })) },
      } });
    }
    for (const v of Object.values(f.variants)) {
      await tx.productVariant.create({ data: {
        id: v.id, sku: v.sku, productId: f.products[v.product].id, price: v.price, costPrice: 10000,
        option1Value: v.size, stockQuantity: Object.values(v.stock).reduce((sum, amount) => sum + amount, 0),
        inventory: { create: Object.entries(v.stock).map(([store, quantity]) => ({ storeId: f.stores[store].id, quantity })) },
      } });
    }
    await tx.promotion.create({ data: {
      id: f.promotion.id, name: 'Contract line promotion', type: 'FIXED_AMOUNT', value: f.promotion.discount,
      applicableProducts: [f.products[f.promotion.product].id], ...dates,
    } });
    await tx.coupon.createMany({ data: Object.values(f.coupons).map((coupon) => ({
      id: coupon.id, code: coupon.code, discountType: 'FIXED_AMOUNT', discountValue: coupon.discount,
      customerId: coupon.owner && f.people[coupon.owner].customerId,
      ...dates, endDate: coupon.expired ? new Date('2021-01-01T00:00:00Z') : dates.endDate,
    })) });
    const policy = await tx.returnPolicyVersion.create({ data: {
      versionName: 'CONTRACT-v1', effectiveFrom: dates.startDate,
      rules: { create: { reasonCode: 'DEFECTIVE', windowDays: 30 } },
    } });
    for (const [owner, order] of Object.entries(f.orders)) {
      const { price, id: variantId } = f.variants.exact;
      await tx.order.create({ data: {
        id: order.id, orderNumber: order.number, storeId: f.stores.east.id, customerId: f.people[owner].customerId,
        status: order.status, orderType: 'ONLINE', subtotal: price * 2, totalAmount: price * 2,
        policyVersionId: policy.id,
        items: { create: { id: order.itemId, productVariantId: variantId, productName: f.products.full.name,
          variantName: '30ml', quantity: 2, unitPrice: price, unitCost: 10000, totalPrice: price * 2 } },
        shipments: { create: { id: order.shipmentId, shipmentCode: order.number + '-SHIP',
          carrierCode: 'MOCK', status: owner === 'a' ? 'DELIVERED' : 'IN_TRANSIT',
          deliveredAt: owner === 'a' ? now : null } },
      } });
    }
    await tx.setting.createMany({ data: [
      { key: 'loyalty_config', value: { point_value_vnd: 1, point_rate: 100 } },
      { key: marker, value: f.version },
    ] });
  }, { timeout: 20000 });
  return 'seeded';
}

async function setDrift(db, stage) {
  await requireSeed(db);
  const t1 = stage === 't1';
  await db.$transaction([
    db.inventory.update({ where: { storeId_productVariantId: {
      storeId: f.stores.east.id, productVariantId: f.variants.exact.id,
    } }, data: { quantity: t1 ? f.drift.eastStock : f.variants.exact.stock.east } }),
    db.productVariant.update({ where: { id: f.variants.exact.id },
      data: { price: t1 ? f.drift.price : f.variants.exact.price } }),
    db.coupon.update({ where: { id: f.coupons.public.id }, data: { isActive: !t1 } }),
  ]);
}

module.exports = { passwordFor, requireSeed, seed, setDrift };
