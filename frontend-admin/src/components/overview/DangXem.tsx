import { Tag, Typography } from 'antd'

// Thẻ nhỏ cho biết trang đang lọc / điền sẵn theo nút vừa bấm ở trang Tổng quan
export default function DangXem({ name, onClose }: { name?: string; onClose?: () => void }) {
  if (!name) return null
  return (
    <div style={{ marginBottom: 12 }}>
      <Typography.Text type="secondary">Đang xem: </Typography.Text>
      <Tag color="processing" closable={Boolean(onClose)} onClose={onClose}>{name}</Tag>
    </div>
  )
}
