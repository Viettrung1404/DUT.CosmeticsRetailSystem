import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { IReportRepository } from '../../../domain/repositories/report.repository.interface';
import { ListStoresUseCase } from '../list-stores.use-case';

const build = (scope: unknown) => {
  const repo = { listStores: jest.fn().mockResolvedValue([{ id: 's1' }]) } as unknown as jest.Mocked<IReportRepository>;
  const getScope = { execute: jest.fn().mockResolvedValue(scope) } as unknown as GetUserDataScopeUseCase;
  return { repo, useCase: new ListStoresUseCase(repo, getScope) };
};

describe('ListStoresUseCase', () => {
  it('phạm vi ALL lấy mọi cửa hàng', async () => {
    const { repo, useCase } = build({ type: 'ALL', storeIds: [], employeeId: null });
    await useCase.execute('u');
    expect(repo.listStores).toHaveBeenCalledWith(undefined);
  });

  it('phạm vi cửa hàng chỉ lấy cửa hàng được gán', async () => {
    const { repo, useCase } = build({ type: 'STORE', storeIds: ['s1', 's2'], employeeId: 'e1' });
    await useCase.execute('u');
    expect(repo.listStores).toHaveBeenCalledWith(['s1', 's2']);
  });

  it('warehousesOnly trả các kho tổng đang hoạt động, kể cả ngoài phạm vi', async () => {
    const { repo, useCase } = build({ type: 'STORE', storeIds: ['s1'], employeeId: 'e1' });
    repo.listStores.mockResolvedValue([
      { id: 'w1', code: 'WH-1', name: 'Kho 1', type: 'WAREHOUSE', isActive: true },
      { id: 'w2', code: 'WH-2', name: 'Kho 2', type: 'WAREHOUSE', isActive: false },
      { id: 's1', code: 'S-1', name: 'Cửa hàng 1', type: 'RETAIL', isActive: true },
    ]);
    const result = await useCase.execute('u', { warehousesOnly: true });
    expect(result.map((s) => s.id)).toEqual(['w1']);
  });
});
