import { ArrowDownOutlined, ArrowUpOutlined, MinusOutlined } from '@ant-design/icons'
import { Collapse, Select, Space, Typography } from 'antd'
import { useEffect, useState, type ReactNode } from 'react'
import { apiGet } from '../../api/sprint5Api'

export interface StoreOption {
  id: string
  code: string
  name: string
  type: string
  isActive: boolean
}

// Chọn cửa hàng theo tên, lấy từ cửa hàng trong phạm vi quyền của người xem
export function StoreSelect({
  value,
  onChange,
  width = 220,
  placeholder = 'Tất cả cửa hàng',
  kind = 'all',
  anyWarehouse = false,
}: {
  value?: string
  onChange: (id: string | undefined) => void
  width?: number
  placeholder?: string
  kind?: 'all' | 'retail' | 'warehouse'
  anyWarehouse?: boolean
}) {
  const [stores, setStores] = useState<StoreOption[]>([])
  useEffect(() => {
    let active = true
    apiGet<StoreOption[]>('/admin/stores', anyWarehouse ? { warehousesOnly: true } : undefined)
      .then((rows) => active && setStores(rows ?? []))
      .catch(() => active && setStores([]))
    return () => {
      active = false
    }
  }, [anyWarehouse])
  const options = stores
    .filter((s) => (kind === 'all' ? true : kind === 'warehouse' ? s.type === 'WAREHOUSE' : s.type !== 'WAREHOUSE' && s.isActive))
    .map((s) => ({ value: s.id, label: s.isActive ? s.name : `${s.name} (đã đóng)` }))
  const only = stores.filter((s) => (kind === 'all' ? true : kind === 'warehouse' ? s.type === 'WAREHOUSE' : s.type !== 'WAREHOUSE' && s.isActive))
  const lone = only.length === 1 ? only[0].id : undefined
  useEffect(() => {
    if (lone && value !== lone && stores.length === 1) onChange(lone)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lone, stores.length])
  if (stores.length === 1 && lone && !value) {
    return <Select style={{ width }} value={stores[0].id} options={options} disabled />
  }
  return (
    <Select
      allowClear
      showSearch
      optionFilterProp="label"
      style={{ width }}
      placeholder={placeholder}
      notFoundContent="Không có nơi phù hợp trong phạm vi của bạn"
      value={value}
      onChange={(v) => onChange(v ?? undefined)}
      options={options}
    />
  )
}

interface NamedRow { id: string; name: string }

function useNamedList(url: string) {
  const [rows, setRows] = useState<NamedRow[]>([])
  useEffect(() => {
    let active = true
    apiGet<{ data?: NamedRow[] } | NamedRow[]>(url, { limit: 100 })
      .then((r) => active && setRows(Array.isArray(r) ? r : r.data ?? []))
      .catch(() => active && setRows([]))
    return () => {
      active = false
    }
  }, [url])
  return rows
}

function NamedSelect({ url, placeholder, value, onChange, width }: { url: string; placeholder: string; value?: string; onChange: (id: string | undefined) => void; width: number }) {
  const rows = useNamedList(url)
  return (
    <Select
      allowClear
      showSearch
      optionFilterProp="label"
      style={{ width }}
      placeholder={placeholder}
      value={value}
      onChange={(v) => onChange(v ?? undefined)}
      options={rows.map((r) => ({ value: r.id, label: r.name }))}
    />
  )
}

export const CategorySelect = (p: { value?: string; onChange: (id: string | undefined) => void; width?: number }) => (
  <NamedSelect url="/admin/categories" placeholder="Tất cả danh mục" width={p.width ?? 200} value={p.value} onChange={p.onChange} />
)
export const BrandSelect = (p: { value?: string; onChange: (id: string | undefined) => void; width?: number }) => (
  <NamedSelect url="/admin/brands" placeholder="Tất cả thương hiệu" width={p.width ?? 200} value={p.value} onChange={p.onChange} />
)

export const formatPercent = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`

export function Delta({ value, suffix }: { value: number | null | undefined; suffix: string }) {
  if (value === null || value === undefined) return <span className="glowup-kpi-delta">Chưa có mốc so {suffix}</span>
  const Icon = value > 0 ? ArrowUpOutlined : value < 0 ? ArrowDownOutlined : MinusOutlined
  const cls = value > 0 ? 'glowup-delta-up' : value < 0 ? 'glowup-delta-down' : ''
  return (
    <div className="glowup-kpi-delta">
      <span className={cls}>
        <Icon /> {formatPercent(value)}
      </span>{' '}
      {suffix}
    </div>
  )
}

export function KpiCard({ label, value, delta, deltaText, note }: { label: string; value: ReactNode; delta?: number | null; deltaText?: string; note?: ReactNode }) {
  return (
    <div className="glowup-kpi">
      <div className="glowup-kpi-label">{label}</div>
      <div className="glowup-kpi-value">{value}</div>
      {deltaText !== undefined && <Delta value={delta} suffix={deltaText} />}
      {note && <div className="glowup-kpi-delta">{note}</div>}
    </div>
  )
}

export function Explain({ children }: { children?: ReactNode }) {
  if (!children) return null
  return <div className="glowup-explain">{children}</div>
}

interface Meta {
  layer?: string
  formulas?: string[]
  assumptions?: string[]
  comparedTo?: string
}

const layerLabel: Record<string, string> = {
  du_lieu: 'Dữ liệu',
  thong_tin: 'Thông tin (chỉ số liệu, chưa kết luận)',
  tri_thuc: 'Tri thức (có giải thích nguyên nhân)',
}

// Công thức và giả định để người xem tự kiểm; mặc định gập lại
export function FormulaNote({ meta, extra }: { meta?: Meta; extra?: ReactNode }) {
  if (!meta && !extra) return null
  return (
    <Collapse
      ghost
      size="small"
      items={[
        {
          key: 'formula',
          label: <span className="glowup-formula">Cách tính và giả định</span>,
          children: (
            <Space direction="vertical" size={4} className="glowup-formula">
              {meta?.layer && <span>Mức kết quả: {layerLabel[meta.layer] ?? meta.layer}</span>}
              {meta?.formulas && meta.formulas.length > 0 && <span>Công thức dùng: {meta.formulas.join(', ')} (theo sổ công thức của hệ thống)</span>}
              {meta?.comparedTo && <span>Mốc so sánh: {meta.comparedTo}</span>}
              {meta?.assumptions?.map((a) => (
                <span key={a}>Giả định: {a}</span>
              ))}
              {extra}
            </Space>
          ),
        },
      ]}
    />
  )
}

// Phần chi tiết nặng (biểu đồ, bảng) chỉ mở khi người dùng bấm
export function Details({ items, defaultOpen = [] }: { items: { key: string; title: string; hint?: string; content: ReactNode }[]; defaultOpen?: string[] }) {
  return (
    <Collapse
      className="glowup-details"
      defaultActiveKey={defaultOpen}
      destroyOnHidden
      items={items.map((it) => ({
        key: it.key,
        label: (
          <Space size={8}>
            <Typography.Text strong>{it.title}</Typography.Text>
            {it.hint && <span className="glowup-muted">{it.hint}</span>}
          </Space>
        ),
        children: it.content,
      }))}
    />
  )
}

export const vnd = (n: number | null | undefined) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(n ?? 0))
export const million = (n: number) => `${(n / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`
