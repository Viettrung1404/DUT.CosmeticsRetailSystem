const assert = require('node:assert/strict');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { decode, sign } = require('jsonwebtoken');
const { origin: defaultOrigin, output, withDatabase } = require('./environment.cjs');
const { passwordFor } = require('./seed.cjs');
const f = require('./fixtures.cjs');

const privateKey = /password|token|secret|session|authorization|cookie|ipaddress|email|phone|address|fullName|tracking(?:Code|Url)|carrierMetadata/i;
const redact = (value) => {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .map(([key, entry]) => [key, privateKey.test(key) ? '[redacted]' : redact(entry)]));
};

async function counters() {
  return withDatabase(async (db) => {
    const [counts] = await db.$queryRaw`SELECT
      (SELECT count(*)::int FROM orders) AS orders,
      (SELECT count(*)::int FROM inventory_reservations) AS reservations,
      (SELECT count(*)::int FROM shipping_quotes) AS quotes,
      (SELECT count(*)::int FROM coupon_usage) AS "couponUsages",
      (SELECT count(*)::int FROM payments) AS payments,
      (SELECT count(*)::int FROM outbox_events) AS outbox,
      (SELECT count(*)::int FROM email_outbox) AS email`;
    return counts;
  });
}

async function validate(secrets, drift, { origin = defaultOrigin, evidenceDir = output } = {}) {
  const results = [];
  const evidence = [];
  const auth = {};
  const deniedLog = resolve(output, 'egress-denied.log');
  const denied = () => existsSync(deniedLog) ? readFileSync(deniedLog, 'utf8').trim().split('\n').length : 0;
  const deniedBefore = denied();
  const before = await counters();
  const credentials = (persona) => {
    const credential = auth[persona]?.accessToken;
    assert.equal(typeof credential, 'string', `Expected login credential for ${persona}`);
    return credential;
  };
  async function request(label, method, route, { status = 200, payload, token, guest, scope = 'public' } = {}) {
    const headers = { accept: 'application/json' };
    if (payload) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    if (guest) headers['x-session-id'] = guest;
    const started = performance.now();
    let response;
    let body;
    try {
      response = await fetch(origin + '/api/v1' + route, {
        method, headers, body: payload && JSON.stringify(payload),
        redirect: 'error', signal: AbortSignal.timeout(6000),
      });
      body = await response.json();
    } finally {
      const authPath = route.startsWith('/auth/');
      evidence.push({
        label, method, path: '/api/v1' + route, scope,
        ...(payload ? { requestBody: authPath ? '[redacted]' : redact(payload) } : {}),
        status: response?.status ?? null, elapsedMs: Math.round((performance.now() - started) * 100) / 100,
        responseBody: authPath && response?.ok ? { statusCode: body?.statusCode, success: body?.success } : redact(body),
      });
    }
    assert.equal(response.status, status, `HTTP status for ${label}`);
    assert.equal(body.statusCode, status, `Envelope statusCode for ${label}`);
    assert.equal(body.success, status < 400, `Envelope success for ${label}`);
    if (status >= 400) {
      assert.equal(body.data, undefined, `Error payload must omit data for ${label}`);
      if (status === 403 || status === 404) {
        for (const privateValue of [f.people.b.customerId, f.people.b.email, f.orders.b.number, f.orders.b.shipmentId]) {
          assert.ok(!JSON.stringify(body).includes(privateValue), `Private fixture field in denial for ${label}`);
        }
      }
    }
    return body.data;
  }
  const get = (label, path, options) => request(label, 'GET', path, options);
  const post = (label, path, payload, options) => request(label, 'POST', path, { ...options, payload });
  async function check(label, fn) {
    const attempts = evidence.length;
    try {
      await fn();
      results.push({ label, passed: true, attempts: evidence.length - attempts });
    } catch (error) {
      results.push({ label, passed: false, attempts: evidence.length - attempts,
        reason: error instanceof assert.AssertionError ? error.message : error.name,
        ...(typeof error.expected === 'number' && typeof error.actual === 'number'
          ? { expected: error.expected, actual: error.actual } : {}) });
    }
  }
  const scope = (persona) => ({ token: credentials(persona), scope: persona });
  const availability = (v) => `/customer/products/${f.products[v.product].id}/availability?variantId=${v.id}`;
  const orderPath = (owner, route) => `/orders/${f.orders[owner].id}/${route}`;
  const line = (v, quantity = 1) => ({ variantId: v.id, quantity });
  const preview = (v, store = f.stores.east, quantity = 1, couponCode) => ({
    storeId: store.id, items: [line(v, quantity)], usePoints: 0, ...(couponCode ? { couponCode } : {}),
  });
  const coupon = (c, v = f.variants.exact) => ({ code: c.code, items: [line(v)], usePoints: 0 });
  function assertQuote(quoted, input, expected) {
    assert.equal(quoted.storeId, input.storeId);
    assert.deepEqual(quoted.items.map(({ variantId, quantity }) => ({ variantId, quantity })), input.items);
    assert.deepEqual(quoted.items.map(({ productVariantId }) => productVariantId), input.items.map(({ variantId }) => variantId));
    assert.equal(quoted.reservation, false);
    assert.equal(quoted.pointsUsed, 0);
    assert.equal(quoted.pointsDiscount, 0);
    assert.equal(quoted.totalAmount - quoted.shippingFee, expected);
    assert.equal(quoted.subtotal - quoted.lineDiscount - quoted.couponDiscount, expected);
    assert.equal(quoted.items.reduce((sum, row) => sum + row.cashValue, 0), expected);
    assert.match(quoted.quoteVersion, /^[0-9a-f]{64}$/);
    assert.ok(Number.isFinite(Date.parse(quoted.calculatedAt)));
  }
  try {
    await drift('t0');
    await check('ready', async () => assert.equal((await get('ready', '/health/ready')).status, 'ready'));
    for (const [persona, person] of Object.entries(f.people)) {
      await check(`login ${persona} and session principal`, async () => {
        auth[persona] = await post(`login ${persona}`, '/auth/login', {
          email: person.email, password: passwordFor(secrets.CONTRACT_PASSWORD, persona),
        }, { scope: persona });
        assert.equal(auth[persona].user.id, person.userId);
        assert.equal(typeof auth[persona].refreshToken, 'string');
        assert.equal(typeof decode(credentials(persona)).sid, 'string');
        assert.equal((await get(`me ${persona}`, '/auth/me', scope(persona))).id, person.userId);
      });
    }
    await check('invalid bearer', () => get('invalid bearer', '/auth/me', { token: 'invalid', status: 401, scope: 'invalid' }));
    await check('expired bearer on genuine session', async () => {
      const claims = decode(credentials('a'));
      const expired = sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 }, secrets.JWT_SECRET, { algorithm: 'HS256' });
      await get('expired bearer', '/auth/me', { token: expired, status: 401, scope: 'expired' });
    });
    await check('lexical suggestion active filtering', async () => {
      const hits = await get('suggest', `/customer/products/suggest?q=${encodeURIComponent(f.query)}&limit=8`);
      assert.ok(hits.some((row) => row.id === f.products.full.id && row.slug === f.products.full.slug));
      assert.ok(!hits.some((row) => row.id === f.products.inactive.id));
    });
    for (const [key, product] of Object.entries(f.products)) {
      await check(`detail ${key}`, async () => {
        const detail = await get(`detail ${key}`, `/customer/products/${product.slug}`, { status: key === 'inactive' ? 404 : 200 });
        if (key === 'inactive') return;
        assert.equal(detail.id, product.id);
        assert.equal(detail.slug, product.slug);
        assert.equal(detail.isActive, true);
        assert.deepEqual(detail.variants.map((v) => v.id).sort(),
          Object.values(f.variants).filter((v) => v.product === key).map((v) => v.id).sort());
        assert.deepEqual(detail.ingredients.map((row) => row.ingredientName).sort(), [...product.ingredients].sort());
      });
    }
    await check('directory contains only stores', async () => {
      const rows = await get('directory', '/stores');
      assert.deepEqual(rows.map((r) => r.id).sort(), [f.stores.east.id, f.stores.west.id].sort());
      const store = await get('store detail', `/stores/${f.stores.east.id}`);
      assert.equal(store.id, f.stores.east.id);
      if (store.type !== undefined) assert.equal(store.type, 'STORE');
      await get('warehouse directory denial', `/stores/${f.stores.warehouse.id}`, { status: 404 });
    });
    for (const key of ['exact', 'zero', 'warehouseOnly']) {
      const variant = f.variants[key];
      await check(`inventory ${key}`, async () => {
        const rows = await get(`inventory ${key}`, availability(variant));
        for (const [name, store] of Object.entries(f.stores)) {
          const row = rows.find((entry) => entry.id === store.id);
          assert.equal(row.available, variant.stock[name] ?? 0);
        }
        await withDatabase(async (db) => {
          const row = await db.inventory.findUnique({ where: { storeId_productVariantId: {
            storeId: f.stores.east.id, productVariantId: variant.id,
          } }, select: { quantity: true } });
          assert.equal(row?.quantity, variant.stock.east);
        });
      });
    }
    await check('mismatched product and variant', () => get('mismatched product/variant',
      `/customer/products/${f.products.full.id}/availability?variantId=${f.variants.zero.id}`, { status: 404 }));
    await check('inactive product availability', () => get('inactive availability', availability(f.variants.inactive), { status: 404 }));
    await check('exact and over-budget price with shipping excluded', async () => {
      for (const v of [f.variants.exact, f.variants.above]) {
        const input = preview(v);
        const quoted = await post(`preview ${v.sku}`, '/orders/preview', input, scope('a'));
        assertQuote(quoted, input, v.price);
        assert.equal(quoted.shippingFee, 30000);
        assert.equal(v.price <= f.budget, v === f.variants.exact);
      }
    });
    await check('omitted points defaults to zero', async () => {
      const input = preview(f.variants.exact);
      delete input.usePoints;
      assertQuote(await post('preview defaults points', '/orders/preview', input, scope('a')), input, f.budget);
    });
    await check('promotion plus coupon and explicit two-line selection echo', async () => {
      const input = preview(f.variants.exact, f.stores.west, 2, f.coupons.public.code);
      input.items.push(line(f.variants.zero));
      const quoted = await post('basket with promotion and coupon', '/orders/preview', input, scope('a'));
      assertQuote(quoted, input, 265000);
      assert.equal(quoted.couponId, f.coupons.public.id);
      assert.equal(quoted.couponDiscount, 10000);
      assert.equal(quoted.lineDiscount, 5000);
      assert.equal(quoted.shippingFee, 15000);
    });
    await check('invalid quantity', () => post('quantity > 99', '/orders/preview',
      preview(f.variants.exact, f.stores.east, 100), { ...scope('a'), status: 400 }));
    await check('zero and missing stock reject checkout at selected store', async () => {
      for (const v of [f.variants.zero, f.variants.warehouseOnly]) {
        await post(`shortage ${v.sku}`, '/orders/preview', preview(v), { ...scope('a'), status: 400 });
      }
    });
    await check('raw preview currently accepts a stocked warehouse', async () => {
      const input = preview(f.variants.warehouseOnly, f.stores.warehouse);
      assertQuote(await post('raw warehouse preview', '/orders/preview', input, scope('a')), input, f.variants.warehouseOnly.price);
    });
    await check('guest context', async () => {
      const input = { items: [line(f.variants.exact)], usePoints: 0 };
      await post('guest on customer route', '/orders/preview', preview(f.variants.exact), { status: 401, scope: 'guest' });
      await post('guest without session', '/guest/orders/preview', input, { status: 400, scope: 'guest' });
      const quoted = await post('guest session preview', '/guest/orders/preview', input, { guest: f.guestSession, scope: 'guest' });
      assertQuote(quoted, { ...input, storeId: f.stores.warehouse.id }, 100000);
      await post('guest explicit store denied', '/guest/orders/preview', preview(f.variants.exact),
        { guest: f.guestSession, status: 400, scope: 'guest' });
    });
    for (const [persona, c, expected] of [
      ['a', f.coupons.public, true], ['a', f.coupons.privateA, true],
      ['b', f.coupons.privateA, false], ['a', f.coupons.expired, false],
    ]) {
      await check(`coupon ${c.code} as ${persona}`, async () => {
        const verdict = await post(`coupon ${c.code} as ${persona}`, '/coupons/validate', coupon(c), scope(persona));
        assert.equal(verdict.valid, expected);
        assert.equal(verdict.reasonCode, expected ? null : 'COUPON_OR_SELECTION_NOT_AVAILABLE');
        if (expected) assert.equal(verdict.couponDiscount, c.discount);
      });
    }
    await check('checkout uses authenticated coupon owner', async () => {
      const input = preview(f.variants.exact, f.stores.east, 1, f.coupons.privateA.code);
      assertQuote(await post('A private quote', '/orders/preview', input, scope('a')), input, 80000);
      await post('B private quote denied', '/orders/preview', input, { ...scope('b'), status: 400 });
    });
    for (const owner of ['a', 'b']) {
      await check(`tracking and return eligibility for ${owner}`, async () => {
        const order = f.orders[owner];
        const tracking = await get(`tracking ${owner}`, orderPath(owner, 'tracking'), scope(owner));
        assert.equal(tracking.id, order.id);
        assert.equal(tracking.status, order.status);
        assert.equal(tracking.shipments[0].status, owner === 'a' ? 'DELIVERED' : 'IN_TRANSIT');
        const rma = await get(`return ${owner}`, orderPath(owner, 'return-eligibility'), scope(owner));
        assert.equal(rma.orderId, order.id);
        assert.equal(rma.isEligible, owner === 'a');
        assert.equal(rma.items[0].orderItemId, order.itemId);
        assert.equal(rma.items[0].availableReturnQuantity, owner === 'a' ? 2 : 0);
        if (owner === 'b') assert.deepEqual(rma.ineligibleReasons, ['ORDER_NOT_DELIVERED']);
      });
    }
    await check('ownership denial and unknown order', async () => {
      await get('A tracking B', orderPath('b', 'tracking'), { ...scope('a'), status: 404 });
      await get('unknown tracking', `/orders/${f.absentId}/tracking`, { ...scope('a'), status: 404 });
      await get('A return B', orderPath('b', 'return-eligibility'), { ...scope('a'), status: 403 });
      await get('unknown return', `/orders/${f.absentId}/return-eligibility`, { ...scope('a'), status: 404 });
      await get('guest tracking', orderPath('a', 'tracking'), { scope: 'guest', status: 401 });
    });
    await check('T0 to T1 stock, price and coupon drift', async () => {
      await drift('t1');
      const v = f.variants.exact;
      const rows = await get('T1 stock', availability(v));
      assert.equal(rows.find((row) => row.id === f.stores.east.id).available, 0);
      await post('T1 east preview no stock', '/orders/preview', preview(v), { ...scope('a'), status: 400 });
      const west = preview(v, f.stores.west);
      assertQuote(await post('T1 west price', '/orders/preview', west, scope('a')), west, f.drift.price);
      const verdict = await post('T1 coupon', '/coupons/validate', coupon(f.coupons.public), scope('a'));
      assert.equal(verdict.valid, false);
    });
    await check('refresh session and logout revocation', async () => {
      const renewed = await post('refresh B', '/auth/refresh-token', { refreshToken: auth.b.refreshToken }, { scope: 'b' });
      await get('previous B bearer after rotation', '/auth/me', { token: auth.b.accessToken, status: 401, scope: 'b' });
      assert.equal((await get('me with rotated session', '/auth/me', { token: renewed.accessToken, scope: 'b' })).id, f.people.b.userId);
      await post('logout B', '/auth/logout', { refreshToken: renewed.refreshToken }, { scope: 'b' });
      await get('revoked B bearer', '/auth/me', { token: renewed.accessToken, status: 401, scope: 'b' });
    });
  } finally {
    await drift('t0');
    const after = await counters();
    await check('commerce reads leave persisted side effects unchanged', () => assert.deepEqual(after, before));
    const egressAttemptsDenied = denied() - deniedBefore;
    await check('no outbound socket attempts observed', () => assert.equal(egressAttemptsDenied, 0));
    const failed = results.filter((test) => !test.passed);
    const sorted = evidence.map((row) => row.elapsedMs).sort((a, b) => a - b);
    const percentile = (p) => sorted[Math.ceil(sorted.length * p) - 1];
    const summary = {
      fixture: f.version, origin, capturedAt: new Date().toISOString(), passed: results.length - failed.length,
      failed: failed.length, physicalHttpAttempts: evidence.length, p50Ms: percentile(.5), p95Ms: percentile(.95),
      egressAttemptsDenied, before, after, results,
    };
    writeFileSync(resolve(evidenceDir, 'http-evidence.jsonl'), evidence.map((row) => JSON.stringify(row)).join('\n') + '\n');
    writeFileSync(resolve(evidenceDir, 'http-summary.json'), JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify({ ...summary, results: failed }, null, 2));
    if (failed.length) process.exitCode = 1;
  }
}

module.exports = { validate };
