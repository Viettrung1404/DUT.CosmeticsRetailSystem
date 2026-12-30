import {
  DownloadOutlined,
  EyeOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { ProCard } from '@ant-design/pro-components'
import {
  Alert,
  Button,
  DatePicker,
  Input,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  message,
  theme,
} from 'antd'
import Table from '../../components/common/DataTable'
import type { TablePaginationConfig } from 'antd/es/table'
import type { DataColumn } from '../../components/common/DataTable'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { urlParam } from '../../lib/urlParams'
import { useNavigate } from 'react-router-dom'
import { getAdminOrders } from '../../api/ordersApi'
import type { AdminOrderListItem, AdminOrderQuery, OrderStoreSummary } from '../../types/orders'
import { Flag } from '../../components/common/StatusTag'
import StatusTag from '../../components/common/StatusTag'
import { StoreSelect } from '../../components/analytics/StatBlocks'
import { DaiSoLieu, TrangKhung, TrangThaiTrong } from '../../components/khung'

const { RangePicker } = DatePicker
const { Text } = Typography

const statusLabels: Record<string, string> = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang xử lý',
  SHIPPING: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
}

const statusColors: Record<string, string> = {
  PENDING: 'gold',
  CONFIRMED: 'blue',
  PROCESSING: 'purple',
  SHIPPING: 'cyan',
  DELIVERED: 'geekblue',
  COMPLETED: 'green',
  CANCELLED: 'red',
}

const methodLabels: Record<string, string> = {
  COD: 'Thu hộ khi giao (COD)',
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  VNPAY: 'VNPay',
  MOMO: 'MoMo',
  ZALOPAY: 'ZaloPay',
}

const money = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
})

