import { Module } from '@nestjs/common';
import { PermissionsModule } from '@modules/permissions/permissions.module';
import { GetAbcReportUseCase } from './application/use-cases/get-abc-report.use-case';
import { GetCashOutflowUseCase } from './application/use-cases/get-cash-outflow.use-case';
import { GetClearanceUseCase } from './application/use-cases/get-clearance.use-case';
import { GetCoPurchaseUseCase } from './application/use-cases/get-co-purchase.use-case';
import { GetDeadStockUseCase } from './application/use-cases/get-dead-stock.use-case';
import { GetInventoryCapitalUseCase } from './application/use-cases/get-inventory-capital.use-case';
import { GetReorderPointsUseCase } from './application/use-cases/get-reorder-points.use-case';
import { GetRepurchaseUseCase } from './application/use-cases/get-repurchase.use-case';
import { GetSeasonalForecastUseCase } from './application/use-cases/get-seasonal-forecast.use-case';
import { GetStockCoverageUseCase } from './application/use-cases/get-stock-coverage.use-case';
import { StockAnalysisService } from './application/services/stock-analysis.service';
import { ExportReportUseCase } from './application/use-cases/export-report.use-case';
import { GetBreakEvenUseCase } from './application/use-cases/get-break-even.use-case';
import { GetBundleReportUseCase } from './application/use-cases/get-bundle-report.use-case';
import { GetCustomerSegmentsUseCase } from './application/use-cases/get-customer-segments.use-case';
import { GetDashboardUseCase } from './application/use-cases/get-dashboard.use-case';
import { GetDutyTasksUseCase } from './application/use-cases/get-duty-tasks.use-case';
import { GetForecastUseCase } from './application/use-cases/get-forecast.use-case';
import { GetHrReportUseCase } from './application/use-cases/get-hr-report.use-case';
import { GetProductReportUseCase } from './application/use-cases/get-product-report.use-case';
import { GetRevenueReportUseCase } from './application/use-cases/get-revenue-report.use-case';
import { GetRfmReportUseCase } from './application/use-cases/get-rfm-report.use-case';
import { GetStaffKpiUseCase } from './application/use-cases/get-staff-kpi.use-case';
import { ListStoresUseCase } from './application/use-cases/list-stores.use-case';
import { GetTrendsUseCase } from './application/use-cases/get-trends.use-case';
import { ReportClock } from './application/services/report-clock.service';
import { ReportScopeService } from './application/services/report-scope.service';
import { RfmService } from './application/services/rfm.service';
import { REPORT_FILE_RENDERER } from './application/ports/report-file-renderer.port';
import { REPORT_REPOSITORY } from './domain/repositories/report.repository.interface';
import { ReportFileRenderer } from './infrastructure/adapters/report-file.renderer';
import { PrismaReportRepository } from './infrastructure/persistence/prisma-report.repository';
import { ReportAdminController } from './presentation/controllers/report-admin.controller';

@Module({
  imports: [PermissionsModule],
  controllers: [ReportAdminController],
  providers: [
    ReportClock,
    ReportScopeService,
    RfmService,
    StockAnalysisService,
    GetStockCoverageUseCase,
    GetReorderPointsUseCase,
    GetAbcReportUseCase,
    GetInventoryCapitalUseCase,
    GetDeadStockUseCase,
    GetClearanceUseCase,
    GetCashOutflowUseCase,
    GetCoPurchaseUseCase,
    GetSeasonalForecastUseCase,
    GetRepurchaseUseCase,
    GetDashboardUseCase,
    GetDutyTasksUseCase,
    GetBreakEvenUseCase,
    GetRevenueReportUseCase,
    GetProductReportUseCase,
    GetBundleReportUseCase,
    GetStaffKpiUseCase,
    ExportReportUseCase,
    GetRfmReportUseCase,
    GetCustomerSegmentsUseCase,
    GetTrendsUseCase,
    GetForecastUseCase,
    GetHrReportUseCase,
    ListStoresUseCase,
    { provide: REPORT_REPOSITORY, useClass: PrismaReportRepository },
    { provide: REPORT_FILE_RENDERER, useClass: ReportFileRenderer },
  ],
  exports: [RfmService, ReportClock],
})
export class ReportsModule {}
