import { Tag } from 'antd'
import type { ReactNode } from 'react'

// Quy ước chung: xanh lá = hoàn tất · vàng = đang chờ · xanh dương = đang xử lý · đỏ = hủy / lỗi · xám = nháp
type Tone = 'success' | 'warning' | 'processing' | 'error' | 'default'

const known: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ xử lý', tone: 'warning' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'processing' },
  PROCESSING: { label: 'Đang xử lý', tone: 'processing' },
  SHIPPING: { label: 'Đang giao', tone: 'processing' },
  DELIVERED: { label: 'Đã giao', tone: 'processing' },
  COMPLETED: { label: 'Hoàn tất', tone: 'success' },
  PAID: { label: 'Đã thanh toán', tone: 'success' },
  UNPAID: { label: 'Chưa thanh toán', tone: 'warning' },
  REFUNDED: { label: 'Đã hoàn tiền', tone: 'default' },
  PARTIALLY_REFUNDED: { label: 'Hoàn tiền một phần', tone: 'default' },
  CANCELLED: { label: 'Đã hủy', tone: 'error' },
  FAILED: { label: 'Thất bại', tone: 'error' },
  EXPIRED: { label: 'Hết hạn', tone: 'error' },
  RETURNED: { label: 'Đã trả hàng', tone: 'default' },
  NEEDS_REVIEW: { label: 'Cần kiểm tra', tone: 'warning' },
  DRAFT: { label: 'Nháp', tone: 'default' },
  REQUESTED: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'processing' },
  REJECTED: { label: 'Từ chối', tone: 'error' },
  SHIPPED: { label: 'Đang chuyển', tone: 'processing' },
  IN_PROGRESS: { label: 'Đang thực hiện', tone: 'processing' },
  SENT: { label: 'Đã gửi nhà cung cấp', tone: 'processing' },
  PARTIALLY_RECEIVED: { label: 'Nhận một phần', tone: 'processing' },
  RECEIVED: { label: 'Đã nhận hàng', tone: 'success' },
  OPEN: { label: 'Đang mở', tone: 'processing' },
  CLOSED: { label: 'Đã đóng', tone: 'default' },
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'default' },
}

const toneColor: Record<Tone, string> = {
  success: 'success',
  warning: 'warning',
  processing: 'processing',
  error: 'error',
  default: 'default',
}

export function statusLabel(code?: string | null) {
  if (!code) return '—'
  return known[code]?.label ?? code
}

// Trạng thái bình thường (hoàn tất, nháp...) dịu và xám; trạng thái cần để ý (chờ, lỗi, hủy) nổi màu
export default function StatusTag({ code, label }: { code?: string | null; label?: string }) {
  if (!code) return <span>—</span>
  const entry = known[code]
  const tone = entry?.tone ?? 'default'
  const text = label ?? entry?.label ?? code
  if (tone === 'success' || tone === 'default') {
    return (
      <span className="glowup-calm">
        <i className={`glowup-dot${tone === 'success' ? ' is-ok' : ''}`} />
        {text}
      </span>
    )
  }
  if (tone === 'processing') return <Tag color="processing">{text}</Tag>
  return (
    <Tag color={toneColor[tone]} variant="solid" style={{ fontWeight: 700 }}>
      {text}
    </Tag>
  )
}

export function Flag({ tone, children }: { tone: 'danger' | 'warn'; children: ReactNode }) {
  return (
    <Tag color={tone === 'danger' ? 'error' : 'warning'} style={{ fontWeight: 600 }}>
      {children}
    </Tag>
  )
}
