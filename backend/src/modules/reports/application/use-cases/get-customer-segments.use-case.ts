import { Injectable } from '@nestjs/common';
import { RfmService } from '../services/rfm.service';
import { buildMeta, summarizeSegments } from '../utils/report-calculations';
import { explainSegments } from '../utils/stock-explanations';

@Injectable()
export class GetCustomerSegmentsUseCase {
  constructor(private readonly rfm: RfmService) {}

  async execute(userId: string, input: { storeId?: string }, now = new Date()) {
    const { windowFrom, windowTo, customers } = await this.rfm.compute(userId, input.storeId, now);
    const segments = summarizeSegments(customers);
    return {
      windowFrom,
      windowTo,
      totalCustomers: customers.length,
      segments,
      explanation: explainSegments(customers.length, segments),
      meta: buildMeta('tri_thuc', [], [], '12 tháng gần nhất'),
    };
  }
}
