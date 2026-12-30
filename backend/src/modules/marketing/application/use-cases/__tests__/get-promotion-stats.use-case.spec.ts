import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { GetUserEffectivePermissionsUseCase } from '@modules/permissions/application/use-cases/get-user-effective-permissions.use-case';
import { ReportClock } from '@modules/reports/application/services/report-clock.service';
import { IPromotionRepository } from '../../../domain/repositories/promotion.repository.interface';
import { GetPromotionStatsUseCase } from '../get-promotion-stats.use-case';
import { ManagePromotionsUseCase } from '../manage-promotions.use-case';

const NOW = new Date('2026-11-20T00:00:00Z');
const ALL = { type: 'ALL', storeIds: [], employeeId: null };
const STORE = { type: 'STORE', storeIds: ['s1'], employeeId: 'e1' };

const build = (scope: unknown, permissions: string[]) => {
  const repo = {
    findPromotion: jest.fn().mockResolvedValue({
      id: 'p', name: 'KM', type: 'PERCENTAGE', startDate: new Date('2026-11-10T00:00:00Z'),
      endDate: new Date('2026-11-30T00:00:00Z'), applicableProducts: null, applicableCategories: null,
    }),
    getPromotionPerformance: jest.fn().mockResolvedValue({
      orderCount: 3, unitCount: 5, discountTotal: 10_000_000, grossRevenue: 1, netRevenue: 1,
      inPeriod: { revenue: 120_000_000, cost: 72_000_000 }, baseline: { revenue: 0, cost: 0 }, shippingWaivedOrders: 0,
    }),
  };
  const clock = { now: () => NOW } as ReportClock;
  const uc = new GetPromotionStatsUseCase(
    new ManagePromotionsUseCase(repo as unknown as IPromotionRepository),
    { execute: jest.fn().mockResolvedValue(scope) } as unknown as GetUserDataScopeUseCase,
    { execute: jest.fn().mockResolvedValue(permissions) } as unknown as GetUserEffectivePermissionsUseCase,
    clock,
  );
  return { uc, repo };
};

describe('GetPromotionStatsUseCase', () => {
  it('người có REPORT_REVENUE phạm vi ALL thấy giá vốn, lãi, ROI; dùng giờ báo cáo, không lọc cửa hàng', async () => {
    const { uc, repo } = build(ALL, ['REPORT_REVENUE']);
    const r = await uc.execute('u', 'p');
    expect(r).toMatchObject({ periodCost: 72_000_000, incrementalGrossProfit: 48_000_000, roi: 4.8 });
    const query = repo.getPromotionPerformance.mock.calls[0][0];
    expect(query.to).toEqual(NOW);
    expect(query.storeIds).toBeUndefined();
  });

  it('quản lý cửa hàng: không có trường nào về giá vốn, lãi, ROI (cả trong câu giải thích), chỉ đơn cửa hàng mình', async () => {
    const { uc, repo } = build(STORE, ['MARKETING_PROMO_VIEW']);
    const r = await uc.execute('u', 'p');
    expect(JSON.stringify(r)).not.toMatch(/Cost|GrossProfit|"roi"|lãi|ROI|giá vốn/);
    expect(r).toMatchObject({ periodRevenue: 120_000_000, discountTotal: 10_000_000 });
    expect(r.meta.formulas).toEqual(['F1']);
    expect(r.limitations.join(' ')).toContain('cửa hàng bạn được xem');
    expect(repo.getPromotionPerformance.mock.calls[0][0].storeIds).toEqual(['s1']);
  });
});
