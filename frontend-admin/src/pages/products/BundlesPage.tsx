import { DeleteOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Col, DatePicker, Form, Input, InputNumber, Popconfirm, Row, Select, Space, Switch, Typography, message } from 'antd'
import type { TablePaginationConfig } from 'antd/es/table'
import dayjs from 'dayjs'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createBundle,
  listBundles,
  removeBundleItem,
  updateBundle,
  upsertBundleItem,
  type Bundle,
} from '../../api/bundlesApi'
import { getProducts } from '../../api/productsApi'
import { errorText, money } from '../../api/sprint4Api'
import { KpiCard, StoreSelect } from '../../components/analytics/StatBlocks'
import FormDrawer from '../../components/common/FormDrawer'
import PageTitle from '../../components/common/PageTitle'
import StatusTag, { Flag } from '../../components/common/StatusTag'
import Table from '../../components/common/DataTable'
import { fmtDate } from '../../lib/format'

const { Text } = Typography

interface FormValues {
  code: string
  name: string
  price: number
  isActive: boolean
  dates?: [dayjs.Dayjs | null, dayjs.Dayjs | null]
  items: { variantId?: string; quantity?: number }[]
}

interface VariantOption {
  value: string
  label: string
  price: number
}

const variantLabel = (name: string, options: Array<string | null | undefined>, sku: string) => {
  const extra = options.filter(Boolean).join(' / ')
  return `${name}${extra ? ` — ${extra}` : ''} (${sku})`
}

const itemSummary = (bundle: Bundle) =>
  bundle.items.map((i) => `${i.productName}${i.variantName ? ` (${i.variantName})` : ''} ×${i.quantity}`).join(' · ')

function bundleState(bundle: Bundle) {
  if (!bundle.isActive) return <StatusTag code="INACTIVE" label="Đã tắt" />
  if (bundle.hasDiscontinuedItem) return <Flag tone="warn">Món ngừng kinh doanh</Flag>
  if (bundle.endDate && dayjs(bundle.endDate).isBefore(dayjs())) return <StatusTag code="INACTIVE" label="Hết thời gian bán" />
  if (bundle.startDate && dayjs(bundle.startDate).isAfter(dayjs())) return <StatusTag code="PENDING" label="Chưa tới ngày bán" />
  return <StatusTag code="ACTIVE" label="Đang bán" />
}

