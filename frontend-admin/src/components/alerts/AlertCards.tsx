import { ExclamationCircleFilled, WarningFilled } from '@ant-design/icons'
import { Typography, theme } from 'antd'
import { Link } from 'react-router-dom'

export interface AlertItem {
  code: string
  level: 'GAP' | 'CHU_Y'
  count: number
  label: string
  link: string
  detail: string
}

const { Text } = Typography

// Dải "Cần xử lý": Gấp (đỏ) trước, Chú ý (vàng) sau, mục bằng 0 gom thành một dòng xám
export default function AlertCards({ alerts, loading }: { alerts?: AlertItem[]; loading?: boolean }) {
  const { token } = theme.useToken()
  if (!alerts) return null
  const active = alerts.filter((a) => a.count > 0)
  const quiet = alerts.filter((a) => a.count === 0)
  const palette = {
    GAP: { bg: token.colorErrorBg, border: token.colorError, strong: token.colorError, icon: <ExclamationCircleFilled /> },
    CHU_Y: { bg: token.colorWarningBg, border: token.colorWarning, strong: token.colorWarning, icon: <WarningFilled /> },
  }
  const ordered = [...active.filter((a) => a.level === 'GAP'), ...active.filter((a) => a.level === 'CHU_Y')]
  return (
    <section aria-label="Cần xử lý" style={{ marginBottom: 16, opacity: loading ? 0.6 : 1 }}>
      <Typography.Title level={4} style={{ margin: '0 0 8px' }}>
        Cần xử lý
      </Typography.Title>
      {ordered.length === 0 ? (
        <Text type="secondary">Không có việc cần xử lý.</Text>
      ) : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
          {ordered.map((a) => {
            const p = palette[a.level]
            return (
              <Link
                key={a.code}
                to={a.link}
                title={a.detail}
                style={{
                  display: 'block',
                  padding: '12px 16px',
                  background: p.bg,
                  borderRadius: token.borderRadiusLG,
                  borderLeft: `6px solid ${p.border}`,
                  color: token.colorText,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ color: p.strong, fontSize: 28 }}>{p.icon}</span>
                  <span style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.1, color: p.strong }}>{a.count.toLocaleString('vi-VN')}</span>
                </div>
                <div style={{ fontWeight: 600, marginTop: 4 }}>{a.label}</div>
                <div style={{ color: token.colorTextSecondary, fontSize: token.fontSizeSM }}>{a.detail}</div>
                <div style={{ color: p.strong, fontWeight: 600, marginTop: 6 }}>Xem {a.label.toLowerCase()} →</div>
              </Link>
            )
          })}
        </div>
      )}
      {quiet.length > 0 && ordered.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
            Không có: {quiet.map((a) => a.label.toLowerCase()).join(' · ')}
          </Text>
        </div>
      )}
      {quiet.length > 0 && ordered.length === 0 && (
        <div style={{ marginTop: 4 }}>
          <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
            Đã kiểm: {quiet.map((a) => a.label.toLowerCase()).join(' · ')}
          </Text>
        </div>
      )}
    </section>
  )
}
