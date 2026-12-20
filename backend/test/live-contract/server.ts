import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { corsOptions } from '../../src/core/config/runtime-config';
import { AllExceptionsFilter } from '../../src/core/filters/http-exception.filter';
import { TransformResponseInterceptor } from '../../src/core/interceptors/transform-response.interceptor';
import { UpstashRedisService } from '../../src/core/cache/upstash-redis.service';
import { ElasticsearchProductService } from '../../src/modules/products/infrastructure/search/elasticsearch-product.service';

const { databaseUrl, output, withDatabase, workspace } = require('./environment.cjs');
const { requireSeed } = require('./seed.cjs');
const allowed = {
  GET: /^\/api\/v1\/(?:health\/(?:ready|live)|auth\/me|stores(?:\/[a-z0-9-]+)?|customer\/products\/(?:[a-z0-9-]+)(?:\/availability)?|(?:customers\/me\/)?orders\/[a-z0-9-]+\/(?:tracking|return-eligibility))$/,
  POST: /^\/api\/v1\/(?:auth\/(?:login|refresh-token|logout)|(?:guest\/)?orders\/preview|coupons\/validate)$/,
};

async function main() {
  const instance = process.env.CONTRACT_INSTANCE;
  if (!instance || !/^[a-f0-9]{32}$/.test(instance) ||
      process.cwd() !== workspace || process.env.DATABASE_URL !== databaseUrl ||
      process.env.NODE_ENV !== 'test') {
    throw new Error('Launch through the isolated contract command.');
  }
  await withDatabase(requireSeed);
  require('./deny-egress.cjs');
  // Import after checking the database target and working directory.
  const { AppModule } = await import('../../src/app.module');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(UpstashRedisService).useValue({ configured: false })
    .overrideProvider(ElasticsearchProductService).useValue({
      isAvailable: false, initIndex: async () => {}, search: async () => null,
    })
    .overrideProvider('SCHEDULE_MODULE_OPTIONS').useValue({ cronJobs: false, timeouts: false, intervals: false })
    .compile();
  const app = module.createNestApplication({ rawBody: true, logger: ['error', 'warn'] });
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const method = req.method as keyof typeof allowed;
    const path = req.path;
    if (!allowed[method]?.test(path) || /^\/api\/v1\/customer\/products\/search(?:-history)?(?:\/|$)/.test(path)) {
      res.status(404).json({ statusCode: 404, success: false, message: 'Contract route unavailable' });
      return;
    }
    if (path === '/api/v1/health/live') res.setHeader('x-contract-instance', instance);
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.enableCors(corsOptions(app.get(ConfigService)));
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, transform: true, forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  }));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformResponseInterceptor());
  await app.init();
  const registry = module.get(SchedulerRegistry);
  const schedules = registry.getCronJobs().size + registry.getIntervals().length + registry.getTimeouts().length;
  if (schedules) throw new Error('Unexpected background schedules in contract runtime.');
  if (process.send) {
    // The auth regression owns its children and uses OS-assigned loopback ports.
    await app.listen(0, '127.0.0.1');
    process.once('disconnect', () => void app.close().catch(() => process.exit(1)));
    process.send({ instance, port: app.getHttpServer().address().port, schedules });
    return;
  }
  writeFileSync(resolve(output, 'server-isolation.json'), JSON.stringify({
    scheduledJobs: schedules, redis: 'in-process fallback', search: 'PostgreSQL lexical fallback',
    nodeTcpEgress: 'denied', allowedHttpRoutes: 'auth, probes and commerce reads',
  }, null, 2) + '\n');
  const stopPath = resolve(output, 'stop-request');
  await app.listen(3101, '127.0.0.1');
  const stop = setInterval(() => {
    if (!existsSync(stopPath) || readFileSync(stopPath, 'utf8') !== instance) return;
    clearInterval(stop);
    void app.close().catch(() => process.exit(1));
  }, 250);
  stop.unref();
  console.log('Contract API ready on 127.0.0.1:3101.');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
