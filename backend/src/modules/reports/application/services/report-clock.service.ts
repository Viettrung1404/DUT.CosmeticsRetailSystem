import { Injectable, Logger } from '@nestjs/common';

// Nguồn "bây giờ" duy nhất của báo cáo; biến môi trường REPORT_NOW (ISO) cố định thời điểm này để demo
@Injectable()
export class ReportClock {
  private readonly logger = new Logger(ReportClock.name);
  private warned = false;

  now(): Date {
    const raw = process.env.REPORT_NOW?.trim();
    if (!raw) return new Date();
    const fixed = new Date(raw);
    if (Number.isNaN(fixed.getTime())) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn('REPORT_NOW không phải ngày giờ ISO hợp lệ, báo cáo dùng giờ thật');
      }
      return new Date();
    }
    return fixed;
  }
}
