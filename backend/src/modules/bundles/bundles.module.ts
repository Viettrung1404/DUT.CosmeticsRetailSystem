import { Module } from '@nestjs/common';
import { BundleValidationService } from './application/services/bundle-validation.service';
import { CreateBundleUseCase } from './application/use-cases/create-bundle.use-case';
import { DeleteBundleUseCase } from './application/use-cases/delete-bundle.use-case';
import { GetBundleAvailabilityUseCase } from './application/use-cases/get-bundle-availability.use-case';
import {
  GetBundleDetailUseCase,
  GetBundlesUseCase,
} from './application/use-cases/get-bundles.use-case';
import {
  RemoveBundleItemUseCase,
  UpsertBundleItemUseCase,
} from './application/use-cases/manage-bundle-items.use-case';
import { UpdateBundleUseCase } from './application/use-cases/update-bundle.use-case';
import { BUNDLE_REPOSITORY } from './domain/repositories/bundle.repository.interface';
import { PrismaBundleRepository } from './infrastructure/persistence/prisma-bundle.repository';
import { BundleAdminController } from './presentation/controllers/bundle-admin.controller';

@Module({
  controllers: [BundleAdminController],
  providers: [
    BundleValidationService,
    GetBundlesUseCase,
    GetBundleDetailUseCase,
    CreateBundleUseCase,
    UpdateBundleUseCase,
    DeleteBundleUseCase,
    UpsertBundleItemUseCase,
    RemoveBundleItemUseCase,
    GetBundleAvailabilityUseCase,
    { provide: BUNDLE_REPOSITORY, useClass: PrismaBundleRepository },
  ],
  exports: [GetBundlesUseCase],
})
export class BundlesModule {}
