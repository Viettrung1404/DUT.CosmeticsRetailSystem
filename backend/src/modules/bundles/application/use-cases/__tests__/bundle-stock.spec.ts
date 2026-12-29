import { NotFoundException } from '@nestjs/common';
import { BundleEntity } from '../../../domain/entities/bundle.entity';
import { IBundleRepository } from '../../../domain/repositories/bundle.repository.interface';
import { GetBundleAvailabilityUseCase } from '../get-bundle-availability.use-case';
import { GetBundlesUseCase } from '../get-bundles.use-case';

const item = (variantId: string, quantity: number, over: Partial<BundleEntity['items'][number]> = {}) => ({
  variantId,
  quantity,
  sku: variantId,
  productName: `SP ${variantId}`,
  variantName: null,
  listPrice: 100000,
  isActive: true,
  productActive: true,
  ...over,
});

const bundle = (items: BundleEntity['items']): BundleEntity => ({
  id: 'b1',
  code: 'CB1',
  name: 'Combo 1',
  price: 250000,
  isActive: true,
  startDate: null,
  endDate: null,
  channels: 'POS',
  imageUrl: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  items,
});

describe('Số combo bán được', () => {
  let repo: jest.Mocked<IBundleRepository>;

  beforeEach(() => {
    repo = {
      findById: jest.fn(),
      list: jest.fn(),
      storeExists: jest.fn().mockResolvedValue(true),
      sellableStock: jest.fn().mockResolvedValue([
        { variantId: 'a', sellable: 10 },
        { variantId: 'b', sellable: 5 },
      ]),
    } as unknown as jest.Mocked<IBundleRepository>;
  });

  it('lấy min(tồn ÷ số lượng) và chỉ ra món giới hạn', async () => {
    repo.findById.mockResolvedValue(bundle([item('a', 1), item('b', 2)]));
    const result = await new GetBundleAvailabilityUseCase(repo).execute('b1', 's1');
    expect(result.availableBundles).toBe(2);
    expect(result.limitingVariantId).toBe('b');
    expect(result.blockedReason).toBeNull();
  });

  it('trả 0 và nêu lý do khi một món đã ngừng kinh doanh', async () => {
    repo.findById.mockResolvedValue(bundle([item('a', 1), item('b', 2, { productActive: false })]));
    const result = await new GetBundleAvailabilityUseCase(repo).execute('b1', 's1');
    expect(result.availableBundles).toBe(0);
    expect(result.blockedReason).toContain('ngừng kinh doanh');
  });

  it('danh sách kèm số combo bán được khi có storeId, không có thì null', async () => {
    repo.list.mockResolvedValue({
      items: [bundle([item('a', 1), item('b', 2)]), { ...bundle([item('a', 1, { isActive: false })]), id: 'b2' }],
      total: 2,
    });
    const useCase = new GetBundlesUseCase(repo);
    const withStore = await useCase.execute({ page: 1, limit: 20, storeId: 's1' });
    expect(withStore.items.map((b) => b.availableBundles)).toEqual([2, 0]);
    const without = await useCase.execute({ page: 1, limit: 20 });
    expect(without.items.every((b) => b.availableBundles === null)).toBe(true);
  });

  it('báo lỗi tiếng Việt khi cửa hàng không tồn tại', async () => {
    repo.list.mockResolvedValue({ items: [], total: 0 });
    repo.storeExists.mockResolvedValue(false);
    await expect(new GetBundlesUseCase(repo).execute({ page: 1, limit: 20, storeId: 'x' })).rejects.toThrow(
      NotFoundException,
    );
  });
});
