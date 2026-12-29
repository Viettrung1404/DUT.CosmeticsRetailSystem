import { ArrowDownOutlined, ArrowUpOutlined, MinusOutlined } from '@ant-design/icons'
import { StatisticCard } from '@ant-design/pro-components'
import { Typography, theme } from 'antd'
import type { ReactNode } from 'react'

const { Text } = Typography

export const phanTram = (v: number) => `${v > 0 ? '+' : ''}${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`

// Mốc so: mũi tên + % + tên mốc; chưa có mốc thì nói rõ
// inverse: tăng là xấu (vd. tỷ lệ hủy); unit 'điểm %' khi mốc so là hiệu hai tỷ lệ; neutral: chỉ nêu, không khen chê
export function MocSo({ value, label, inverse, neutral, unit = '%' }: { value?: number | null; label: string; inverse?: boolean; neutral?: boolean; unit?: string }) {
  const { token } = theme.useToken()
  if (value === null || value === undefined) return <Text type="secondary">Chưa có số để {label}</Text>
  const Icon = value > 0 ? ArrowUpOutlined : value < 0 ? ArrowDownOutlined : MinusOutlined
  const good = inverse ? value < 0 : value > 0
  const color = value === 0 || neutral ? token.colorTextSecondary : good ? token.colorSuccess : token.colorError
  return (
    <Text type="secondary">
      <span style={{ color, fontWeight: 600 }}>
        <Icon /> {unit === '%' ? phanTram(value) : `${phanTram(value).slice(0, -1)} ${unit}`}
      </span>{' '}
      {label}
    </Text>
  )
}

interface Props {
  title: string
  value: ReactNode
  moc?: ReactNode
  note?: ReactNode
}

// Thẻ số liệu: nhãn nhỏ, số to, một dòng mốc so, một dòng ghi chú xám; không viền riêng để đặt trong khối cha
export default function TheSoLieu({ title, value, moc, note }: Props) {
  return (
    <StatisticCard
      ghost
      styles={{ body: { padding: 0 } }}
      statistic={{
        title,
        value: value as string | number,
        styles: { content: { fontWeight: 600, fontSize: 28, fontVariantNumeric: 'tabular-nums' } },
        description:
          moc || note ? (
            <div style={{ display: 'grid', gap: 2 }}>
              {moc}
              {note && <Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>{note}</Text>}
            </div>
          ) : undefined,
      }}
    />
  )
}
