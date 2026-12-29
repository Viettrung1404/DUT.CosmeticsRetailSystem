import { randomBytes } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { target, verify } from './bedrock-db';
import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import { TransformResponseInterceptor } from '@core/interceptors/transform-response.interceptor';
import { ProductSearchSyncService } from '@modules/products/infrastructure/search/product-search-sync.service';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';

const mockCreate = jest.fn();
jest.mock('@aws-sdk/client-bedrock-runtime', () => {
  const sdk = jest.requireActual('@aws-sdk/client-bedrock-runtime');
  return {
    ...sdk,
    BedrockRuntimeClient: new Proxy(sdk.BedrockRuntimeClient, {
      construct(target, args) {
        mockCreate();
        return Reflect.construct(target, args);
      },
    }),
  };
});
test('BR-01 AppModule boots against isolated DB without AWS, chat remains disabled', async () => {
  const { db, url, schema } = target();
  try {
    await verify(db, schema, true);
  } finally {
    await db.$disconnect();
  }
  if (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_PROFILE || process.env.AWS_SECRET_ACCESS_KEY)
    throw Error('Clean lab required');
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.DATABASE_URL = url;
  process.env.OUTBOX_RELAY_ENABLED = 'false';
  const send = jest.spyOn(BedrockRuntimeClient.prototype, 'send').mockImplementation(() => {
    throw Error('no egress');
  });
  const { AppModule } = await import('../src/app.module');
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ProductSearchSyncService)
    .useValue({})
    .compile();
  const app = mod.createNestApplication();
  try {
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
    const r = await request(app.getHttpServer())
      .post('/api/v1/agent/public/chat')
      .set('x-agent-mode', 'fake')
      .send({ requestId: 'one', message: 'test' });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('AGENT_DISABLED');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  } finally {
    await app.close();
    send.mockRestore();
    delete process.env.DATABASE_URL;
    delete process.env.JWT_SECRET;
  }
}, 90000);
