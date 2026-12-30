import { MaintenanceScheduler } from '@modules/maintenance.scheduler';
import { KnowledgeService } from "@modules/customer-agent/knowledge.service";
import { KnowledgeController } from "@modules/customer-agent/knowledge.controller";
import { KnowledgeIndex } from "@modules/customer-agent/knowledge-index";
import { ProductSearchModule } from "@modules/product-search/product-search.module";
import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { DistributedThrottlerStorage } from '@core/cache/distributed-throttler.storage';
import { TieredThrottlerGuard } from '@core/cache/tiered-throttler.guard';
import { validateRuntimeConfig } from '@core/config/runtime-config';
import { PrismaModule } from '@infrastructure/database/prisma.module';
import { AuthModule } from '@modules/auth/auth.module';
import { UsersModule } from '@modules/users/users.module';
import { CacheModule } from '@core/cache/cache.module';
import { ProductsModule } from '@modules/products/products.module';
import { PermissionsModule } from '@modules/permissions/permissions.module';
import { BrandsModule } from '@modules/brands/brands.module';
import { BundlesModule } from '@modules/bundles/bundles.module';
import { PosModule } from '@modules/pos/pos.module';
import { InventoryModule } from '@modules/inventory/inventory.module';
import { NotificationsModule } from '@modules/notifications/notifications.module';
import { JwtAuthGuard } from '@core/guards/jwt-auth.guard';
import { PermissionGuard } from '@core/guards/permission.guard';
import { LocationScopeGuard } from '@core/guards/location-scope.guard';
import { CategoriesModule } from '@modules/categories/categories.module';
import { UploadsModule } from '@modules/uploads/uploads.module';
import { CartModule } from '@modules/cart/cart.module';
import { CustomersModule } from '@modules/customers/customers.module';
import { OrdersModule } from '@modules/orders/orders.module';
import { PaymentsModule } from '@modules/payments/payments.module';
import { HrModule } from '@modules/hr/hr.module';
import { SuppliersModule } from '@modules/suppliers/suppliers.module';
import { FinanceModule } from '@modules/finance/finance.module';
import { ReportsModule } from '@modules/reports/reports.module';
import { MarketingModule } from '@modules/marketing/marketing.module';
import { ScheduleModule } from '@nestjs/schedule';
import { CustomerCommerceModule } from '@modules/customer-commerce/customer-commerce.module';
import { SeoModule } from '@modules/seo/seo.module';
import { ReturnsModule } from '@modules/returns/returns.module';
import { HealthModule } from '@core/health/health.module';
import { AsyncInfrastructureModule } from '@modules/async-infrastructure/async-infrastructure.module';
import { OmsModule } from '@modules/oms/oms.module';
import { FulfillmentModule } from '@modules/fulfillment/fulfillment.module';
import { ShippingModule } from '@modules/shipping/shipping.module';
import { RecommendationsModule } from '@modules/recommendations/recommendations.module';
import { CorrelationIdMiddleware } from '@core/middlewares/correlation-id.middleware';
import { ChatController } from '@modules/customer-agent/chat.controller';
import { WishController } from '@modules/customer-agent/wishlist.controller';
import { OrderController } from '@modules/customer-agent/order.controller';
import { LiveAgentRuntime } from '@modules/customer-agent/live-runtime';
import { SHOPPING } from '@modules/customer-agent/chat.controller';
import { CustomerExperienceModule } from '@modules/customer-experience/customer-experience.module';

@Module({
  controllers: [KnowledgeController,ChatController, OrderController, WishController],
  imports: [ProductSearchModule,
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
      validate: validateRuntimeConfig,
    }),
    ScheduleModule.forRoot(),
    {
      ...ThrottlerModule.forRootAsync({
        imports: [CacheModule],
        inject: [DistributedThrottlerStorage],
        useFactory: (storage: DistributedThrottlerStorage) => ({
          throttlers: [{ ttl: 60000, limit: 100 }],
          storage,
        }),
      }),
      global: true,
    },
    PrismaModule,
    AuthModule,
    UsersModule,
    UploadsModule,
    CacheModule,
    PosModule,
    InventoryModule,
    ProductsModule,
    CustomerExperienceModule,
    PermissionsModule,
    CategoriesModule,
    BrandsModule,
    BundlesModule,
    NotificationsModule,
    CartModule,
    CustomersModule,
    OrdersModule,
    PaymentsModule,
    CustomerCommerceModule,
    SeoModule,
    ReturnsModule,
    HealthModule,
    HrModule,
    SuppliersModule,
    FinanceModule,
    ReportsModule,
    MarketingModule,
    AsyncInfrastructureModule,
    OmsModule,
    FulfillmentModule,
    ShippingModule,
    RecommendationsModule,
  ],
  providers: [
    MaintenanceScheduler, KnowledgeService, KnowledgeIndex, LiveAgentRuntime,
    {provide:SHOPPING,useExisting:LiveAgentRuntime},
    { provide: APP_GUARD, useClass: TieredThrottlerGuard },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionGuard,
    },
    {
      provide: APP_GUARD,
      useClass: LocationScopeGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
