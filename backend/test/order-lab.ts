import { WishlistService } from '@modules/customer-commerce/application/wishlist.service';
import { CustomerCommands } from '@modules/customer-commerce/infrastructure/commands';
import { PublicCatalogService } from '@modules/products/application/services/public-catalog.service';
import {
  WishController,
  WISH_RUNTIME,
  WishRuntime,
} from '@modules/customer-agent/wishlist.controller';
import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Body, Controller, Get, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { CustomerContextService } from '@core/services/customer-context.service';
import { OrderQueryDto } from '@modules/orders/presentation/dtos/order-query.dto';
import { JwtAuthGuard } from '@core/guards/jwt-auth.guard';
import { Public } from '@core/decorators/public.decorator';
import { CorrelationIdMiddleware } from '@core/middlewares/correlation-id.middleware';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { PrismaPermissionRepository } from '@modules/permissions/infrastructure/persistence/prisma-permission.repository';
import { JwtTokenService } from '@modules/auth/infrastructure/adapters/jwt.service';
import { PrismaUserSessionRepository } from '@modules/auth/infrastructure/persistence/prisma-user-session.repository';
import { GetCustomerOrdersUseCase } from '@modules/orders/application/use-cases/get-customer-orders.use-case';
import { PrismaOrderRepository } from '@modules/orders/infrastructure/repositories/prisma-order.repository';
import { TrackingService } from '@modules/customer-commerce/application/tracking.service';
import { RmaEligibilityService } from '@modules/returns/application/services/rma-eligibility.service';
import { OrderController, PRIVATE_ORDERS } from '@modules/customer-agent/order.controller';
import { orderBinding, OrderRecovery, PrivateOrders } from '@modules/customer-agent/order-runtime';
import { agentApp, seed } from './agent-fixture';
import type { lab } from './agent-lab';

