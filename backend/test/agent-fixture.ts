import { labConverse } from './agent-bedrock';
import type { ModuleMetadata, INestApplication } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { Controller, Get, Param, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '@infrastructure/database/prisma.service';
import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import { TransformResponseInterceptor } from '@core/interceptors/transform-response.interceptor';
import { Public } from '@core/decorators/public.decorator';
import { PublicCatalogService } from '@modules/products/application/services/public-catalog.service';
import { ChatController, SHOPPING, type ChatDto } from '@modules/customer-agent/chat.controller';
import { ShoppingCatalog } from '@modules/customer-agent/catalog';
import { Shopping } from '@modules/customer-agent/shopping';
import { interpret } from '@modules/customer-agent/routing';
import { Conversations } from '@modules/customer-agent/conversations';
import type { lab } from './agent-lab';
import { cmsLab, LabPolicy } from './agent-cms';

export async function seed(db: PrismaClient) {
  const tag = randomUUID().slice(0, 8);
  await db.product.updateMany({
    where: { sku: { startsWith: 'LAB-' } },
    data: { isActive: false },
  });
  await db.store.updateMany({ where: { code: { startsWith: 'LAB-' } }, data: { isActive: false } });
  const category = await db.category.create({ data: { name: 'Serum', slug: 'serum-' + tag } });
  async function create(name: string, prices: number[], totalSold: number) {
    const sku = 'LAB-' + tag + name;
    return db.product.create({
      data: {
        categoryId: category.id,
        name: 'Serum ' + name,
        sku,
        slug: sku.toLowerCase(),
        totalSold,
        option1Name: 'Dung tích',
        basePrice: prices[0],
        variants: {
          create: prices.map((price, i) => ({
            price,
            sku: sku + i,
            option1Value: i === prices.length - 1 ? '30 ml' : '15ml',
            costPrice: 10000,
          })),
        },
      },
      include: { variants: true },
    });
  }
  const a = await create('A', [280000], 30);
  const b = await create('B', [160000, 290000], 20);
  const c = await create('C', [300000], 10);
  const b30 = b.variants.find((v) => v.option1Value === '30 ml')!;
  const b15 = b.variants.find((v) => v.id !== b30.id)!;
  const store = (type: string, city: string, code: string) =>
    db.store.create({
      data: {
        code: 'LAB-' + tag + code,
        name: code,
        city,
        type,
        address: 'test',
        district: 'test',
      },
    });
  const local = await store('STORE', 'Đà Nẵng', 's');
  async function stock(storeId: string, productVariantId: string, quantity: number) {
    return db.inventory.create({ data: { storeId, productVariantId, quantity } });
  }
  await stock(local.id, a.variants[0].id, 1);
  await stock(local.id, b30.id, 4);
  const zero = await stock(local.id, b15.id, 0);
  await stock((await store('WAREHOUSE', 'Đà Nẵng', 'w')).id, b15.id, 4);
  await stock((await store('STORE', 'Hà Nội', 'h')).id, b15.id, 4);
  return {
    b30,
    b15,
    b,
    zero,
    duplicateSize: () =>
      db.productVariant.create({
        data: {
          productId: b.id,
          sku: 'LAB-' + randomUUID(),
          option1Value: '30ml',
          price: 295000,
          costPrice: 10000,
        },
      }),
    reorder: () => db.product.update({ where: { id: c.id }, data: { totalSold: 40 } }),
    reverse: () => db.product.update({ where: { id: b.id }, data: { totalSold: 35 } }),
    raise: () => db.productVariant.update({ where: { id: b30.id }, data: { price: 320000 } }),
    extra: async () => stock((await store('STORE', 'Đà Nẵng', 'x')).id, b15.id, 4),
    removeZero: () => db.inventory.delete({ where: { id: zero.id } }),
  };
}

export async function agentApp(
  env: Awaited<ReturnType<typeof lab>>,
  key = randomBytes(32).toString('hex'),
  disabled = false,
  extension?: ModuleMetadata & { setup(app: INestApplication): void },
  modelFactory?: ConstructorParameters<typeof Shopping>[5],
) {
  const service = new PublicCatalogService(env.db as PrismaService);
  const fault = { route: false, stock: false, store: false, hidden: false };
  const adapter = new ShoppingCatalog(service, env.db, () => !fault.hidden);
  const emptyCalls = {
    list: 0,
    byIds: 0,
    stock: 0,
    route: 0,
    lastVariant: '',
    cartWrites: 0,
    tickets: 0,
    orders: 0,
  };
  const calls = { ...emptyCalls };
  let gate: (() => Promise<void>) | undefined;
  function hold() {
    let release!: () => void, enter!: () => void;
    const pending = new Promise<void>((r) => (release = r));
    const entered = new Promise<void>((r) => (enter = r));
    gate = () => {
      enter();
      return pending;
    };
    return {
      entered,
      release: () => {
        gate = undefined;
        release();
      },
    };
  }
  const converse = labConverse();
  const cms = cmsLab(env);
  const policy = new LabPolicy(cms.source);
  function processor() {
    const store = env.store();
    const sessions = new Conversations({
      ...store,
      read: async (g) => {
        if (fault.store) throw Error('isolated fault');
        return store.read(g);
      },
    });
    return new Shopping(
      sessions,
      {
        route: async (m, c) => {
          calls.route++;
          return fault.route ? [interpret(m, c), interpret(m, c)] : interpret(m, c);
        },
      },
      {
        list: (q, max) => {
          calls.list++;
          return adapter.list(q, max);
        },
        byIds: (ids) => {
          calls.byIds++;
          return adapter.byIds(ids);
        },
        stock: async (p, v, city) => {
          calls.stock++;
          calls.lastVariant = v;
          await gate?.();
          if (fault.stock) await new Promise((r) => setTimeout(r, 2400));
          return adapter.stock(p, v, city);
        },
      },
      2000,
      policy,
      modelFactory ?? converse.factory,
    );
  }
  const workers = [processor(), processor()];
  let index = 0;
  const runtime = { key, run: (g: string, b: ChatDto) => workers[index++ % 2].run(g, b) };
  @Controller()
  class PolicyContent {
    @Get('pages/:slug')
    page(@Param('slug') slug: string) {
      return cms.content.page(slug);
    }
    @Get('categories/tree')
    async categories() {
      const flat = await env.db.category.findMany({
        where: { isActive: true },
        select: { id: true, slug: true, name: true },
      });
      return flat.map((category) => ({ ...category, children: [] }));
    }
    // Match ExperienceController even when the private lab installs JwtAuthGuard.
    @Public()
    @Get('faqs')
    faqs() {
      return cms.content.faqs();
    }
  }
  @Controller('customer/products')
  class ProductDetail {
    @Get(':slug')
    detail(@Param('slug') slug: string) {
      return service.detail(slug);
    }
  }
  const module = await Test.createTestingModule({
    controllers: [ChatController, ProductDetail, PolicyContent, ...(extension?.controllers ?? [])],
    providers: disabled
      ? []
      : [{ provide: SHOPPING, useValue: runtime }, ...(extension?.providers ?? [])],
  }).compile();
  const app = module.createNestApplication();
  app.setGlobalPrefix('api/v1');
  extension?.setup(app);
  let upstream = 0;
  const requests = { 'public/chat': 0, chat: 0, 'wishlist/chat': 0, confirm: 0, cancel: 0 };
  // Count attempted operations before routing, including unregistered paths that return 404.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.method === 'POST' && req.path === '/api/v1/agent/public/chat') upstream++;
    if (req.method === 'POST') {
      for (const key of Object.keys(requests) as (keyof typeof requests)[])
        if (req.path === '/api/v1/agent/' + key) requests[key]++;
    }
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (write && /\/cart(?:\/|$)/i.test(req.path)) calls.cartWrites++;
    if (write && /\/(?:support|tickets?)(?:\/|$)/i.test(req.path)) calls.tickets++;
    if (/\/orders?(?:\/|$)/i.test(req.path)) calls.orders++;
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformResponseInterceptor(app.get(Reflector)));
  await app.init();
  return {
    app,
    upstream: () => upstream,
    requests,
    cms,
    converse,
    policy,
    key,
    fault,
    calls,
    hold,
    service,
    reset() {
      converse.reset();
      policy.reset();
      Object.assign(fault, { route: false, stock: false, store: false, hidden: false });
      Object.assign(calls, emptyCalls);
    },
  };
}
