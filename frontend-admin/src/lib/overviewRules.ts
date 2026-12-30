import { reportNow } from './reportClock'

// Ngưỡng quyết định "Đề xuất" hay "Theo dõi thêm" ở các trang Tổng quan. Tất cả là mức tạm, chỉnh tại đây.
export const RULES = {
  revenueShiftPercent: 10,
  categoryShiftPercent: 20,
  categoryMinSharePercent: 10,
  breakEvenMinDays: 7,
  segmentMinCustomers: 30,
  segmentMinSpendPercent: 10,
  repurchaseMinCustomers: 100,
  repurchaseMinGapPoints: 10,
  itemMinUnits: 10,
  marginGapPoints: 10,
  minOrdersPerPeriod: 30,
  shortageMinUnits: 8,
  promoMinDays: 7,
  promoMinOrders: 30,
  deadUrgentDays: 90,
  capitalMaxDays: 90,
  shortageSharePercent: 10,
  minPeriodDaysForTrend: 28,
  coverageWindowDays: 28,
}

// Kỳ tổng kết tháng: từ ngày 26 tới ngày 5 tháng sau
export const inMonthlyReview = () => {
  const day = reportNow().date()
  return day >= 26 || day <= 5
}
