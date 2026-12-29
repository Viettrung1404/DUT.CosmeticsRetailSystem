import { DownloadOutlined, ReloadOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons'
import { ProCard } from '@ant-design/pro-components'
import { Alert, Button, Input, Space, Typography, message, theme } from 'antd'
import Table from '../../components/common/DataTable'
import { BrandSelect, CategorySelect, StoreSelect } from '../../components/analytics/StatBlocks'
import type { TablePaginationConfig } from 'antd/es/table'
import type { DataColumn } from '../../components/common/DataTable'
import { Flag } from '../../components/common/StatusTag'
import dayjs from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { getAdminInventory } from '../../api/operationsApi'
import type { InventoryItem, InventoryQuery, StockStatus } from '../../types/operations'
import { TrangKhung, TrangThaiTrong } from '../../components/khung'
import DangXem from '../../components/overview/DangXem'
import { useTargetParams } from '../../lib/urlParams'

import RowDetailDrawer, { openOnRowClick } from '../../components/common/RowDetailDrawer'

const { Text } = Typography

export default function InventoryPage() {
  const { token } = theme.useToken()
  const [messageApi, contextHolder] = message.useMessage()
  const fromUrl = useTargetParams()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<InventoryItem[]>([])
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState<InventoryQuery>({ page: 1, limit: 20, order: 'DESC', search: fromUrl.sku, storeId: fromUrl.storeId })
  const [keyword, setKeyword] = useState(fromUrl.sku ?? '')
  const [storeId, setStoreId] = useState(fromUrl.storeId)
  const [categoryId, setCategoryId] = useState<string>()
  const [brandId, setBrandId] = useState<string>()
  const [more, setMore] = useState(false)
  const [viewing, setViewing] = useState<InventoryItem | null>(null)

  const load = async (next: InventoryQuery = query) => {
    setLoading(true)
    setError('')
    try {
      const result = await getAdminInventory(next)
      setRows(result.data ?? [])
      setTotal(Number(result.meta?.itemCount ?? 0))
    } catch {
      setError('Không thể tải dữ liệu tồn kho. Kiểm tra kết nối rồi thử lại.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(query)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, query.limit, query.status, query.storeId, query.categoryId, query.brandId])

  const [counts, setCounts] = useState<Record<string, number | null>>({})
  useEffect(() => {
    let active = true
    const base = { page: 1, limit: 1, storeId: query.storeId, categoryId: query.categoryId, brandId: query.brandId, search: query.search } as InventoryQuery
    ;(['', 'OUT_OF_STOCK', 'LOW_STOCK', 'IN_STOCK'] as const).forEach((status) => {
      getAdminInventory({ ...base, status: status || undefined })
        .then((r) => active && setCounts((c) => ({ ...c, [status]: Number(r.meta?.itemCount ?? 0) })))
        .catch(() => active && setCounts((c) => ({ ...c, [status]: null })))
    })
    return () => {
      active = false
    }
  }, [query.storeId, query.categoryId, query.brandId, query.search])
  const chips = [
    { key: 'all', value: '', label: 'Tất cả', tone: 'neutral', count: counts[''] ?? null },
    { key: 'out', value: 'OUT_OF_STOCK', label: 'Hết hàng', tone: 'danger', count: counts.OUT_OF_STOCK ?? null },
    { key: 'low', value: 'LOW_STOCK', label: 'Sắp hết', tone: 'warn', count: counts.LOW_STOCK ?? null },
    { key: 'ok', value: 'IN_STOCK', label: 'Bình thường', tone: 'calm', count: counts.IN_STOCK ?? null },
  ]

  const applyFilters = () => {
    const next: InventoryQuery = {
      ...query,
      page: 1,
      search: keyword.trim() || undefined,
      storeId,
      categoryId,
      brandId,
    }
    setQuery(next)
    void load(next)
  }

  const clearFilters = () => {
    const next: InventoryQuery = { page: 1, limit: 20, order: 'DESC' }
    setKeyword('')
    setStoreId(undefined)
    setCategoryId(undefined)
    setBrandId(undefined)
    setQuery(next)
    void load(next)
    fromUrl.clear()
  }

  const exportExcel = () => {
    if (!rows.length) return messageApi.warning('Không có dữ liệu để xuất')
    const body = rows.map((item) => `<tr><td>${item.store.name}</td><td>${item.variant.productName}</td><td>${item.variant.optionLabel ?? ''}</td><td>${item.variant.sku}</td><td>${item.variant.barcode ?? ''}</td><td>${item.quantity}</td><td>${item.reservedQuantity}</td><td>${item.availableQuantity}</td><td>${item.minQuantity}</td><td>${item.nearestExpiryDate ?? ''}</td></tr>`).join('')
    const html = `﻿<html><head><meta charset="utf-8"></head><body><table border="1"><tr><th>Cửa hàng</th><th>Sản phẩm</th><th>Biến thể</th><th>SKU</th><th>Barcode</th><th>Tồn thực tế</th><th>Giữ chỗ</th><th>Khả dụng</th><th>Tồn tối thiểu</th><th>Hạn gần nhất</th></tr>${body}</table></body></html>`
    const url = URL.createObjectURL(new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `glowup-inventory-${dayjs().format('YYYYMMDD-HHmm')}.xls`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns: DataColumn<InventoryItem>[] = useMemo(() => [
    { title: 'Cửa hàng', width: 165, render: (_, row) => <Text strong ellipsis={{ tooltip: row.store.code }}>{row.store.name}</Text> },
    { title: 'Sản phẩm', width: 220, render: (_, row) => <div style={{ maxWidth: 260 }}><Text strong ellipsis={{ tooltip: row.variant.productName }} style={{ display: 'block' }}>{row.variant.productName}</Text><span className="glowup-muted">{(row.variant.optionLabel ?? '').replace(/more12m/gi, 'hạn trên 12 tháng') || '—'}</span></div> },
    { title: 'SKU', width: 150, defaultHidden: true, render: (_, row) => <div>{row.variant.sku}<br /><Text type="secondary">{row.variant.barcode ?? 'Không barcode'}</Text></div> },
    { title: 'Thực tế', dataIndex: 'quantity', align: 'right', width: 95, className: 'glowup-money', defaultHidden: true },
    { title: 'Giữ chỗ', dataIndex: 'reservedQuantity', align: 'right', width: 95, defaultHidden: true },
    { title: 'Khả dụng', dataIndex: 'availableQuantity', align: 'right', width: 100, className: 'glowup-money', render: (value: number) => <strong>{value}</strong> },
    { title: 'Tối thiểu', dataIndex: 'minQuantity', align: 'right', width: 95, defaultHidden: true },
    {
      title: 'Cảnh báo', width: 135, render: (_, row) => row.availableQuantity <= 0 ? <Flag tone="danger">Hết hàng</Flag> : row.isLowStock ? <Flag tone="warn"><WarningOutlined /> Tồn thấp</Flag> : <span className="glowup-calm">Bình thường</span>,
    },
    { title: 'Hạn gần nhất', dataIndex: 'nearestExpiryDate', width: 125, render: (value: string | null, row) => value ? (row.hasNearExpiry ? <Flag tone="warn">Cận date {dayjs(value).format('DD/MM/YYYY')}</Flag> : <span className="glowup-calm">{dayjs(value).format('DD/MM/YYYY')}</span>) : '—' },
    { title: 'Cập nhật', dataIndex: 'updatedAt', width: 140, defaultHidden: true, render: (value: string) => dayjs(value).format('DD/MM/YYYY HH:mm') },
  ], [])

  const onTableChange = (pagination: TablePaginationConfig) => setQuery((c) => ({ ...c, page: pagination.current ?? 1, limit: pagination.pageSize ?? 20 }))

  return (
    <TrangKhung
      subTitle="Theo dõi tồn thực tế, hàng giữ chỗ, tồn khả dụng và cảnh báo hạn dùng."
      extra={[
        <Button key="rf" icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>,
        <Button key="xl" icon={<DownloadOutlined />} onClick={exportExcel}>Xuất Excel</Button>,
      ]}
    >
      {contextHolder}
      <DangXem name={fromUrl.name ?? fromUrl.sku} onClose={clearFilters} />
      <ProCard variant="outlined">
        <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: 'minmax(0, 1fr)' }}>
          <Space wrap>
            <Input prefix={<SearchOutlined />} allowClear placeholder="Tên SP, SKU hoặc barcode" value={keyword} onChange={(e) => setKeyword(e.target.value)} onPressEnter={applyFilters} style={{ width: 240 }} />
            <StoreSelect value={storeId} onChange={setStoreId} />
            <Button type="primary" icon={<SearchOutlined />} onClick={applyFilters}>Lọc</Button>
            <Button type="link" onClick={() => setMore((v) => !v)}>{more ? 'Ẩn bớt' : 'Lọc thêm'}</Button>
            <Button onClick={clearFilters}>Xóa lọc</Button>
          </Space>
          {more && <Space wrap><CategorySelect value={categoryId} onChange={setCategoryId} /><BrandSelect value={brandId} onChange={setBrandId} /></Space>}
          <div className="glowup-chips" style={{ margin: 0 }}>
            {chips.map((c) => (
              <button key={c.key} type="button" className={`glowup-chip is-${c.tone}${(query.status ?? '') === c.value ? ' is-active' : ''}`} onClick={() => setQuery((q) => ({ ...q, page: 1, status: (c.value || undefined) as StockStatus | undefined }))}>
                {c.label}
                <b>{c.count === null ? '' : c.count.toLocaleString('vi-VN')}</b>
              </button>
            ))}
          </div>
          {error && <Alert showIcon type="error" title={error} action={<Button size="small" onClick={() => void load()}>Thử lại</Button>} />}
          <Table<InventoryItem>
            rowKey="id"
            loading={loading}
            columns={columns}
            onRow={(row) => openOnRowClick(() => setViewing(row))}
            dataSource={rows}
            scroll={{ x: 860 }}
            locale={{ emptyText: <TrangThaiTrong lyDo={query.search || query.storeId || query.status || query.categoryId || query.brandId ? 'Không có dòng tồn kho nào khớp bộ lọc hiện tại.' : 'Chưa có dữ liệu tồn kho.'} /> }}
            pagination={{ current: query.page, pageSize: query.limit, total, showSizeChanger: true, showTotal: (value) => `${value} dòng tồn kho` }}
            onChange={onTableChange}
          />
        </div>
      </ProCard>
      <RowDetailDrawer title={viewing?.variant.productName ?? ''} open={Boolean(viewing)} onClose={() => setViewing(null)} items={viewing ? [
        ['Cửa hàng', `${viewing.store.name} (${viewing.store.code})`],
        ['Biến thể', viewing.variant.optionLabel || '—'],
        ['SKU', viewing.variant.sku],
        ['Mã vạch', viewing.variant.barcode ?? '—'],
        ['Thực tế', viewing.quantity],
        ['Giữ chỗ', viewing.reservedQuantity],
        ['Khả dụng', viewing.availableQuantity],
        ['Tối thiểu', viewing.minQuantity],
        ['Cảnh báo', viewing.availableQuantity <= 0 ? 'Hết hàng' : viewing.isLowStock ? 'Tồn thấp' : 'Bình thường'],
        ['Hạn gần nhất', viewing.nearestExpiryDate ? dayjs(viewing.nearestExpiryDate).format('DD/MM/YYYY') : '—'],
        ['Cập nhật', dayjs(viewing.updatedAt).format('DD/MM/YYYY HH:mm')],
      ] : []} />
    </TrangKhung>
  )
}
