import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { GetUserDataScopeUseCase } from '@modules/permissions/application/use-cases/get-user-data-scope.use-case';
import { ReportClock } from '@modules/reports/application/services/report-clock.service';
import { visibleStores } from '@modules/reports/application/services/report-scope.service';
import { addDays, toVnDay, vnDayStart } from '@modules/reports/application/utils/report-calculations';
import { formatMoney } from '@modules/reports/application/utils/report-explanations';
import { dutyOf } from '@modules/reports/application/utils/role-duties';
import { daysBetween, SOON_EXPIRY_DAYS, STORE_SALES_WINDOW_DAYS } from '@modules/reports/application/utils/stock-calculations';
import {
  IPromotionPlanRepository,
  PlanProgressRow,
  PROMOTION_PLAN_REPOSITORY,
  PromotionPlanView,
} from '../../domain/repositories/promotion-plan.repository.interface';
import { accountantLines, BriefLine, GroupChoice, GroupPlan, planGroup, storeLine, warehouseLine } from '../../domain/promotion-plan';

const HISTORY_DAYS = 800;
const MAX_LENGTH_DAYS = 31;
const vnDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

export interface PlanInput {
  startDay: string;
  endDay: string;
  groups: GroupChoice[];
}

export interface PlanSection {
  role: 'WAREHOUSE' | 'MANAGER' | 'ACCOUNTANT';
  title: string;
  storeId?: string;
  lines: BriefLine[];
}

export interface PlanBrief {
  id: string;
  name: string;
  startDay: string;
  endDay: string;
  status: PromotionPlanView['status'];
  running: boolean;
  note: string | null;
  changeNote: string | null;
  discounts: { name: string; percent: number }[];
  sections: PlanSection[];
  canManage: boolean;
}

// Admin lập một đợt khuyến mãi; hệ thống tính phần việc từng vai trò, Admin sửa rồi gửi
@Injectable()
export class ManagePromotionPlansUseCase {
  constructor(
    @Inject(PROMOTION_PLAN_REPOSITORY) private readonly repository: IPromotionPlanRepository,
    private readonly dataScope: GetUserDataScopeUseCase,
    private readonly clock: ReportClock,
  ) {}

  async preview(input: PlanInput, now = this.clock.now()) {
    this.checkDays(input, now);
    const groups = await this.compute(input, now);
    return { startDay: input.startDay, endDay: input.endDay, days: daysBetween(input.startDay, input.endDay) + 1, groups };
  }

  async create(userId: string, input: PlanInput & { name: string; note?: string }, now = this.clock.now()): Promise<PromotionPlanView> {
    this.checkDays(input, now);
    const groups = await this.compute(input, now);
    const discounted = groups.filter((g) => g.percent > 0);
    if (!discounted.length) throw new BadRequestException('Chọn mức giảm cho ít nhất một nhóm hàng');
    const busy = discounted.find((g) => g.overlaps.length > 0);
    if (busy) throw new ConflictException(`Nhóm ${busy.name} đang có chương trình "${busy.overlaps[0]}" trùng ngày; hãy tắt chương trình đó hoặc chọn ngày khác`);
    const name = input.name.trim();
    const dates = this.datesOf(input);
    return this.repository.createPlan(
      { name, startDay: input.startDay, endDay: input.endDay, note: input.note?.trim() || null, groups, sentAt: now, createdBy: userId },
      discounted.map((g) => ({
        name: `${name} · ${g.name}`.slice(0, 200),
        value: g.percent,
        ...dates,
        categories: g.leafIds,
      })),
    );
  }

  async move(id: string, input: { startDay: string; endDay: string }, now = this.clock.now()): Promise<PromotionPlanView> {
    const plan = await this.upcomingPlan(id, now);
    this.checkDays(input, now);
    if (plan.startDay === input.startDay && plan.endDay === input.endDay) throw new BadRequestException('Ngày mới trùng ngày cũ');
    // Tính lại theo ngày mới; giữ mức giảm và hệ số Admin tự nhập, bỏ các số sửa tay vì không còn khớp ngày
    const choices = plan.groups.map((g) => ({
      categoryId: g.categoryId,
      percent: g.percent,
      multiplier: g.multiplierSource === 'ADMIN' ? g.multiplier : undefined,
    }));
    const groups = await this.compute({ ...input, groups: choices }, now, id);
    const busy = groups.find((g) => g.overlaps.length > 0);
    if (busy) throw new ConflictException(`Nhóm ${busy.name} đang có chương trình "${busy.overlaps[0]}" trùng ngày mới`);
    const changeNote = `Đã đổi ngày: trước là ${vnDate(plan.startDay)} – ${vnDate(plan.endDay)}. Đơn mua đã gửi vẫn giữ nguyên.`;
    return this.repository.moveDates(id, { ...input, changeNote, groups }, this.datesOf(input));
  }

  async cancel(id: string, now = this.clock.now()): Promise<PromotionPlanView> {
    const plan = await this.repository.findPlan(id);
    if (!plan) throw new NotFoundException('Không tìm thấy đợt khuyến mãi');
    if (plan.status === 'CANCELLED') throw new ConflictException('Đợt này đã hủy trước đó');
    if (plan.endDay < toVnDay(now)) throw new ConflictException('Đợt này đã kết thúc');
    return this.repository.cancelPlan(id, `Đã hủy ngày ${vnDate(toVnDay(now))}. Đơn mua đã gửi vẫn giữ nguyên.`);
  }

