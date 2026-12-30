import { fmtTextDates } from './format'

const vi = (v: number, digits = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: digits })

// Tiền viết gọn: 1,11 tỷ · 410 tr · 640.000đ
export function shortMoney(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  if (abs >= 1e9) return `${sign}${vi(abs / 1e9, 2)} tỷ`
  if (abs >= 1e8) return `${sign}${vi(abs / 1e6, 0)} tr`
  if (abs >= 1e6) return `${sign}${vi(abs / 1e6)} tr`
  return `${sign}${vi(Math.round(abs / 1000) * 1000, 0)}đ`
}

export const num = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : vi(v, digits))
export const percent = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : `${vi(v, digits)}%`)
export const signed = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${vi(Math.abs(v), digits)}%`
export const changeOf = (now: number, before: number | null | undefined) => (before ? ((now - before) / before) * 100 : null)

export const storeShort = (name: string | null | undefined) => (name ?? '').replace(/^GlowUp\s+/i, '') || '—'

// Câu giải thích lấy từ API: đổi ngày ISO, đổi mã cửa hàng thành tên
export function readable(text: string | null | undefined, stores: { code: string; name: string }[] = []) {
  let out = fmtTextDates(text).replace(/ \(lift\)/g, '')
  stores.forEach((s) => {
    out = out.split(s.code).join(storeShort(s.name))
  })
  return out
}
