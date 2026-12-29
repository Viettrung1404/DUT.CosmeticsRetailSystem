import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import compression from 'compression';
import { corsOptions } from '@core/config/runtime-config';
import { AppModule } from './app.module';
import { searchMonitor } from './modules/product-search/monitor';
import { AllExceptionsFilter } from '@core/filters/http-exception.filter';
import { TransformResponseInterceptor } from '@core/interceptors/transform-response.interceptor';
import { documentResponseEnvelopes } from '@core/common/openapi';

export async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);

  // CORS configuration
  app.enableCors(corsOptions(app.get(ConfigService)));
  const trustedProxies = process.env.TRUSTED_PROXIES?.split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (trustedProxies?.length) app.getHttpAdapter().getInstance().set('trust proxy', trustedProxies);

  // HTTP Response Compression (Gzip / Deflate, threshold >= 1KB)
  app.use(compression({ threshold: 1024 }));

  // Global Prefix: /api/v1
  const globalPrefix = process.env.API_PREFIX || 'api/v1';
  app.setGlobalPrefix(globalPrefix);
  app.use('/' + globalPrefix.replace(/^\/+|\/+$/g, '') + '/customer/products/search', searchMonitor());

  // Global Validation Pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Global Exception Filter
  app.useGlobalFilters(new AllExceptionsFilter());

  // Global Response Interceptor
  app.useGlobalInterceptors(new TransformResponseInterceptor());

  // Swagger API Documentation (tắt bằng SWAGGER_ENABLED=false)
  const swaggerEnabled = process.env.SWAGGER_ENABLED !== 'false';
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('GlowUp Cosmetics Retail System API')
      .setDescription(
        'Hệ thống quản lý bán hàng và phân tích kinh doanh chuỗi bán lẻ mỹ phẩm GlowUp - Clean Architecture (NestJS + Prisma + Neon PostgreSQL 17)',
      )
      .setVersion('1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          name: 'JWT',
          description: 'Nhập JWT token',
          in: 'header',
        },
        'JWT-auth',
      )
      .addTag(
        'Auth (Xác thực & Người dùng)',
        'API đăng ký, đăng nhập, xác thực email, OTP, JWT token',
      )
      .addTag(
        'Customer - Products (Việt Trung)',
        'API phục vụ Website / Mobile cho khách hàng',
      )
      .addTag(
        'Customer - Categories (Việt Trung)',
        'API phục vụ menu điều hướng danh mục Web / Mobile',
      )
      .addTag(
        'Admin - Products (Thành Lập)',
        'API phục vụ Dashboard quản trị cho Admin & Nhân viên',
      )
      .build();

    const document = documentResponseEnvelopes(SwaggerModule.createDocument(app, config));
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  const port = process.env.PORT || 3000;
  await app.listen(port);

  logger.log(
    `🚀 Ứng dụng GlowUp Backend đang chạy tại: http://localhost:${port}/${globalPrefix}`,
  );
  if (swaggerEnabled) logger.log(`📚 Swagger API Docs: http://localhost:${port}/api/docs`);
  return app;
}

if (require.main === module) void bootstrap();
