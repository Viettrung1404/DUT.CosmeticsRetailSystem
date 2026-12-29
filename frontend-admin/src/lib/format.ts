import dayjs from 'dayjs'

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_MONTH = /^(\d{4})-(\d{2})$/

type DateInput = string | number | Date | dayjs.Dayjs | null | undefined

// Ngày dd/MM/yyyy ở mọi nơi trong giao diện
export function fmtDate(value: DateInput): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') {
    const m = ISO_DAY.exec(value)
    if (m) return `${m[3]}/${m[2]}/${m[1]}`
  }
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY') : String(value)
}

export function fmtDateTime(value: DateInput): string {
  if (value === null || value === undefined || value === '') return '—'
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : String(value)
}

export function fmtMonth(value: DateInput): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') {
    const m = ISO_MONTH.exec(value)
    if (m) return `${m[2]}/${m[1]}`
  }
  const d = dayjs(value)
  return d.isValid() ? d.format('MM/YYYY') : String(value)
}

// Nhãn kỳ báo cáo: 2026-10-30 → 30/10/2026, 2026-10 → 10/2026, 2026 giữ nguyên
export function fmtPeriod(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  const text = String(value)
  if (ISO_DAY.test(text)) return fmtDate(text)
  if (ISO_MONTH.test(text)) return fmtMonth(text)
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return fmtDate(text)
  return text
}

// Thay mọi ngày/tháng dạng ISO trong một câu (câu giải thích từ API) bằng dạng dd/MM/yyyy
export function fmtTextDates(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2/$1')
    .replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, '$2/$1')
}
