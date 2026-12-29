import { useMemo } from 'react'
import { useOverviewData } from '../../lib/overviewData'
import { canAccess, readPermissions } from '../../lib/permissions'

export interface StoreInfo {
  id: string
  code: string
  name: string
  type: string
  isActive?: boolean
}

export const can = (...codes: string[]) => canAccess(readPermissions(), codes)

export function useStores() {
  const allowed = can('REPORT_VIEW_BASIC', 'REPORT_REVENUE', 'REPORT_STAFF_PERF', 'REPORT_FORECAST', 'INVENTORY_VIEW')
  const direct = useOverviewData<StoreInfo[]>(allowed ? '/admin/stores' : null, undefined, 0)
  return useMemo(() => {
    const stores: StoreInfo[] = direct.data ?? []
    return {
      ready: Boolean(direct.data || direct.error),
      stores,
      retail: stores.filter((s) => s.type !== 'WAREHOUSE' && s.isActive !== false),
      warehouse: stores.find((s) => s.type === 'WAREHOUSE'),
    }
  }, [direct.data, direct.error])
}
