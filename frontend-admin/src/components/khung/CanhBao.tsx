import { CheckCircleOutlined, ExclamationCircleFilled, InfoCircleFilled, WarningFilled } from '@ant-design/icons'
import { Typography, theme } from 'antd'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

const { Text } = Typography

export type MucCanhBao = 'GAP' | 'CHU_Y'

export interface MucCanhBaoItem {
  code: string
  level: MucCanhBao
  count: number
  label: string
  link: string
  detail: string
}

// Thẻ cảnh báo: nền nhạt, số to; chỉ dòng hành động là liên kết
export function TheCanhBao({ item }: { item: MucCanhBaoItem }) {
  const { token } = theme.useToken()
  const gap = item.level === 'GAP'
  const mau = gap ? token.colorError : token.colorWarning
  return (
    <div
      style={{
        background: gap ? token.colorErrorBg : token.colorWarningBg,
        border: `1px solid ${gap ? token.colorErrorBorder : token.colorWarningBorder}`,
        borderRadius: token.borderRadiusLG,
        padding: `${token.paddingSM}px ${token.padding}px`,
        display: 'grid',
        gap: token.marginXXS,
        alignContent: 'start',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: token.marginSM, color: mau }}>
        {gap ? <ExclamationCircleFilled style={{ fontSize: token.fontSizeXL }} /> : <WarningFilled style={{ fontSize: token.fontSizeXL }} />}
        <span style={{ fontSize: token.fontSizeHeading2, fontWeight: token.fontWeightStrong, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
          {item.count.toLocaleString('vi-VN')}
        </span>
      </div>
      <Text strong style={{ color: token.colorText }}>{item.label}</Text>
      <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{item.detail}</Text>
      <Link to={item.link} style={{ color: mau, fontWeight: token.fontWeightStrong, textDecoration: 'none' }}>
        Xem {item.label.toLowerCase()} →
      </Link>
    </div>
  )
}

// Dải cảnh báo 3 mức: Gấp trước, Cần chú ý sau, mục bằng 0 gom một dòng xám
export function DaiCanhBao({ title, items, loading }: { title: string; items: MucCanhBaoItem[]; loading?: boolean }) {
  const { token } = theme.useToken()
  const dangCo = items.filter((a) => a.count > 0)
  const on = items.filter((a) => a.count === 0)
  const xepHang = [...dangCo.filter((a) => a.level === 'GAP'), ...dangCo.filter((a) => a.level === 'CHU_Y')]
  const dongOn = on.map((a) => a.label.toLowerCase()).join(' · ')
  return (
    <section aria-label={title} style={{ opacity: loading ? 0.6 : 1 }}>
      <div role="heading" aria-level={2} style={{ margin: `0 0 ${token.marginSM}px`, fontSize: token.fontSizeLG + 2, fontWeight: 700, color: token.colorText }}>{title}</div>
      {xepHang.length === 0 ? (
        <Text type="secondary">Không có việc cần xử lý.</Text>
      ) : (
        <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
          {xepHang.map((a) => (
            <TheCanhBao key={a.code} item={a} />
          ))}
        </div>
      )}
      {on.length > 0 && (
        <div style={{ marginTop: token.marginSM, display: 'flex', gap: token.marginXS, alignItems: 'baseline' }}>
          <CheckCircleOutlined style={{ color: token.colorSuccess, opacity: 0.6 }} />
          <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
            Không có việc ở mục: {dongOn}
          </Text>
        </div>
      )}
    </section>
  )
}

// Ghi chú thông tin: chữ xám nhỏ, có biểu tượng nhạt; cố ý không dùng nền màu để không giống cảnh báo
export function GhiChuThongTin({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>
      <InfoCircleFilled style={{ marginRight: 6, opacity: 0.55 }} />
      {children}
    </Text>
  )
}