export async function orderLab(
  env: Awaited<ReturnType<typeof lab>>,
  key = randomBytes(32).toString('hex'),
  web = false,
  wishlist?: (jwt: JwtTokenService) => WishRuntime[],
  invalidateWish?: (scope: { userId: string; id?: string; except?: string }) => Promise<void>,
  secret = randomBytes(32).toString('hex'),
) {
  if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_URL) throw Error('isolated lab only');
  const { db, redis } = env;
  const config = new ConfigService({
    JWT_SECRET: secret,
    JWT_EXPIRES_IN: '10m',
  });
  const jwt = new JwtTokenService(config);
  // Record categories and row counts only, never SQL, query arguments or records.
  const audit = {
    auth: 0,
    owners: 0,
    lists: 0,
    details: 0,
    matched: 0,
    writes: 0,
    faq: 0,
    unscoped: 0,
  };
  const faults = { enabled: true, redis: false, logout: false, auth: false };
  const prisma = db.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!/^(find|count|groupBy|aggregate)/.test(operation)) audit.writes++;
          if (model === 'UserSession') {
            audit.auth++;
            if (faults.auth) throw Error('ORDER_CANARY');
          }
          if (model === 'Faq') audit.faq++;
          const result = await query(args);
          if (model === 'Order') {
            const { where, select } = args as {
              where?: { customerId?: string };
              select?: Record<string, unknown>;
            };
            if (!where?.customerId) audit.unscoped++;
            if (operation === 'findFirst') {
              audit.details++;
              if (result) audit.matched++;
            } else if (select?.id && Object.keys(select).length === 1) audit.owners++;
            else audit.lists++;
          }
          return result;
        },
      },
    },
  }) as unknown as PrismaService;
  const identity = new JwtAuthGuard(
    new Reflector(),
    config,
    prisma,
    new GetUserEffectivePermissionsUseCase(new PrismaPermissionRepository(prisma)),
  );
  const sample = await seed(db);
  const storeId = sample.zero.storeId;
  const delivery = new Date(Date.now() - 5 * 86400000);
  const category = await db.category.create({ data: { name: 'Lab', slug: randomUUID() } });
  const variant = await db.productVariant.create({
    data: {
      sku: randomUUID(),
      price: 10,
      costPrice: 5,
      product: {
        create: {
          sku: randomUUID(),
          slug: randomUUID(),
          basePrice: 10,
          name: 'Shared',
          categoryId: category.id,
        },
      },
    },
  });
  const policy = await db.returnPolicyVersion.create({
    data: {
      versionName: randomUUID(),
      effectiveFrom: delivery,
      rules: {
        create: [
          { reasonCode: 'CHANGE_OF_MIND', windowDays: 7 },
          { reasonCode: 'DAMAGED_IN_TRANSIT', windowDays: 2 },
          { reasonCode: 'CHANGE_OF_MIND', categoryId: category.id, windowDays: 2 },
        ],
      },
    },
  });
  for (const id of [1, 6])
    await db.role.upsert({
      where: { id },
      update: {},
      create: { id, name: 'lab' + id, displayName: 'Lab' },
    });
  async function account(label: string, n: number, roleId = 6) {
    const user = await db.user.create({
      data: {
        roleId,
        fullName: 'Test ' + label,
        email: randomUUID() + '@example.test',
        emailVerified: true,
        status: 'ACTIVE',
        customer: { create: { fullName: 'Test ' + label } },
      },
      include: { customer: true },
    });
    const customerId = user.customer!.id;
    const orders: string[] = [];
    for (let i = 0; i < n; i++) {
      const first = label === 'X' && i === 0;
      const order = await db.order.create({
        data: {
          customerId,
          storeId,
          orderNumber: 'CANARY-' + randomUUID(),
          orderType: 'ONLINE',
          subtotal: 30,
          totalAmount: 30,
          policyVersionId: policy.id,
          status: first ? 'DELIVERED' : label === 'Y' ? 'SHIPPING' : 'CONFIRMED',
          createdAt: new Date(Date.now() - (8 + i * 2 - (label === 'Y' ? 1 : 0)) * 86400000),
          shippingAddress: {
            recipientName: 'ORDER_CANARY',
            phone: '0900000234',
            addressLine: 'ORDER_CANARY',
            city: 'ORDER_CANARY',
            street: 'ORDER_CANARY',
          },
          note: 'ORDER_CANARY',
          items: {
            create: (first ? [sample.b30.id, variant.id, sample.b15.id] : [sample.b30.id]).map(
              (productVariantId) => ({
                productVariantId,
                productName: 'Shared',
                variantName: 'Lab',
                quantity: 3,
                unitPrice: 10,
                unitCost: 5,
                totalPrice: 30,
              }),
            ),
          },
        },
        include: { items: true },
      });
      orders.push(order.id);
      if (first) {
        for (const status of ['DELIVERED', 'IN_TRANSIT']) {
          await db.shipment.create({
            data: {
              orderId: order.id,
              shipmentCode: randomUUID(),
              status,
              carrierCode: 'LAB',
              trackingUrl: 'https://example.test/CANARY',
              createdAt: new Date(delivery.getTime() + (status === 'DELIVERED' ? 0 : 1000)),
              deliveredAt: status === 'DELIVERED' ? delivery : null,
              events: {
                create: { carrierCode: 'LAB', eventId: randomUUID(), occurredAt: delivery, status },
              },
            },
          });
        }
        await db.returnOrder.create({
          data: {
            returnCode: randomUUID(),
            customerId,
            storeId,
            orderId: order.id,
            reason: 'Lab',
            status: 'SUBMITTED',
            returnType: 'RETURN',
            items: {
              create: order.items
                .filter((v) => v.productVariantId !== variant.id)
                .map((v) => ({
                  orderItemId: v.id,
                  productVariantId: v.productVariantId,
                  quantity: v.productVariantId === sample.b30.id ? 1 : 3,
                })),
            },
          },
        });
      }
    }
    return { user, customerId, orders };
  }
  async function issue(a: Awaited<ReturnType<typeof account>>) {
    const refreshToken = randomUUID();
    const session = await db.userSession.create({
      data: { userId: a.user.id, refreshToken, expiresAt: new Date(Date.now() + 1800000) },
    });
    const token = jwt.generateAccessToken({
      userId: a.user.id,
      sessionId: session.id,
      roleId: 6,
      roleName: 'Customer',
      dataScope: 'SELF',
      permissionCodes: [],
    });
    const binding = orderBinding(key, token);
    if (!web) await redis.set(binding, randomUUID(), { expiration: { type: 'EX', value: 900 } });
    return { ...a, token, binding, refreshToken, sid: session.id };
  }
  const x = await issue(await account('X', 7)),
    y = await issue(await account('Y', 2)),
    second = await issue(x),
    staff = await issue(await account('S', 0, 1));
  const orders = new GetCustomerOrdersUseCase(new PrismaOrderRepository(prisma));
  const tracking = new TrackingService(prisma),
    rma = new RmaEligibilityService(prisma);
  const counters = { list: 0, track: 0, rma: 0 };
  let gate: (() => Promise<void>) | undefined;
  function hold() {
    let release!: () => void, enter!: () => void;
    const entered = new Promise<void>((r) => (enter = r)),
      waiting = new Promise<void>((r) => (release = r));
    gate = () => {
      enter();
      return waiting;
    };
    return {
      entered,
      release: () => {
        gate = undefined;
        release();
      },
    };
  }
  const list = orders.execute.bind(orders),
    track = tracking.get.bind(tracking),
    eligible = rma.checkOwned.bind(rma);
  orders.execute = async (input) => {
    counters.list++;
    return list(input);
  };
  tracking.get = async (c, id) => {
    counters.track++;
    const result = await track(c, id);
    await gate?.();
    return result;
  };
  rma.checkOwned = async (...args) => {
    counters.rma++;
    return eligible(...args);
  };
  const peer = redis.duplicate();
  await peer.connect();
  const recovery = new OrderRecovery();
  const workers = [redis, peer].map(
    (c) =>
      new PrivateOrders(
        prisma,
        {
          get: async (k) => {
            if (faults.redis) throw Error('ORDER_CANARY');
            return c.get(k);
          },
          eval: async (script, params) => {
            if (faults.redis) throw Error('ORDER_CANARY');
            const result = await c.eval(script, params);
            if (
              result === 1 &&
              script.includes("redis.call('SET',KEYS[2]") &&
              checkpoints.afterCommit
            ) {
              const fn = checkpoints.afterCommit;
              delete checkpoints.afterCommit;
              await fn();
            }
            return result;
          },
        },
        key,
        jwt,
        orders,
        tracking,
        rma,
        () => faults.enabled,
        recovery,
      ),
  );
  const checkpoints: { beforeRead?: () => Promise<void>; afterCommit?: () => Promise<void> } = {};
  let turn = 0;
  const runtime = {
    clear: (token: string) => workers[0].clear(token),
    enabled: () => faults.enabled,
    run: async (...args: Parameters<PrivateOrders['run']>) => {
      await checkpoints.beforeRead?.();
      return workers[turn++ % 2].run(...args);
    },
  };
  const sessions = new PrismaUserSessionRepository(
    new Proxy(db as PrismaService, {
      get: (target, prop) =>
        prop === 'transaction' ? db.$transaction.bind(db) : Reflect.get(target, prop),
    }),
    async (scope) => {
      await workers[0].invalidate(scope);
      await invalidateWish?.(scope);
    },
  );
  async function revoke(a: typeof x) {
    await sessions.revokeById(a.sid);
  }
  // Account bootstrap is local to the test server. Web still uses the real cookie,
  // broker and Redis store. No test endpoint is registered in AppModule.
  const password = randomBytes(20).toString('hex');
  const logins = [x, y];
  const used = new Set<string>();
  @Controller('auth')
  class Accounts {
    @Public() @Post('login') async login(@Body() body: { email: string; password: string }) {
      const person = [x, y].find((v) => v.user.email === body.email && body.password === password);
      if (!person) throw new UnauthorizedException();
      const a = used.has(person.sid) ? await issue(person) : person;
      if (a !== person) logins.push(a);
      used.add(person.sid);
      return {
        user: { id: a.user.id, email: a.user.email, fullName: a.user.fullName },
        accessToken: a.token,
        refreshToken: a.refreshToken,
      };
    }
    @Public() @Post('logout') async logout(@Body() body: { refreshToken: string }) {
      const a = logins.find((v) => v.refreshToken === body.refreshToken);
      if (!a || faults.logout) throw new UnauthorizedException();
      await revoke(a);
      return { message: 'ok' };
    }
    @Get('me') me(@Req() req: { user: { userId: string } }) {
      const a = [x, y].find((v) => v.user.id === req.user.userId);
      if (!a) throw new UnauthorizedException();
      return { id: a.user.id, email: a.user.email, fullName: a.user.fullName };
    }
  }
  // Only expose the native page's GET in the web lab. Its reads are separate from agent counters.
  const context = new CustomerContextService(prisma);
  const nativeList = new GetCustomerOrdersUseCase(new PrismaOrderRepository(prisma));
  @Controller('customers/me')
  class NativeOrders {
    @Get('orders')
    async list(@Req() req: { user: { userId: string } }, @Query() query: OrderQueryDto) {
      const customerId = await context.getCustomerIdFromUserId(req.user.userId);
      if (!customerId) throw new UnauthorizedException();
      return nativeList.execute({ page: query.page, limit: query.limit, customerId });
    }
  }
  const nativeWishlist = new WishlistService(
    prisma,
    new CustomerCommands(prisma),
    undefined,
    new PublicCatalogService(prisma),
  );
  @Controller('wishlists')
  class NativeWishlist {
    @Get()
    async list(@Req() req: { user: { userId: string } }) {
      const customer = await context.getCustomerIdFromUserId(req.user.userId);
      if (!customer) throw new UnauthorizedException();
      return nativeWishlist.list(customer, 1, 10);
    }
    @Get('ids')
    async ids(@Req() req: { user: { userId: string } }) {
      const customer = await context.getCustomerIdFromUserId(req.user.userId);
      if (!customer) throw new UnauthorizedException();
      return nativeWishlist.getIds(customer);
    }
  }
  const wishWorkers = wishlist?.(jwt);
  const launch = (worker?: WishRuntime) =>
    agentApp(env, key, false, {
      controllers: [
        OrderController,
        ...(worker ? [WishController, ...(web ? [NativeWishlist] : [])] : []),
        ...(web ? [Accounts, NativeOrders] : []),
      ],
      providers: [
        { provide: PrismaService, useValue: db },
        ...(worker ? [{ provide: WISH_RUNTIME, useValue: worker }] : []),
        { provide: PRIVATE_ORDERS, useValue: runtime },
      ],
      setup(app) {
        const middleware = new CorrelationIdMiddleware();
        app.use(middleware.use.bind(middleware));
        app.useGlobalGuards(identity);
      },
    });
  const server = await launch(wishWorkers?.[0]);
  const other = wishWorkers?.[1] ? await launch(wishWorkers[1]) : undefined;
  return {
    ...server,
    other,
    sample,
    b30: sample.b30.id,
    disable: async () => {
      faults.enabled = false;
      await workers[0].disable();
    },
    password,
    audit,
    x,
    y,
    staff,
    second,
    delivery,
    jwtExpiry: (token: string) => (jwt.verifyAccessToken(token) as { exp?: number }).exp! * 1000,
    sessions,
    checkpoints,
    counters,
    faults,
    hold,
    revoke,
    tracking,
    orders,
    rma,
    snapshot: async () =>
      Promise.all([
        db.order.count(),
        db.returnOrder.count(),
        db.payment.count(),
        db.orderItem.count(),
        db.order.findMany({
          select: { id: true, status: true, updatedAt: true },
          orderBy: { id: 'asc' },
        }),
      ]),
    close: async () => {
      await other?.app.close();
      await server.app.close();
      peer.destroy();
    },
  };
}
