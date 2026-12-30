import { PageContainer } from '@ant-design/pro-components'
import { Typography } from 'antd'
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { resolveRoute } from '../../layouts/menuConfig'

interface Props {
  title?: string
  subTitle?: ReactNode
  extra?: ReactNode
  tags?: ComponentProps<typeof PageContainer>['tags']
  onBack?: () => void
}

// Khuôn trang: tiêu đề trang (mặc định lấy từ menu) + mô tả ngắn + nút chung bên phải; đường dẫn vị trí do AdminLayout đã hiển thị nên tắt ở đây
export default function TrangKhung({ title, subTitle, extra, tags, onBack, children }: PropsWithChildren<Props>) {
  const { pathname } = useLocation()
  return (
    <PageContainer
      title={<Typography.Title level={2} className="glowup-page-title">{title ?? resolveRoute(pathname).title}</Typography.Title>}
      subTitle={subTitle}
      tags={tags}
      extra={extra}
      onBack={onBack}
      breadcrumbRender={false}
      header={{ breadcrumb: undefined, ghost: true, style: { padding: '0 0 16px' } }}
      style={{ padding: 0 }}
      childrenContentStyle={{ padding: 0 }}
    >
      {children}
    </PageContainer>
  )
}
