import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import { TransformResponseInterceptor } from '@core/interceptors/transform-response.interceptor';
import { ProductSearchSyncService } from '@modules/products/infrastructure/search/product-search-sync.service';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { lab } from './agent-lab';
import { seed } from './agent-fixture';

test('GU-STAGE-02 S03 disabled chat preserves product detail and guest cart', async () => {
  if (
    existsSync('.env') ||
    process.env.GROQ_API_KEY ||
    process.env.AWS_ACCESS_KEY_ID ||
    !process.env.NODE_OPTIONS?.includes('agent-offline.cjs')
  )
    throw Error('Use agent-staging.ps1');
  const env = await lab();
  const prior = process.env;
  const send = jest.spyOn(BedrockRuntimeClient.prototype, 'send').mockImplementation(() => {
    throw Error('Bedrock disabled');
  });
  let app: INestApplication | undefined;
  try {
    const { b, b30, zero } = await seed(env.db);
    // PGlite serves one Prisma connection. Hand it over to the app pool.
    await env.db.$disconnect();
    process.env = {
      ...prior,
      JWT_SECRET: randomBytes(32).toString('hex'),
      DATABASE_URL:
        'postgresql://postgres@127.0.0.1:55434/postgres?sslmode=disable&connection_limit=1&schema=agent_' +
        env.prefix.split(':')[1],
      OUTBOX_RELAY_ENABLED: 'false',
    };
    const { AppModule } = await import('../src/app.module');
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ProductSearchSyncService)
      .useValue({})
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();
    const http = request(app.getHttpServer());
    const chat = await http
      .post('/api/v1/agent/public/chat')
      .set('x-agent-mode', 'fake')
      .send({ requestId: 'one', message: 'test' })
      .expect(503);
    expect(chat.body.code).toBe('AGENT_DISABLED');
    const product = await http.get('/api/v1/customer/products/' + b.slug).expect(200);
    expect(product.body.data.slug).toBe(b.slug);
    const session = randomUUID();
    const item = { productVariantId: b30.id, quantity: 1 };
    await http
      .post('/api/v1/cart/items')
      .set('x-session-id', session)
      .send({ ...item, storeId: zero.storeId })
      .expect(201);
    const cart = await http.get('/api/v1/cart').set('x-session-id', session).expect(200);
    expect(cart.body.data.items).toEqual([
      expect.objectContaining({ ...item, currentPrice: 290000 }),
    ]);
    expect(send).not.toHaveBeenCalled();
  } finally {
    try {
      await app?.close();
    } finally {
      process.env = prior;
      send.mockRestore();
      await env.stop();
    }
  }
}, 150000);
