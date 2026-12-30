import { Button, Drawer, Space } from 'antd'
import type { ReactNode } from 'react'

interface FormDrawerProps {
  open: boolean
  title?: ReactNode
  onCancel: () => void
  onOk?: () => void
  okText?: string
  cancelText?: string
  confirmLoading?: boolean
  okButtonProps?: { danger?: boolean; disabled?: boolean }
  footer?: ReactNode | null
  width?: number | string
  className?: string
  destroyOnHidden?: boolean
  children?: ReactNode
}

// Thay cho Modal ở màn nhập liệu: ngăn kéo bên phải không phủ mờ, trang chính vẫn cuộn và bấm được
export default function FormDrawer({ open, title, onCancel, onOk, okText = 'Lưu', cancelText = 'Hủy', confirmLoading, okButtonProps, footer, width = 640, destroyOnHidden = true, children }: FormDrawerProps) {
  const autoFooter =
    footer === undefined && onOk ? (
      <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button onClick={onCancel}>{cancelText}</Button>
        <Button type="primary" loading={confirmLoading} onClick={onOk} {...okButtonProps}>
          {okText}
        </Button>
      </Space>
    ) : (
      footer
    )
  return (
    <Drawer
      open={open}
      title={title}
      onClose={onCancel}
      placement="right"
      size={width as number | string}
      mask={false}
      resizable
      destroyOnHidden={destroyOnHidden}
      footer={autoFooter ?? undefined}
      styles={{ wrapper: { maxWidth: '96vw' }, body: { background: '#f8fafc' } }}
    >
      {children}
    </Drawer>
  )
}
