import { apiDelete, apiGet, apiPost, unbox } from './sprint4Api'
import { axiosClient } from './axiosClient'

export type BundleChannel = 'POS' | 'ONLINE' | 'ALL'

export interface BundleItem {
  variantId: string
  sku: string
  productName: string
  variantName: string | null
  quantity: number
  listPrice: number
  isActive: boolean
  productActive: boolean
}

export interface Bundle {
  id: string
  code: string
  name: string
  price: number
  listTotal: number
  isActive: boolean
  startDate: string | null
  endDate: string | null
  channels: BundleChannel
  imageUrl: string | null
  items: BundleItem[]
  hasDiscontinuedItem: boolean
  availableBundles: number | null
}

export interface BundlePayload {
  code: string
  name: string
  price: number
  isActive?: boolean
  startDate?: string | null
  endDate?: string | null
  channels?: BundleChannel
}

export interface BundleListResult {
  data: Bundle[]
  meta: { itemCount: number }
}

export const listBundles = (params: { page?: number; limit?: number; search?: string; isActive?: boolean; storeId?: string }) =>
  apiGet<BundleListResult>('/admin/bundles', params)

export const createBundle = (body: BundlePayload & { items: { variantId: string; quantity: number }[] }) =>
  apiPost<Bundle>('/admin/bundles', body)

export async function updateBundle(id: string, body: Partial<BundlePayload>) {
  const response = await axiosClient.patch(`/admin/bundles/${id}`, body)
  return unbox<Bundle>(response.data)
}

export const upsertBundleItem = (id: string, variantId: string, quantity: number) =>
  apiPost<Bundle>(`/admin/bundles/${id}/items`, { variantId, quantity })

export const removeBundleItem = (id: string, variantId: string) =>
  apiDelete<Bundle>(`/admin/bundles/${id}/items/${variantId}`)

export interface BundleReportRow {
  bundleId: string
  code: string
  name: string
  bundlesSold: number
  revenue: number
  cost: number
  grossProfit: number
  grossMargin: number | null
}

export interface BundleReport {
  from: string
  to: string
  bundles: BundleReportRow[]
  totals: { bundlesSold: number; revenue: number; cost: number; grossProfit: number }
  explanation: string
}

export const getBundleReport = (params: { from?: string; to?: string; storeId?: string }) =>
  apiGet<BundleReport>('/admin/reports/bundles', params)
