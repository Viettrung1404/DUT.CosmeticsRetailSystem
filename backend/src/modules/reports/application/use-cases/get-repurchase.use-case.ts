import { Inject, Injectable } from '@nestjs/common';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../services/report-scope.service';
import { addMonths, buildMeta, toVnDay, vnDayStart } from '../utils/report-calculations';
import { repurchaseGroups } from '../utils/stock-calculations';
import { explainRepurchase } from '../utils/stock-explanations';

// R15: tỷ lệ mua lại (F16) trong 12 tháng gần nhất, theo thành viên / khách quầy và theo hạng
@Injectable()
export class GetRepurchaseUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: { storeId?: string }, now = new Date()) {
    const base = await this.scope.filter(userId, { storeId: input.storeId }, now);
    const toDay = toVnDay(now);
    const fromDay = `${addMonths(toDay.slice(0, 7), -12)}${toDay.slice(7)}`;
    const rows = await this.repository.customerGroups({
      storeIds: base.storeIds,
      employeeId: base.employeeId,
      from: vnDayStart(fromDay),
      to: now,
    });
    const groups = repurchaseGroups(rows);
    return {
      windowFrom: fromDay,
      windowTo: toDay,
      ...groups,
      explanation: explainRepurchase(groups.overall, groups.byMembership, groups.byTier),
      meta: buildMeta('tri_thuc', ['F16'], [], '12 tháng gần nhất'),
    };
  }
}
