import { Descriptions, Drawer } from 'antd'
import type { MouseEvent, ReactNode } from 'react'

export function openOnRowClick(open: () => void) {
  return {
    style: { cursor: 'pointer' },
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (!(event.target as HTMLElement).closest('button, a, input, .ant-select, .ant-popover, .ant-modal')) open()
    },
  }
}

interface Props { title: ReactNode; open: boolean; onClose: () => void; items: [string, ReactNode][] }

export default function RowDetailDrawer({ title, open, onClose, items }: Props) {
  return (
    <Drawer title={title} open={open} onClose={onClose} size={520} styles={{ wrapper: { maxWidth: '96vw' } }} destroyOnHidden>
      <Descriptions bordered size="small" column={1}>
        {items.map(([label, value]) => <Descriptions.Item key={label} label={label}>{value ?? '—'}</Descriptions.Item>)}
      </Descriptions>
    </Drawer>
  )
}
