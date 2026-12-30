import { Inject, Injectable } from '@nestjs/common';
import { IReportRepository, REPORT_REPOSITORY } from '../../domain/repositories/report.repository.interface';
import { ReportScopeService } from '../services/report-scope.service';
import { buildMeta, toVnDay } from '../utils/report-calculations';
import { allocateSupplierDebt, SUPPLIER_TERM_DAYS } from '../utils/stock-calculations';
import { explainCashOutflow } from '../utils/stock-explanations';

export interface CashOutflowInput {
  horizonDays?: number;
  asOf?: string;
}

// R10: tiền sắp phải chi = nợ NCC đến hạn (G1) + lương cố định tháng (G3) + hoa hồng chưa chi; chỉ người có REPORT_REVENUE
@Injectable()
export class GetCashOutflowUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly repository: IReportRepository,
    private readonly scope: ReportScopeService,
  ) {}

  async execute(userId: string, input: CashOutflowInput, now = new Date()) {
    const horizonDays = input.horizonDays ?? 30;
    const asOfDay = input.asOf ?? toVnDay(now);
    const storeIds = await this.scope.stores(userId);
    // Công nợ NCC thuộc cả chuỗi: chỉ người có phạm vi toàn chuỗi mới thấy
    const chainWide = storeIds === undefined;
    const [payroll, receipts, paid] = await Promise.all([
      this.repository.payrollSummary(storeIds),
      chainWide ? this.repository.supplierReceipts() : Promise.resolve([]),
      chainWide ? this.repository.supplierPaidTotals() : Promise.resolve([]),
    ]);
    const debts = chainWide
      ? allocateSupplierDebt(receipts, new Map(paid.map((p) => [p.supplierId, p.amount])), asOfDay, horizonDays)
      : [];
    const sum = (pick: (d: (typeof debts)[number]) => number) => Math.round(debts.reduce((s, d) => s + pick(d), 0));
    const supplier = chainWide
      ? {
          balance: sum((d) => d.balance),
          overdue: sum((d) => d.overdue),
          overdueSuppliers: debts.filter((d) => d.overdue > 0).length,
          dueInHorizon: sum((d) => d.dueInHorizon),
          dueLater: sum((d) => d.dueLater),
          paymentTermDays: SUPPLIER_TERM_DAYS,
          suppliers: debts.slice(0, 10),
        }
      : null;
    const salaryInHorizon = Math.round((payroll.monthlySalary * horizonDays) / 30);
    const total =
      (supplier ? supplier.overdue + supplier.dueInHorizon : 0) + salaryInHorizon + payroll.pendingCommission;
    return {
      asOf: asOfDay,
      horizonDays,
      supplierDebt: supplier,
      payroll: {
        activeEmployees: payroll.activeEmployees,
        monthlySalary: Math.round(payroll.monthlySalary),
        salaryInHorizon,
      },
      pendingCommission: Math.round(payroll.pendingCommission),
      totalOutflow: Math.round(total),
      explanation: explainCashOutflow({
        horizonDays,
        total,
        supplier,
        salary: salaryInHorizon,
        commission: payroll.pendingCommission,
      }),
      meta: buildMeta('tri_thuc', [], [
        'G1',
        'G3',
        `Lương cố định tính theo tỷ lệ ${horizonDays}/30 của tổng lương tháng, không theo ngày trả lương`,
      ]),
    };
  }
}
