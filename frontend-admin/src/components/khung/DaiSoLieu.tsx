import { ProCard } from '@ant-design/pro-components'
import { theme } from 'antd'
import type { ReactNode } from 'react'
import TheSoLieu from './TheSoLieu'

export interface MucSoLieu {
  title: string
  value: ReactNode
  moc?: ReactNode
  note?: ReactNode
}

// Dải tóm tắt: một khối, các thẻ số chia cột đều và lấp hết chiều ngang
export default function DaiSoLieu({ items, loading }: { items: MucSoLieu[]; loading?: boolean }) {
  const { token } = theme.useToken()
  return (
    <ProCard variant="outlined" loading={loading} styles={{ body: { padding: token.padding } }}>
      <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: `repeat(auto-fit, minmax(${items.length > 4 ? 150 : 200}px, 1fr))` }}>
        {items.map((it) => (
          <TheSoLieu key={it.title} {...it} />
        ))}
      </div>
    </ProCard>
  )
}
