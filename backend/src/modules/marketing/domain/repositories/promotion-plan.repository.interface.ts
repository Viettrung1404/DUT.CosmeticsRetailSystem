import { GroupPlan, PlanFacts } from '../promotion-plan';

export const PROMOTION_PLAN_REPOSITORY = Symbol('IPromotionPlanRepository');

export type PlanStatus = 'SENT' | 'CANCELLED';

export interface PromotionPlanView {
  id: string;
  name: string;
  startDay: string;
  endDay: string;
  status: PlanStatus;
  note: string | null;
  changeNote: string | null;
  groups: GroupPlan[];
  sentAt: Date;
}

export interface PlanPromotionInput {
  name: string;
  value: number;
  startDate: Date;
  endDate: Date;
  categories: string[];
}

// Số đã lập chứng từ từ lúc gửi đợt, theo nhóm hàng gốc và nơi nhận
export interface PlanProgressRow {
  groupId: string;
  storeId: string;
  quantity: number;
}

export interface IPromotionPlanRepository {
  facts(input: { salesFrom: Date; soldFrom: Date; now: Date; endDay: string; soonExpiryDay: string }): Promise<PlanFacts>;
  roleNameOf(userId: string): Promise<string | null>;
  activePlans(fromDay: string): Promise<PromotionPlanView[]>;
  findPlan(id: string): Promise<PromotionPlanView | null>;
  progress(since: Date): Promise<PlanProgressRow[]>;
  createPlan(
    plan: Omit<PromotionPlanView, 'id' | 'status' | 'changeNote'> & { createdBy: string },
    promotions: PlanPromotionInput[],
  ): Promise<PromotionPlanView>;
  moveDates(id: string, data: Pick<PromotionPlanView, 'startDay' | 'endDay' | 'changeNote' | 'groups'>, dates: { startDate: Date; endDate: Date }): Promise<PromotionPlanView>;
  cancelPlan(id: string, changeNote: string): Promise<PromotionPlanView>;
}
