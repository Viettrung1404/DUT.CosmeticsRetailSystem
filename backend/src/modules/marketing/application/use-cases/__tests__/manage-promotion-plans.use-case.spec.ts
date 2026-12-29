import { ManagePromotionPlansUseCase } from '../manage-promotion-plans.use-case';
import { addDays } from '@modules/reports/application/utils/report-calculations';

const NOW = new Date('2026-12-28T09:00:00Z');
const DAYS = { startDay: '2027-01-29', endDay: '2027-02-01' };
const sales = Array.from({ length: 60 }, (_, i) => addDays('2026-12-28', -i - 1)).flatMap((day) => [
  { day, groupId: 'g', storeId: 's1', units: 6, gross: 600, cost: 360 },
  { day, groupId: 'g', storeId: 's2', units: 4, gross: 400, cost: 240 },
]);
const facts = {
  groups: [{ id: 'g', name: 'Trang điểm', leafIds: ['a', 'b'] }, { id: 'h', name: 'Chăm sóc da', leafIds: ['c'] }],
  stores: [
    { id: 's1', name: 'Cầu Giấy', isWarehouse: false, tripWeekday: 2 },
    { id: 's2', name: 'Quận 1', isWarehouse: false, tripWeekday: 3 },
    { id: 'w', name: 'Kho Tổng', isWarehouse: true, tripWeekday: null },
  ],
  sales,
  promotions: [] as object[],
  stock: [],
  leadDays: new Map([['g', 13]]),
};

const setup = (over: { role?: string; stores?: string[]; repo?: object; facts?: object } = {}) => {
  const saved: { value?: Record<string, unknown> } = {};
  const repo = {
    facts: jest.fn().mockResolvedValue({ ...facts, ...over.facts }),
    roleNameOf: jest.fn().mockResolvedValue(over.role ?? 'admin'),
    activePlans: jest.fn(),
    findPlan: jest.fn(),
    progress: jest.fn().mockResolvedValue([]),
    createPlan: jest.fn().mockImplementation(async (p) => (saved.value = { ...p, id: 'plan', status: 'SENT', changeNote: null })),
    moveDates: jest.fn().mockImplementation(async (id, d) => ({ id, ...d })),
    cancelPlan: jest.fn().mockImplementation(async (id, changeNote) => ({ id, changeNote, status: 'CANCELLED' })),
    ...over.repo,
  };
  const scope = { execute: jest.fn().mockResolvedValue({ type: 'STORE', storeIds: over.stores ?? ['s1'] }) };
  const uc = new ManagePromotionPlansUseCase(repo as never, scope as never, { now: () => NOW } as never);
  return { repo, uc };
};
const choice = [{ categoryId: 'g', percent: 15, multiplier: 2 }];
const planOf = async () => (await setup().uc.create('u', { ...DAYS, name: 'Trước Tết', groups: choice })) as never as Record<string, unknown>;

