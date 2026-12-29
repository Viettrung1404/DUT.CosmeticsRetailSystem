import { useOverviewParams } from '../../lib/urlParams'

interface Item {
  productVariantId: string
  productId?: string
  sku: string
  productName: string
  supplierId?: string | null
}

// Đường dẫn mang theo đúng mặt hàng sang trang khác; không bao giờ mang theo số lượng
export function useItemLinks() {
  const { link } = useOverviewParams()
  const base = (i: Item) => ({ variantId: i.productVariantId, sku: i.sku, name: i.productName })
  const noPeriod = { from: undefined, to: undefined, storeId: undefined }
  return {
    stock: (i: Item, storeId?: string) => link('/admin/inventory/overview', { ...base(i), storeId }),
    stockTable: (i: Item, storeId?: string) => link('/admin/inventory', { ...noPeriod, ...base(i), storeId }),
    transfer: (i: Item, toStoreId?: string, fromStoreId?: string) => link('/admin/inventory/transfers', { ...noPeriod, ...base(i), toStoreId, fromStoreId, create: 1 }),
    supplier: (i: Item) => link('/admin/suppliers/overview', { ...base(i), storeId: undefined }),
    purchase: (i: Item, storeId?: string) => link('/admin/purchase-orders', { ...noPeriod, ...base(i), storeId, supplierId: i.supplierId, create: 1 }),
    promotionOverview: (i: Item, storeId?: string) => link('/admin/marketing/overview', { ...base(i), storeId }),
    promotion: (i: Item) => link('/admin/promotions', { ...noPeriod, ...base(i), productId: i.productId, create: 1 }),
    batches: (i: Item, storeId?: string) => link('/admin/batches', { ...noPeriod, sku: i.sku, name: i.productName, storeId }),
    product: (i: Item) => link('/admin/products', { ...noPeriod, search: i.productName }),
  }
}
