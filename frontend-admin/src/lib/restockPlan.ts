import type { CoverageItem } from '../pages/overview/types'
import { num } from './overviewFormat'
import { RULES } from './overviewRules'

type PlanItem = Pick<CoverageItem, 'storeType' | 'onHand' | 'shortageQty' | 'soldInWindow' | 'incomingQty' | 'requestedQty' | 'warehouseOnHand'>

export interface Plan {
  text: string
  suggested: boolean
  transfer?: boolean
  order?: boolean
}

export function planFor(item: PlanItem, needAll: number, warehouseReorder?: number): Plan {
  if (item.storeType !== 'WAREHOUSE') return storePlan(item, needAll, warehouseReorder)
  const coming = item.incomingQty ?? 0
  if (coming > 0 && coming >= item.shortageQty) return { text: `Đang về ${num(coming)}, chờ nhận hàng`, suggested: false }
  if ((item.requestedQty ?? 0) > 0) return { text: 'Đã có đơn mua nháp, chờ kế toán duyệt', suggested: false }
  const enoughSales = item.soldInWindow >= RULES.shortageMinUnits
  return { text: enoughSales ? 'Cân nhắc đặt nhà cung cấp' : 'Xuất còn ít, theo dõi', suggested: enoughSales, order: true }
}

// Cửa hàng: số cần xin đã trừ hàng đang về và phiếu đang mở, không có ngưỡng bán tối thiểu
function storePlan(item: PlanItem, needAll: number, warehouseReorder?: number): Plan {
  const coming = (item.incomingQty ?? 0) + (item.requestedQty ?? 0)
  if (item.shortageQty <= 0) return { text: coming > 0 ? `Đang chờ ${num(coming)} từ phiếu đã mở` : 'Chưa cần xin thêm', suggested: false }
  const ask = `Cần xin ít nhất ${num(item.shortageQty)}`
  const stock = item.warehouseOnHand
  if (stock === undefined || stock === null) return { text: `${ask}; chưa biết tồn kho tổng`, suggested: true, transfer: true }
  if (stock <= 0) return { text: `${ask}, nhưng kho tổng đã hết: cân nhắc đặt nhà cung cấp`, suggested: true, order: true }
  if (stock < needAll) return { text: `${ask}; kho tổng chỉ đủ một phần, cân nhắc chuyển và đặt thêm`, suggested: true, transfer: true, order: true }
  const drained = warehouseReorder !== undefined && stock - needAll <= warehouseReorder
  return {
    text: `${ask}; kho tổng còn ${num(stock)}${drained ? ', sau đó kho tổng cũng cần đặt thêm' : ''}`,
    suggested: true,
    transfer: true,
    order: drained,
  }
}