describe('ManagePromotionPlansUseCase', () => {
  it('gửi đợt: mỗi nhóm có giảm giá thành một chương trình, giữ trọn ngày cuối theo giờ Việt Nam', async () => {
    const { uc, repo } = setup();
    await uc.create('u', { ...DAYS, name: ' Trước Tết ', note: ' ', groups: choice });
    const [plan, promotions] = repo.createPlan.mock.calls[0];
    expect(plan).toMatchObject({ name: 'Trước Tết', note: null, sentAt: NOW, createdBy: 'u' });
    expect(plan.groups).toHaveLength(2);
    expect(promotions).toEqual([
      { name: 'Trước Tết · Trang điểm', value: 15, startDate: new Date('2027-01-28T17:00:00Z'), endDate: new Date('2027-02-01T16:59:59Z'), categories: ['a', 'b'] },
    ]);
  });

  it('chặn ngày sai, nhóm lạ, không nhóm nào giảm giá, trùng chương trình đang bật', async () => {
    const { uc } = setup();
    const make = (over: object) => uc.create('u', { ...DAYS, name: 'X', groups: choice, ...over });
    await expect(make({ startDay: '2026-12-28' })).rejects.toThrow('từ ngày mai');
    await expect(make({ endDay: '2027-01-01' })).rejects.toThrow('Ngày kết thúc');
    await expect(make({ endDay: '2027-03-10' })).rejects.toThrow('tối đa 31 ngày');
    await expect(make({ groups: [{ categoryId: 'x', percent: 5 }] })).rejects.toThrow('không tồn tại');
    await expect(make({ groups: [{ categoryId: 'g', percent: 0 }] })).rejects.toThrow('ít nhất một nhóm');
    const busy = { id: 'p', planId: null, name: 'Sale Tết', percent: 10, startDay: '2027-02-01', endDay: '2027-02-03', categories: null, products: null, isActive: true };
    await expect(setup({ facts: { promotions: [busy] } }).uc.create('u', { ...DAYS, name: 'X', groups: choice })).rejects.toThrow('Sale Tết');
  });

  it('mỗi vai trò chỉ thấy phần của mình, không kèm lãi gộp; thu ngân không có gì', async () => {
    const plan = await planOf();
    const see = async (role: string, stores?: string[]) => (await setup({ role, stores, repo: { activePlans: jest.fn().mockResolvedValue([plan]) } }).uc.briefs('u'))[0];
    expect((await see('admin')).sections.map((s) => s.title)).toEqual(['Kho tổng', 'Cầu Giấy', 'Quận 1', 'Kế toán']);
    expect((await see('store_manager', ['s2'])).sections.map((s) => s.title)).toEqual(['Quận 1']);
    expect((await see('warehouse_staff')).sections.map((s) => s.role)).toEqual(['WAREHOUSE']);
    expect((await see('accountant')).sections.map((s) => s.role)).toEqual(['ACCOUNTANT']);
    expect(JSON.stringify(await see('store_manager'))).not.toMatch(/profit|margin/i);
    expect(await setup({ role: 'sales_staff' }).uc.briefs('u')).toEqual([]);
  });

  it('theo dõi chuẩn bị: đơn mua tính cho kho và kế toán, phiếu xin tính cho đúng cửa hàng', async () => {
    const plan = await planOf();
    const progress = jest.fn().mockResolvedValue([
      { groupId: 'g', storeId: 'w', quantity: 30 },
      { groupId: 'g', storeId: 's1', quantity: 5 },
    ]);
    const [brief] = await setup({ repo: { activePlans: jest.fn().mockResolvedValue([plan]), progress } }).uc.briefs('u');
    expect(brief.sections.map((s) => s.lines[0].progress)).toEqual([30, 5, 0, 30]);
  });

  it('đổi ngày: tính lại, ghi ngày cũ; đợt đã chạy hoặc đã hủy thì không đổi được', async () => {
    const plan = await planOf();
    const find = (p: object) => ({ repo: { findPlan: jest.fn().mockResolvedValue(p) } });
    const { uc, repo } = setup(find(plan));
    await uc.move('plan', { startDay: '2027-02-02', endDay: '2027-02-03' });
    const [, data] = repo.moveDates.mock.calls[0];
    expect(data.changeNote).toContain('29/01/2027 – 01/02/2027');
    expect(data.groups[0]).toMatchObject({ percent: 15, multiplier: 2, extraUnits: 20 });
    await expect(setup(find({ ...plan, startDay: '2026-12-28' })).uc.move('plan', DAYS)).rejects.toThrow('đã bắt đầu');
    await expect(setup(find({ ...plan, status: 'CANCELLED' })).uc.move('plan', DAYS)).rejects.toThrow('đã hủy');
  });

  it('hủy đợt: khối vẫn báo đã hủy nhưng không còn việc nào', async () => {
    const plan = await planOf();
    const { uc } = setup({ repo: { findPlan: jest.fn().mockResolvedValue(plan) } });
    expect((await uc.cancel('plan')).changeNote).toContain('Đã hủy ngày 28/12/2026');
    const cancelled = { ...plan, status: 'CANCELLED', changeNote: 'Đã hủy' };
    const [brief] = await setup({ repo: { activePlans: jest.fn().mockResolvedValue([cancelled]) } }).uc.briefs('u');
    expect(brief).toMatchObject({ status: 'CANCELLED', sections: [], running: false });
  });
});
