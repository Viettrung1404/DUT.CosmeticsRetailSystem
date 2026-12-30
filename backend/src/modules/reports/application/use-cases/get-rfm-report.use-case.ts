import { Injectable } from '@nestjs/common';
import { RfmService } from '../services/rfm.service';
import { buildMeta, summarizeSegments } from '../utils/report-calculations';
import { explainSegments } from '../utils/stock-explanations';

@Injectable()
export class GetRfmReportUseCase {
  constructor(private readonly rfm: RfmService) {}

  async execute(userId: string, input: { storeId?: string; segment?: string; limit?: number }, now = new Date()) {
    const { windowFrom, windowTo, customers } = await this.rfm.compute(userId, input.storeId, now);
    const listed = (input.segment ? customers.filter((c) => c.segment === input.segment) : customers)
      .sort((a, b) => b.monetary - a.monetary)
      .slice(0, input.limit ?? 100);
    const segments = summarizeSegments(customers);
    return {
      windowFrom,
      windowTo,
      totalCustomers: customers.length,
      segments,
      customers: listed,
      explanation: explainSegments(customers.length, segments),
      meta: buildMeta('tri_thuc', [], [], '12 tháng gần nhất'),
    };
  }
}
