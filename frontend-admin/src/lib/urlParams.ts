import dayjs from 'dayjs'
import { useMemo } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { resolveRoute } from '../layouts/menuConfig'
import { canAccess, readPermissions } from './permissions'
import { reportNow } from './reportClock'

const DAY = 'YYYY-MM-DD'
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

// Đọc một lần lúc mở trang, dùng làm giá trị ban đầu cho bộ lọc sẵn có của trang
export const urlParam = (name: string): string | undefined => new URLSearchParams(window.location.search).get(name) || undefined

export function urlRange(): [dayjs.Dayjs, dayjs.Dayjs] | undefined {
  const from = urlParam('from')
  const to = urlParam('to')
  return from && to && ISO_DAY.test(from) && ISO_DAY.test(to) ? [dayjs(from), dayjs(to)] : undefined
}

export type PeriodKey = '7' | '28' | 'month'
export interface Period {
  from: string
  to: string
}

export function periodOf(key: PeriodKey): Period {
  if (key === 'month') {
    const month = reportNow().subtract(1, 'month')
    return { from: month.startOf('month').format(DAY), to: month.endOf('month').format(DAY) }
  }
  const to = reportNow().subtract(1, 'day')
  return { from: to.subtract(Number(key) - 1, 'day').format(DAY), to: to.format(DAY) }
}

export const previousPeriod = ({ from, to }: Period): Period => {
  const days = dayjs(to).diff(dayjs(from), 'day') + 1
  return { from: dayjs(from).subtract(days, 'day').format(DAY), to: dayjs(from).subtract(1, 'day').format(DAY) }
}

// Các tham số theo người dùng khi chuyển trang; from/to luôn là ngày, cửa hàng của phiếu chuyển dùng fromStoreId/toStoreId
const CARRIED = ['from', 'to', 'storeId'] as const
type Extra = Record<string, string | number | null | undefined>

export function canOpen(to: string) {
  if (to.startsWith('#')) return true
  return canAccess(readPermissions(), resolveRoute(to.split(/[?#]/)[0]).perms)
}

export function useOverviewParams() {
  const [search, setSearch] = useSearchParams()
  const { pathname } = useLocation()
  return useMemo(() => {
    const get = (k: string) => search.get(k) || undefined
    const from = get('from')
    const to = get('to')
    const valid = from && to && ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to
    const period: Period = valid ? { from, to } : periodOf('28')
    const periodKey = (['28', '7', 'month'] as PeriodKey[]).find((k) => {
      const p = periodOf(k)
      return p.from === period.from && p.to === period.to
    })
    const patch = (next: Extra) =>
      setSearch(
        (current) => {
          const out = new URLSearchParams(current)
          Object.entries(next).forEach(([k, v]) => (v === undefined || v === null || v === '' ? out.delete(k) : out.set(k, String(v))))
          return out
        },
        { replace: true },
      )
    const link = (path: string, extra: Extra = {}) => {
      if (path.startsWith('#')) return `${pathname}${search.size ? `?${search}` : ''}${path}`
      const [base, hash] = path.split('#')
      const out = new URLSearchParams()
      CARRIED.forEach((k) => get(k) && out.set(k, get(k)!))
      Object.entries(extra).forEach(([k, v]) => (v === undefined || v === null || v === '' ? out.delete(k) : out.set(k, String(v))))
      return `${base}${out.size ? `?${out}` : ''}${hash ? `#${hash}` : ''}`
    }
    return {
      period,
      periodKey,
      days: dayjs(period.to).diff(dayjs(period.from), 'day') + 1,
      previous: previousPeriod(period),
      storeId: get('storeId'),
      variantId: get('variantId'),
      sku: get('sku'),
      name: get('name'),
      categoryId: get('categoryId'),
      categoryName: get('categoryName'),
      patch,
      link,
    }
  }, [search, setSearch, pathname])
}

// Trang thao tác (tồn kho, chuyển kho, đơn mua...) nhận mặt hàng / cửa hàng từ nút của trang Tổng quan
export function useTargetParams() {
  const [search, setSearch] = useSearchParams()
  const get = (k: string) => search.get(k) || undefined
  const clear = () => setSearch({}, { replace: true })
  return {
    variantId: get('variantId'),
    productId: get('productId'),
    sku: get('sku'),
    name: get('name'),
    search: get('search'),
    status: get('status'),
    storeId: get('storeId'),
    fromStoreId: get('fromStoreId'),
    toStoreId: get('toStoreId'),
    supplierId: get('supplierId'),
    categoryId: get('categoryId'),
    categoryName: get('categoryName'),
    create: get('create') === '1',
    clear,
  }
}
