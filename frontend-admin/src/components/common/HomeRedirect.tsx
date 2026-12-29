import { Navigate } from 'react-router-dom'
import { canAccess, readPermissions } from '../../lib/permissions'
import { dashboardLeaf, menuGroups } from '../../layouts/menuConfig'

export default function HomeRedirect() {
  const granted = readPermissions()
  if (canAccess(granted, dashboardLeaf.perms)) return <Navigate to={dashboardLeaf.path} replace />
  // Nhân viên kho không xem doanh thu nên vào thẳng Tổng quan kho, nơi có khối việc của họ
  if (!canAccess(granted, ['ORDER_POS_CREATE']) && canAccess(granted, ['INVENTORY_VIEW'])) return <Navigate to="/admin/inventory/overview" replace />
  const first = menuGroups.flatMap((g) => g.children).find((c) => canAccess(granted, c.perms))
  return <Navigate to={first?.path ?? dashboardLeaf.path} replace />
}
