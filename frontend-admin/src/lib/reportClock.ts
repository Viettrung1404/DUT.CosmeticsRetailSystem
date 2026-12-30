import dayjs from 'dayjs'

// "Bây giờ" của trang thống kê: ưu tiên giá trị server trả trong meta.now, sau đó VITE_REPORT_NOW, cuối cùng là giờ máy
let serverNow: string | null = null

export const reportNow = () => dayjs(serverNow ?? (import.meta.env.VITE_REPORT_NOW || undefined))

export function rememberReportNow(payload: unknown) {
  const now = (payload as { meta?: { now?: unknown } } | null)?.meta?.now
  if (typeof now === 'string' && dayjs(now).isValid()) serverNow = now
}
