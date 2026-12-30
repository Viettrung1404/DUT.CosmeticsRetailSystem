import { ReportClock } from '../report-clock.service';

describe('ReportClock', () => {
  const saved = process.env.REPORT_NOW;
  afterEach(() => {
    if (saved === undefined) delete process.env.REPORT_NOW;
    else process.env.REPORT_NOW = saved;
  });

  it('có REPORT_NOW thì mọi lần gọi đều trả đúng thời điểm đó', () => {
    process.env.REPORT_NOW = '2026-11-27T16:00:00+07:00';
    expect(new ReportClock().now().toISOString()).toBe('2026-11-27T09:00:00.000Z');
  });

  it('không có hoặc để trống thì dùng giờ thật', () => {
    delete process.env.REPORT_NOW;
    const before = Date.now();
    expect(new ReportClock().now().getTime()).toBeGreaterThanOrEqual(before);
    process.env.REPORT_NOW = '  ';
    expect(Math.abs(new ReportClock().now().getTime() - Date.now())).toBeLessThan(1000);
  });

  it('giá trị không phải ngày giờ thì rơi về giờ thật', () => {
    process.env.REPORT_NOW = 'khong-phai-ngay';
    expect(Math.abs(new ReportClock().now().getTime() - Date.now())).toBeLessThan(1000);
  });
});
