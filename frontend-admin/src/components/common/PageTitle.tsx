import { Typography } from 'antd'
import { useLocation } from 'react-router-dom'
import { resolveRoute } from '../../layouts/menuConfig'

// Tên trang lấy từ cùng nguồn với menu và đường dẫn vị trí để ba chỗ luôn khớp nhau
export default function PageTitle({ override }: { override?: string }) {
  const { pathname } = useLocation()
  return (
    <Typography.Title level={2} className="glowup-page-title">
      {override ?? resolveRoute(pathname).title}
    </Typography.Title>
  )
}