function mergeStores(current: OrderStoreSummary[], items: AdminOrderListItem[]) {
  const storeMap = new Map(current.map((store) => [store.id, store]))
  items.forEach((item) => {
    if (item.store?.id) storeMap.set(item.store.id, item.store)
  })
  return Array.from(storeMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
}

export default function OrdersPage() {
  const navigate = useNavigate()
  const { token } = theme.useToken()
  const [messageApi, contextHolder] = message.useMessage()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [orders, setOrders] = useState<AdminOrderListItem[]>([])
  const [knownStores, setKnownStores] = useState<OrderStoreSummary[]>([])
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState<AdminOrderQuery>({ page: 1, limit: 20, order: 'DESC', status: urlParam('status') as AdminOrderQuery['status'], storeId: urlParam('storeId') })
  const [keyword, setKeyword] = useState('')
  const [moreFilters, setMoreFilters] = useState(false)
  const [dates, setDates] = useState<[Dayjs | null, Dayjs | null] | null>(null)

  const loadOrders = async (next: AdminOrderQuery = query) => {
    setLoading(true)
    setError('')
    try {
      const result = await getAdminOrders(next)
      const items = result.data ?? []
      setOrders(items)
      setKnownStores((current) => mergeStores(current, items))
      setTotal(Number(result.meta?.itemCount ?? 0))
    } catch {
      setError('Không thể tải danh sách đơn hàng. Kiểm tra kết nối rồi thử lại.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadOrders(query)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, query.limit, query.status, query.orderType, query.storeId, query.fromDate, query.toDate, query.sortBy, query.order])

  const applySearch = () => {
    const next = { ...query, page: 1, search: keyword.trim() || undefined }
    setQuery(next)
    void loadOrders(next)
  }

  const [flow, setFlow] = useState<{ pending: number | null; shipping: number | null }>({ pending: null, shipping: null })
  useEffect(() => {
    let alive = true
    const base = { ...query, page: 1, limit: 1 }
    getAdminOrders({ ...base, status: 'PENDING' }).then((r) => alive && setFlow((f) => ({ ...f, pending: Number(r.meta?.itemCount ?? 0) }))).catch(() => alive && setFlow((f) => ({ ...f, pending: null })))
    getAdminOrders({ ...base, status: 'SHIPPING' }).then((r) => alive && setFlow((f) => ({ ...f, shipping: Number(r.meta?.itemCount ?? 0) }))).catch(() => alive && setFlow((f) => ({ ...f, shipping: null })))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.storeId, query.orderType, query.fromDate, query.toDate, query.search])

  const resetFilters = () => {
    setKeyword('')
    setDates(null)
    setQuery({ page: 1, limit: 20, order: 'DESC' })
  }

  const exportExcel = () => {
    if (!orders.length) {
      messageApi.warning('Không có dữ liệu để xuất')
      return
    }
    const rows = orders.map((item) => `
      <tr>
        <td>${item.orderNumber}</td>
        <td>${item.customer?.fullName ?? 'Khách lẻ'}</td>
        <td>${item.customer?.phone ?? ''}</td>
        <td>${statusLabels[item.status] ?? item.status}</td>
        <td>${item.orderType}</td>
        <td>${item.store?.name ?? ''}</td>
        <td>${item.totalAmount}</td>
        <td>${dayjs(item.createdAt).format('DD/MM/YYYY HH:mm')}</td>
      </tr>`).join('')
    const html = `﻿<html><head><meta charset="utf-8"></head><body><table border="1"><tr><th>Mã đơn</th><th>Khách hàng</th><th>SĐT</th><th>Trạng thái</th><th>Loại</th><th>Cửa hàng</th><th>Tổng tiền</th><th>Ngày tạo</th></tr>${rows}</table></body></html>`
    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `glowup-orders-${dayjs().format('YYYYMMDD-HHmm')}.xls`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns: DataColumn<AdminOrderListItem>[] = useMemo(() => [
    {
      title: 'Mã đơn',
      dataIndex: 'orderNumber',
      width: 190,
      render: (value: string, record) => (
        <Tooltip title={value}>
          <Button type="link" className="glowup-code" style={{ padding: 0, maxWidth: 170, fontWeight: 700 }} onClick={() => navigate(`/admin/orders/${record.id}`)}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
          </Button>
        </Tooltip>
      ),
    },
    {
      title: 'Khách hàng',
      render: (_, record) => (
        <div>
          <Text strong ellipsis={{ tooltip: record.customer?.fullName ?? 'Khách lẻ' }} style={{ display: 'block', maxWidth: 200 }}>{record.customer?.fullName ?? 'Khách lẻ'}</Text>
          <span className="glowup-muted">{record.customer?.phone ?? record.customer?.email ?? '—'}</span>
        </div>
      ),
    },
    { title: 'Cửa hàng', dataIndex: ['store', 'name'], width: 170, defaultHidden: true },
    {
      title: 'Loại',
      defaultHidden: true,
      dataIndex: 'orderType',
      width: 95,
      render: (value: string) => <Tag>{value === 'POS' ? 'Tại quầy' : value === 'ONLINE' ? 'Online' : value}</Tag>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 130,
      render: (value: string, record) => {
        const hours = (Date.now() - new Date(record.createdAt).getTime()) / 3600000
        return (
          <Space size={4} wrap>
            <StatusTag code={value} />
            {value === 'PENDING' && hours >= 24 && <Flag tone="danger">Chờ {Math.floor(hours)} giờ</Flag>}
          </Space>
        )
      },
    },
    {
      title: 'Thanh toán',
      defaultHidden: true,
      width: 175,
      render: (_, record) => (
        <div>
          <div>{methodLabels[record.paymentMethod ?? ''] ?? record.paymentMethod ?? '—'}</div>
          <StatusTag code={record.paymentStatus} />
        </div>
      ),
    },
    {
      title: 'Tổng tiền',
      dataIndex: 'totalAmount',
      width: 145,
      align: 'right',
      sorter: true,
      className: 'glowup-money',
      render: (value: number) => <strong>{money.format(value)}</strong>,
    },
    {
      title: 'Ngày tạo',
      dataIndex: 'createdAt',
      width: 145,
      render: (value: string) => dayjs(value).format('DD/MM/YYYY HH:mm'),
    },
    {
      title: '',
      width: 56,
      fixed: 'right',
      render: (_, record) => <Button type="text" icon={<EyeOutlined />} onClick={() => navigate(`/admin/orders/${record.id}`)} />,
    },
  ], [navigate])

  const onTableChange = (pagination: TablePaginationConfig, _: unknown, sorter: any) => {
    setQuery((current) => ({
      ...current,
      page: pagination.current ?? 1,
      limit: pagination.pageSize ?? 20,
      sortBy: sorter?.field === 'totalAmount' ? 'totalAmount' : current.sortBy,
      order: sorter?.order === 'ascend' ? 'ASC' : sorter?.order === 'descend' ? 'DESC' : current.order,
    }))
  }

  return (
    <TrangKhung
      subTitle="Theo dõi, lọc và xử lý toàn bộ đơn hàng trong hệ thống GlowUp."
      extra={[
        <Button key="rf" icon={<ReloadOutlined />} onClick={() => void loadOrders()}>Làm mới</Button>,
        <Button key="xl" icon={<DownloadOutlined />} onClick={exportExcel}>Xuất Excel</Button>,
      ]}
    >
      {contextHolder}
      <div style={{ display: 'grid', gap: token.marginLG, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <DaiSoLieu
          items={[
            { title: 'Đơn đang hiển thị', value: total.toLocaleString('vi-VN'), note: 'Theo bộ lọc hiện tại' },
            { title: 'Chờ xác nhận', value: flow.pending === null ? '—' : flow.pending.toLocaleString('vi-VN'), note: 'Theo bộ lọc, cần xử lý sớm' },
            { title: 'Đang giao', value: flow.shipping === null ? '—' : flow.shipping.toLocaleString('vi-VN'), note: 'Theo bộ lọc' },
          ]}
        />
        <ProCard variant="outlined">
          <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: 'minmax(0, 1fr)' }}>
            <Space wrap>
              <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm theo mã đơn..." value={keyword} onChange={(event) => setKeyword(event.target.value)} onPressEnter={applySearch} style={{ width: 220 }} />
              <Select allowClear placeholder="Trạng thái" style={{ width: 165 }} value={query.status} onChange={(status) => setQuery((current) => ({ ...current, page: 1, status }))} options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))} />
              <StoreSelect value={query.storeId} onChange={(storeId) => setQuery((current) => ({ ...current, page: 1, storeId }))} width={210} />
              <Button type="primary" icon={<SearchOutlined />} onClick={applySearch}>Tìm kiếm</Button>
              <Button type="link" onClick={() => setMoreFilters((v) => !v)}>{moreFilters ? 'Ẩn bớt' : 'Lọc thêm'}</Button>
            </Space>
            {moreFilters && (
              <Space wrap>
                <Select allowClear placeholder="Loại đơn" style={{ width: 140 }} value={query.orderType} onChange={(orderType) => setQuery((current) => ({ ...current, page: 1, orderType }))} options={[{ value: 'ONLINE', label: 'Online' }, { value: 'POS', label: 'Tại quầy' }]} />
                <RangePicker
                  value={dates}
                  format="DD/MM/YYYY"
                  onChange={(range) => {
                    const value = range as [Dayjs | null, Dayjs | null] | null
                    setDates(value)
                    setQuery((current) => ({ ...current, page: 1, fromDate: value?.[0]?.format('YYYY-MM-DD'), toDate: value?.[1]?.format('YYYY-MM-DD') }))
                  }}
                />
                <Button onClick={resetFilters}>Xóa lọc</Button>
              </Space>
            )}
            {error && <Alert showIcon type="error" title={error} action={<Button size="small" onClick={() => void loadOrders()}>Thử lại</Button>} />}
            <Table<AdminOrderListItem>
              rowKey="id"
              loading={loading}
              columns={columns}
              dataSource={orders}
              scroll={{ x: 980 }}
              locale={{ emptyText: <TrangThaiTrong lyDo={query.status || query.search || query.storeId || query.orderType || query.fromDate ? 'Không có đơn nào khớp bộ lọc hiện tại.' : 'Chưa có đơn hàng nào.'} /> }}
              pagination={{ current: query.page ?? 1, pageSize: query.limit ?? 20, total, showSizeChanger: true, showTotal: (value) => `${value} đơn hàng` }}
              onChange={onTableChange}
            />
          </div>
        </ProCard>
      </div>
    </TrangKhung>
  )
}