export default function BundlesPage() {
  const [msg, holder] = message.useMessage()
  const [form] = Form.useForm<FormValues>()
  const [storeId, setStoreId] = useState<string>()
  const [query, setQuery] = useState({ page: 1, limit: 20, search: undefined as string | undefined, isActive: undefined as boolean | undefined })
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Bundle[]>([])
  const [total, setTotal] = useState(0)
  const [all, setAll] = useState<Bundle[]>([])
  const [loading, setLoading] = useState(false)
  const [editor, setEditor] = useState<Bundle | 'new' | null>(null)
  const [busy, setBusy] = useState(false)
  const [options, setOptions] = useState<Record<string, VariantOption>>({})
  const [searching, setSearching] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [page, summary] = await Promise.all([
        listBundles({ ...query, storeId }),
        listBundles({ page: 1, limit: 100, storeId }),
      ])
      setRows(page.data ?? [])
      setTotal(page.meta?.itemCount ?? 0)
      setAll(summary.data ?? [])
    } catch (error) {
      msg.error(errorText(error))
    } finally {
      setLoading(false)
    }
  }, [query, storeId, msg])
  useEffect(() => {
    void load()
  }, [load])

  const summary = useMemo(() => {
    const selling = all.filter((b) => b.isActive && !b.hasDiscontinuedItem)
    return {
      total: all.length,
      selling: selling.length,
      blocked: all.filter((b) => b.isActive && b.hasDiscontinuedItem).length,
      soldOut: storeId ? selling.filter((b) => b.availableBundles === 0).length : null,
    }
  }, [all, storeId])

  const searchVariants = (keyword: string) => {
    window.clearTimeout(timer.current)
    if (!keyword.trim()) return
    timer.current = window.setTimeout(async () => {
      setSearching(true)
      try {
        const result = await getProducts({ search: keyword.trim(), limit: 20, isActive: true })
        const found: Record<string, VariantOption> = {}
        for (const product of result.data ?? []) {
          for (const variant of product.variants ?? []) {
            if (!variant.id || variant.isActive === false) continue
            found[variant.id] = {
              value: variant.id,
              label: variantLabel(product.name, [variant.option1Value, variant.option2Value, variant.option3Value], variant.sku),
              price: Number(variant.price),
            }
          }
        }
        setOptions((old) => ({ ...old, ...found }))
      } catch (error) {
        msg.error(errorText(error))
      } finally {
        setSearching(false)
      }
    }, 300)
  }

  const openEditor = (row: Bundle | 'new') => {
    form.resetFields()
    if (row === 'new') {
      form.setFieldsValue({ isActive: true, items: [{ quantity: 1 }] })
    } else {
      const known: Record<string, VariantOption> = {}
      for (const item of row.items) {
        known[item.variantId] = {
          value: item.variantId,
          label: variantLabel(item.productName, [item.variantName], item.sku),
          price: item.listPrice,
        }
      }
      setOptions((old) => ({ ...old, ...known }))
      form.setFieldsValue({
        code: row.code,
        name: row.name,
        price: row.price,
        isActive: row.isActive,
        dates: [row.startDate ? dayjs(row.startDate) : null, row.endDate ? dayjs(row.endDate) : null],
        items: row.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      })
    }
    setEditor(row)
  }

  const watchedItems = Form.useWatch('items', form)
  const watchedPrice = Form.useWatch('price', form)
  const listTotal = (watchedItems ?? []).reduce(
    (sum, item) => sum + (item?.variantId ? (options[item.variantId]?.price ?? 0) * (item.quantity ?? 0) : 0),
    0,
  )

  const save = async () => {
    try {
      const values = await form.validateFields()
      const items = (values.items ?? []).filter((i) => i.variantId).map((i) => ({ variantId: i.variantId as string, quantity: i.quantity ?? 1 }))
      if (items.length === 0) {
        msg.error('Combo cần ít nhất một sản phẩm')
        return
      }
      if (new Set(items.map((i) => i.variantId)).size !== items.length) {
        msg.error('Một sản phẩm chỉ xuất hiện một lần, hãy tăng số lượng thay vì thêm dòng')
        return
      }
      setBusy(true)
      const [start, end] = values.dates ?? [null, null]
      const info = {
        code: values.code.trim(),
        name: values.name.trim(),
        price: values.price,
        isActive: values.isActive,
        startDate: start ? start.startOf('day').toISOString() : null,
        endDate: end ? end.endOf('day').toISOString() : null,
      }
      if (editor === 'new') {
        await createBundle({ ...info, items })
        msg.success('Đã tạo combo')
      } else if (editor) {
        const current = editor
        const keep = new Set(items.map((i) => i.variantId))
        const priceDown = values.price <= current.price
        if (priceDown) await updateBundle(current.id, info)
        for (const item of items) {
          const old = current.items.find((i) => i.variantId === item.variantId)
          if (!old || old.quantity !== item.quantity) await upsertBundleItem(current.id, item.variantId, item.quantity)
        }
        for (const old of current.items) {
          if (!keep.has(old.variantId)) await removeBundleItem(current.id, old.variantId)
        }
        if (!priceDown) await updateBundle(current.id, info)
        msg.success('Đã lưu combo')
      }
      setEditor(null)
      await load()
    } catch (error) {
      if (!(error as { errorFields?: unknown }).errorFields) msg.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (row: Bundle) => {
    try {
      await updateBundle(row.id, { isActive: !row.isActive })
      msg.success(row.isActive ? 'Đã tắt combo' : 'Đã bật combo')
      await load()
    } catch (error) {
      msg.error(errorText(error))
    }
  }

  return (
    <div>
      {holder}
      <div className="glowup-page-header">
        <div>
          <PageTitle />
          <Text className="glowup-page-subtitle">Gói nhiều sản phẩm với giá ưu đãi; bán tại quầy thì trừ tồn từng món.</Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>
            Làm mới
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openEditor('new')}>
            Tạo combo
          </Button>
        </Space>
      </div>

      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} xl={6}>
          <KpiCard label="Tổng số combo" value={summary.total} />
        </Col>
        <Col xs={12} xl={6}>
          <KpiCard label="Đang bán được" value={summary.selling} note="Đang bật và đủ món kinh doanh" />
        </Col>
        <Col xs={12} xl={6}>
          <KpiCard label="Bị chặn vì món ngừng kinh doanh" value={summary.blocked} />
        </Col>
        <Col xs={12} xl={6}>
          <KpiCard label="Hết hàng tại cửa hàng đang chọn" value={summary.soldOut ?? '—'} note={storeId ? undefined : 'Chọn cửa hàng để xem'} />
        </Col>
      </Row>

      <Card className="glowup-toolbar-card" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Input.Search
            style={{ width: 260 }}
            placeholder="Tìm theo mã hoặc tên combo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onSearch={() => setQuery((q) => ({ ...q, page: 1, search: search.trim() || undefined }))}
            allowClear
          />
          <Select
            allowClear
            placeholder="Mọi trạng thái"
            style={{ width: 160 }}
            value={query.isActive}
            onChange={(v) => setQuery((q) => ({ ...q, page: 1, isActive: v }))}
            options={[
              { value: true, label: 'Đang bật' },
              { value: false, label: 'Đã tắt' },
            ]}
          />
          <StoreSelect kind="retail" value={storeId} onChange={setStoreId} placeholder="Xem số combo bán được tại…" />
        </Space>
      </Card>

      <Card className="glowup-table-card">
        <Table<Bundle>
          rowKey="id"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 1000 }}
          pagination={{ current: query.page, pageSize: query.limit, total, showSizeChanger: true }}
          onChange={(p: TablePaginationConfig) => setQuery((q) => ({ ...q, page: p.current ?? 1, limit: p.pageSize ?? 20 }))}
          columns={[
            { title: 'Mã', dataIndex: 'code', width: 150 },
            {
              title: 'Combo và các món',
              key: 'name',
              render: (_: unknown, r: Bundle) => (
                <div style={{ maxWidth: 380 }}>
                  <Text strong>{r.name}</Text>
                  <Text type="secondary" ellipsis={{ tooltip: itemSummary(r) }} style={{ display: 'block' }}>
                    {itemSummary(r)}
                  </Text>
                </div>
              ),
            },
            {
              title: 'Giá combo',
              key: 'price',
              align: 'right',
              className: 'glowup-money',
              render: (_: unknown, r: Bundle) => (
                <div>
                  {money(r.price)}
                  <span className="glowup-muted" style={{ display: 'block' }}>
                    Giá lẻ {money(r.listTotal)}
                    {r.listTotal > 0 ? ` · rẻ hơn ${Math.round((1 - r.price / r.listTotal) * 100)}%` : ''}
                  </span>
                </div>
              ),
            },
            {
              title: 'Có thể bán',
              dataIndex: 'availableBundles',
              align: 'right',
              render: (v: number | null) => (v === null ? <span className="glowup-muted">—</span> : v === 0 ? <Flag tone="danger">Hết</Flag> : `${v} combo`),
            },
            {
              title: 'Thời gian bán',
              key: 'dates',
              render: (_: unknown, r: Bundle) => (r.startDate || r.endDate ? `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}` : 'Không giới hạn'),
            },
            { title: 'Trạng thái', key: 'state', render: (_: unknown, r: Bundle) => bundleState(r) },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 150,
              render: (_: unknown, r: Bundle) => (
                <Space>
                  <Button size="small" onClick={() => openEditor(r)}>
                    Sửa
                  </Button>
                  <Popconfirm title={r.isActive ? 'Tắt combo này?' : 'Bật lại combo này?'} onConfirm={() => void toggle(r)}>
                    <Button size="small">{r.isActive ? 'Tắt' : 'Bật'}</Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
          locale={{ emptyText: 'Chưa có combo nào' }}
        />
      </Card>

      <FormDrawer
        open={editor !== null}
        title={editor === 'new' ? 'Tạo combo' : 'Sửa combo'}
        onCancel={() => setEditor(null)}
        onOk={() => void save()}
        okText="Lưu"
        confirmLoading={busy}
        width={640}
      >
        <Form form={form} layout="vertical">
          {editor && editor !== 'new' && editor.hasDiscontinuedItem && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message="Có món đã ngừng kinh doanh nên combo đang không bán được. Hãy thay món khác."
            />
          )}
          <Row gutter={12}>
            <Col span={10}>
              <Form.Item name="code" label="Mã combo" rules={[{ required: true, message: 'Nhập mã combo' }]}>
                <Input maxLength={50} placeholder="COMBO-DUONG-DA" />
              </Form.Item>
            </Col>
            <Col span={14}>
              <Form.Item name="name" label="Tên combo" rules={[{ required: true, message: 'Nhập tên combo' }]}>
                <Input maxLength={255} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="Các sản phẩm trong combo" required>
            <Form.List name="items">
              {(fields, { add, remove }) => (
                <Space direction="vertical" style={{ width: '100%' }}>
                  {fields.map(({ key, name }) => (
                    <Space key={key} align="start" style={{ display: 'flex' }}>
                      <Form.Item name={[name, 'variantId']} noStyle rules={[{ required: true, message: 'Chọn sản phẩm' }]}>
                        <Select
                          showSearch
                          filterOption={false}
                          loading={searching}
                          style={{ width: 400 }}
                          placeholder="Gõ tên hoặc SKU để tìm sản phẩm"
                          onSearch={searchVariants}
                          options={Object.values(options).map((o) => ({ value: o.value, label: o.label }))}
                          notFoundContent="Gõ tên sản phẩm để tìm"
                        />
                      </Form.Item>
                      <Form.Item name={[name, 'quantity']} noStyle rules={[{ required: true, message: 'Nhập số lượng' }]}>
                        <InputNumber min={1} max={99} precision={0} placeholder="SL" style={{ width: 80 }} />
                      </Form.Item>
                      <Button type="text" danger icon={<DeleteOutlined />} disabled={fields.length === 1} onClick={() => remove(name)} aria-label="Bỏ dòng" />
                    </Space>
                  ))}
                  <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ quantity: 1 })}>
                    Thêm sản phẩm
                  </Button>
                </Space>
              )}
            </Form.List>
          </Form.Item>
          <Form.Item
            name="price"
            label="Giá bán cả combo (đồng)"
            extra={
              listTotal > 0
                ? `Tổng giá lẻ các món: ${money(listTotal)}${watchedPrice && watchedPrice <= listTotal ? ` · rẻ hơn ${Math.round((1 - watchedPrice / listTotal) * 100)}%` : ''}. Giá combo không được cao hơn giá lẻ.`
                : 'Giá combo không được cao hơn tổng giá lẻ các món.'
            }
            rules={[{ required: true, message: 'Nhập giá combo' }]}
          >
            <InputNumber min={0} max={1_000_000_000} precision={0} style={{ width: 220 }} />
          </Form.Item>
          <Form.Item name="dates" label="Thời gian bán (bỏ trống là không giới hạn)">
            <DatePicker.RangePicker allowEmpty={[true, true]} format="DD/MM/YYYY" />
          </Form.Item>
          <Form.Item name="isActive" label="Đang bán" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Alert type="info" showIcon message="Combo chỉ bán tại quầy. Giá combo đã là giá ưu đãi nên không cộng thêm khuyến mãi theo món." />
        </Form>
      </FormDrawer>
    </div>
  )
}
