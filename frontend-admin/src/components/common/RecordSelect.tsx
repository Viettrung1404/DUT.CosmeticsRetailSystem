import { Select } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { apiGet, type Page } from '../../api/sprint4Api'

interface Option { value: string; label: string }
type Row = Record<string, unknown> & { id: string }
type Kind = 'product' | 'variant' | 'stock' | 'category' | 'supplier' | 'department' | 'customer' | 'purchaseOrder' | 'promotion' | 'post'
interface Source { url: string; params?: object; toOptions: (row: Row) => Option[]; one?: boolean }

const by = (key: string) => (r: Row): Option[] => [{ value: r.id, label: String(r[key]) }]
const join = (...parts: unknown[]) => parts.filter(Boolean).join(' · ')

interface Variant { id: string; sku: string; isActive: boolean; option1Value: string | null; option2Value: string | null; option3Value: string | null }
interface StockVariant { id: string; sku: string; productName: string; optionLabel: string | null }

const SOURCES: Record<Kind, Source> = {
  product: { url: '/admin/products', toOptions: by('name'), one: true },
  variant: {
    url: '/admin/products',
    params: { isActive: true },
    toOptions: (r) => ((r.variants as Variant[]) ?? []).filter((v) => v.isActive)
      .map((v) => ({ value: v.id, label: join(r.name, v.option1Value, v.option2Value, v.option3Value, v.sku) })),
  },
  stock: {
    url: '/admin/inventory',
    toOptions: (r) => {
      const v = r.variant as StockVariant
      return [{ value: v.id, label: join(v.productName, v.optionLabel, v.sku) }]
    },
  },
  category: { url: '/admin/categories', toOptions: by('name'), one: true },
  supplier: { url: '/admin/suppliers', toOptions: by('name'), one: true },
  department: { url: '/admin/departments', toOptions: by('name') },
  customer: { url: '/admin/customers', toOptions: (r) => [{ value: r.id, label: join(r.fullName, r.phone, r.email) }] },
  purchaseOrder: { url: '/admin/purchase-orders', toOptions: by('poNumber') },
  promotion: { url: '/admin/promotions', toOptions: by('name') },
  post: { url: '/admin/blog/posts', toOptions: by('title') },
}

export default function RecordSelect({ kind, value, onChange, multiple, placeholder, width = '100%', storeId, supplierId, knownLabel }: {
  kind: Kind
  value?: string | string[]
  onChange?: (value: string | string[] | undefined) => void
  multiple?: boolean
  placeholder?: string
  width?: number | string
  storeId?: string
  supplierId?: string
  // Tên của giá trị điền sẵn từ trang khác, dùng khi danh sách đang tải chưa có nó
  knownLabel?: string
}) {
  const source = SOURCES[kind]
  const [options, setOptions] = useState<Option[]>([])
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [prefilled] = useState(value)
  const asked = useRef(new Set<string>())
  const remember = (list: Option[]) =>
    setLabels((old) => ({ ...old, ...Object.fromEntries(list.map((o) => [o.value, o.label])) }))

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      setLoading(true)
      const paged = kind === 'department' ? undefined
        : { page: 1, limit: 30, search: search.trim() || undefined, storeId, supplierId, ...source.params }
      apiGet<Page<Row> | Row[]>(source.url, paged)
        .then((r) => {
          if (!active) return
          const list = (Array.isArray(r) ? r : r.data ?? []).flatMap(source.toOptions)
          setOptions(list)
          remember(list)
        })
        .catch(() => active && setOptions([]))
        .finally(() => active && setLoading(false))
    }, search ? 300 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [kind, search, storeId, supplierId, source])

  const chosen = value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]
  const unknown = source.one ? chosen.filter((id) => id && !labels[id]).join(',') : ''
  useEffect(() => {
    const ids = unknown.split(',').filter((id) => id && !asked.current.has(id))
    ids.forEach((id) => asked.current.add(id))
    const askOne = (id: string) =>
      apiGet<Row>(`${source.url}/${id}`).then((r) => remember(source.toOptions(r))).catch(() => {})
    // Nhiều mục thì lấy tên theo trang, hỏi từng mục sẽ vượt giới hạn 100 lần gọi mỗi phút
    const askPages = async () => {
      const left = new Set(ids)
      for (let page = 1; page <= 20 && left.size > 0; page++) {
        const list = (await apiGet<Page<Row>>(source.url, { page, limit: 100 })).data ?? []
        const found = list.flatMap(source.toOptions)
        remember(found)
        found.forEach((o) => left.delete(o.value))
        if (list.length < 100) break
      }
      setLabels((old) => ({ ...Object.fromEntries([...left].map((id) => [id, 'Không còn trong danh mục'])), ...old }))
    }
    if (kind === 'product' && ids.length > 5) askPages().catch(() => {})
    else ids.forEach(askOne)
  }, [unknown, source, kind])

  const labelOf = (id: string) => labels[id] ?? (id === prefilled ? knownLabel : undefined) ?? 'Đang tải tên…'
  const shown = [...options]
  chosen.forEach((id) => { if (id && !options.some((o) => o.value === id)) shown.push({ value: id, label: labelOf(id) }) })

  return (
    <Select
      showSearch
      allowClear
      mode={multiple ? 'multiple' : undefined}
      maxTagCount={multiple ? 12 : undefined}
      style={{ width }}
      placeholder={placeholder}
      filterOption={kind === 'department' ? (text, o) => String(o?.label).toLowerCase().includes(text.toLowerCase()) : false}
      loading={loading}
      notFoundContent={loading ? 'Đang tìm…' : 'Không tìm thấy'}
      value={value ?? undefined}
      onSearch={setSearch}
      onChange={(v) => { setSearch(''); onChange?.(v ?? undefined) }}
      options={shown}
    />
  )
}

interface Batch { id: string; batchNumber: string; expiryDate: string; quantity: number }

export function BatchSelect({ storeId, variantId, value, onChange, width = '100%', placeholder = 'Lô (nếu có)' }: {
  storeId?: string
  variantId?: string
  value?: string
  onChange?: (value: string | undefined) => void
  width?: number | string
  placeholder?: string
}) {
  const [batches, setBatches] = useState<Batch[]>([])
  useEffect(() => {
    if (!storeId || !variantId) return
    let active = true
    apiGet<Page<Batch>>('/admin/batches', { storeId, productVariantId: variantId, limit: 100 })
      .then((r) => active && setBatches(r.data ?? []))
      .catch(() => active && setBatches([]))
    return () => { active = false; setBatches([]) }
  }, [storeId, variantId])
  return (
    <Select
      allowClear
      disabled={!storeId || !variantId}
      style={{ width }}
      placeholder={placeholder}
      notFoundContent="Mặt hàng này chưa có lô"
      value={value}
      onChange={(v) => onChange?.(v ?? undefined)}
      options={batches.map((b) => ({ value: b.id, label: `${b.batchNumber} · HSD ${dayjs(b.expiryDate).format('DD/MM/YYYY')} · còn ${b.quantity}` }))}
    />
  )
}