  async briefs(userId: string, now = this.clock.now()): Promise<PlanBrief[]> {
    const duty = dutyOf(await this.repository.roleNameOf(userId));
    if (!duty) return [];
    const today = toVnDay(now);
    const [plans, scope] = await Promise.all([
      this.repository.activePlans(today),
      duty === 'MANAGER' ? this.dataScope.execute(userId) : Promise.resolve(null),
    ]);
    const mine = scope ? visibleStores(scope) : undefined;
    return Promise.all(
      plans.map(async (plan) => {
        const cancelled = plan.status === 'CANCELLED';
        const progress = cancelled ? [] : await this.repository.progress(plan.sentAt);
        const sections = cancelled ? [] : this.sectionsOf(plan, progress).filter((s) => duty === 'ADMIN' || s.role === duty);
        return {
          id: plan.id,
          name: plan.name,
          startDay: plan.startDay,
          endDay: plan.endDay,
          status: plan.status,
          running: !cancelled && plan.startDay <= today,
          note: plan.note,
          changeNote: plan.changeNote,
          discounts: plan.groups.filter((g) => g.percent > 0).map((g) => ({ name: g.name, percent: g.percent })),
          sections: sections.filter((s) => !mine || !s.storeId || mine.includes(s.storeId)),
          canManage: duty === 'ADMIN',
        };
      }),
    );
  }

  private sectionsOf(plan: PromotionPlanView, progress: PlanProgressRow[]): PlanSection[] {
    const groups = plan.groups.filter((g) => g.percent > 0);
    if (!groups.length) return [];
    const storeIds = groups[0].stores.map((s) => s.storeId);
    const doneAt = (groupId: string, storeId?: string) =>
      progress
        .filter((p) => p.groupId === groupId && (storeId ? p.storeId === storeId : !storeIds.includes(p.storeId)))
        .reduce((s, p) => s + p.quantity, 0);
    const track = (line: BriefLine, done: number): BriefLine => (line.target > 0 ? { ...line, progress: done } : line);
    return [
      { role: 'WAREHOUSE', title: 'Kho tổng', lines: groups.map((g) => track(warehouseLine(g), doneAt(g.categoryId))) },
      ...groups[0].stores.map((first): PlanSection => ({
        role: 'MANAGER',
        title: first.storeName,
        storeId: first.storeId,
        lines: groups.flatMap((g) => {
          const store = g.stores.find((s) => s.storeId === first.storeId);
          return store ? [track(storeLine(g, store), doneAt(g.categoryId, first.storeId))] : [];
        }),
      })),
      { role: 'ACCOUNTANT', title: 'Kế toán', lines: accountantLines(groups, formatMoney).map((l) => track(l, doneAt(l.key))) },
    ];
  }

  private async compute(input: PlanInput, now: Date, ignorePlanId?: string): Promise<(GroupPlan & { leafIds: string[] })[]> {
    const today = toVnDay(now);
    const facts = await this.repository.facts({
      salesFrom: vnDayStart(addDays(today, -HISTORY_DAYS)),
      soldFrom: vnDayStart(addDays(today, -STORE_SALES_WINDOW_DAYS)),
      now,
      endDay: input.endDay,
      soonExpiryDay: addDays(today, SOON_EXPIRY_DAYS),
    });
    const promotions = ignorePlanId ? facts.promotions.filter((p) => p.planId !== ignorePlanId) : facts.promotions;
    const known = new Set(facts.groups.map((g) => g.id));
    if (input.groups.some((g) => !known.has(g.categoryId))) throw new BadRequestException('Có nhóm hàng không tồn tại hoặc không phải nhóm gốc');
    return facts.groups.map((g) => {
      const choice = input.groups.find((c) => c.categoryId === g.id) ?? { percent: 0 };
      return { ...planGroup(g, choice, { ...facts, promotions }, input, now), leafIds: g.leafIds.length ? g.leafIds : [g.id] };
    });
  }

  private async upcomingPlan(id: string, now: Date): Promise<PromotionPlanView> {
    const plan = await this.repository.findPlan(id);
    if (!plan) throw new NotFoundException('Không tìm thấy đợt khuyến mãi');
    if (plan.status === 'CANCELLED') throw new ConflictException('Đợt này đã hủy');
    if (plan.startDay <= toVnDay(now)) throw new ConflictException('Đợt đã bắt đầu, không đổi ngày được; có thể hủy đợt');
    return plan;
  }

  private checkDays(input: { startDay: string; endDay: string }, now: Date) {
    if (input.startDay <= toVnDay(now)) throw new BadRequestException('Ngày bắt đầu phải từ ngày mai trở đi');
    if (input.endDay < input.startDay) throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu trở đi');
    if (daysBetween(input.startDay, input.endDay) >= MAX_LENGTH_DAYS) throw new BadRequestException(`Một đợt dài tối đa ${MAX_LENGTH_DAYS} ngày`);
  }

  private datesOf(input: { startDay: string; endDay: string }) {
    return { startDate: vnDayStart(input.startDay), endDate: new Date(vnDayStart(addDays(input.endDay, 1)).getTime() - 1000) };
  }
}
