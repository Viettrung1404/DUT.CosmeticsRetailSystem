import { Descriptions, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Tag, Typography, message } from 'antd'
import Table from '../../components/common/DataTable'
import type { TablePaginationConfig } from 'antd/es/table'
import dayjs from 'dayjs'
import { useCallback, useEffect, useState } from 'react'
import { apiGet, apiPost, apiPut, errorText, money, type Page, uuidRule } from '../../api/sprint4Api'
import { StoreSelect } from '../../components/analytics/StatBlocks'
import { Flag } from '../../components/common/StatusTag'
import StatusTag from '../../components/common/StatusTag'
import PageTitle from '../../components/common/PageTitle'
import RecordSelect from '../../components/common/RecordSelect'
import DangXem from '../../components/overview/DangXem'
import { useTargetParams } from '../../lib/urlParams'
interface PoLine { id: string; sku: string; productName: string; quantityOrdered: number; quantityReceived: number; unitCost: number; totalCost: number }
interface Receipt { id: string; receiptCode: string; totalCost: number; receivedDate: string }
interface PO { id: string; poNumber: string; supplierName: string; storeName: string; supplierId: string; storeId: string; status: string; totalAmount: number; expectedDate: string | null; createdAt: string; items: PoLine[]; receipts: Receipt[] }
interface CreateForm { supplierId: string; storeId: string; note?: string; expectedDate?: string; items: { productVariantId: string; quantity: number; unitCost: number }[] }
const { Title, Text } = Typography
export default function PurchaseOrdersPage() {
  const [msg, holder] = message.useMessage()
  const fromUrl = useTargetParams()
  const [query, setQuery] = useState({ page: 1, limit: 20, search: fromUrl.search, status: fromUrl.status })
  const [search, setSearch] = useState(fromUrl.search ?? '')
  const [rows, setRows] = useState<PO[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(fromUrl.create)
  const [detail, setDetail] = useState<PO | null>(null)
  const [busy, setBusy] = useState(false)
  const [form] = Form.useForm<CreateForm>()
  const load = useCallback(async () => {
    setLoading(true)
    try { const p = await apiGet<Page<PO>>('/admin/purchase-orders', query); setRows(p.data ?? []); setTotal(p.meta?.itemCount ?? 0) }
    catch (error) { msg.error(errorText(error)) } finally { setLoading(false) }
  }, [msg, query])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!fromUrl.create) return
    form.setFieldsValue({ supplierId: fromUrl.supplierId, storeId: fromUrl.storeId, items: [{ productVariantId: fromUrl.variantId }] } as Partial<CreateForm>)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const open = async (id: string) => {
    try { setDetail(await apiGet<PO>(`/admin/purchase-orders/${id}`)) }
    catch (error) { msg.error(errorText(error)) }
  }
  const create = async () => {
    try {
      const values = await form.validateFields()
      setBusy(true)
      await apiPost('/admin/purchase-orders', values)
      msg.success('Đã tạo PO nháp'); setCreating(false); form.resetFields(); fromUrl.clear(); await load()
    } catch (error) { if (!(error as { errorFields?: unknown }).errorFields) msg.error(errorText(error)) }
    finally { setBusy(false) }
  }
  const action = async (path: string) => {
    if (!detail) return
    setBusy(true)
    try {
      await apiPut(`/admin/purchase-orders/${detail.id}/${path}`)
      msg.success('Đã cập nhật trạng thái PO'); await load(); await open(detail.id)
    } catch (error) { msg.error(errorText(error)) } finally { setBusy(false) }
  }
  return <div>{holder}
    <div className="glowup-page-header"><div><PageTitle />
      <Text className="glowup-page-subtitle">Tạo PO, duyệt gửi, ghi nhận xác nhận từ nhà cung cấp và theo dõi nhận hàng.</Text></div>
      <Space><Button onClick={() => void load()}>Làm mới</Button><Button type="primary" onClick={() => { fromUrl.clear(); form.resetFields(); setCreating(true) }}>Tạo PO</Button></Space></div>
    <Card className="glowup-toolbar-card" style={{ marginBottom: 16 }}><Space wrap>
      <Input.Search value={search} onChange={(e) => setSearch(e.target.value)} onSearch={() => setQuery((q) => ({ ...q, page: 1, search: search.trim() || undefined }))}
        placeholder="Số PO hoặc tên NCC" style={{ width: 270 }} />
      <Select allowClear placeholder="Trạng thái" value={query.status} style={{ width: 185 }}
        options={['DRAFT','SENT','CONFIRMED','PARTIALLY_RECEIVED','RECEIVED','CANCELLED'].map((s) => ({ value: s, label: s }))}
        onChange={(status) => setQuery((q) => ({ ...q, page: 1, status }))} />
    </Space></Card>
    <Card className="glowup-table-card"><Table<PO> rowKey="id" loading={loading} dataSource={rows} scroll={{ x: 900 }}
      pagination={{ current: query.page, pageSize: query.limit, total, showSizeChanger: true }}
      onChange={(p: TablePaginationConfig) => setQuery((q) => ({ ...q, page: p.current ?? 1, limit: p.pageSize ?? 20 }))}
      columns={[{title:'Số PO',dataIndex:'poNumber',render:(v:string,r)=><Button type="link" onClick={()=>void open(r.id)}>{v}</Button>},
        {title:'Nhà cung cấp',dataIndex:'supplierName'},{title:'Kho nhận',dataIndex:'storeName',defaultHidden:true},
        {title:'Tổng tiền',dataIndex:'totalAmount',render:(v:number)=>money(v)},
        {title:'Trạng thái',dataIndex:'status',render:(v:string,row:PO)=>{const late=row.expectedDate&&!['RECEIVED','CANCELLED'].includes(v)?Math.floor((Date.now()-new Date(row.expectedDate).getTime())/86400000):0;return <Space size={4} wrap><StatusTag code={v}/>{late>0&&<Flag tone="danger">Trễ hạn {late} ngày</Flag>}</Space>}},
        {title:'Ngày tạo',dataIndex:'createdAt',render:(v:string)=>dayjs(v).format('DD/MM/YYYY')}]} /></Card>
    <Modal title="Tạo đơn đặt hàng nhà cung cấp" open={creating} onCancel={() => setCreating(false)}
      onOk={() => void create()} confirmLoading={busy} okText="Lưu PO nháp" width={770}>
      <DangXem name={fromUrl.name ?? fromUrl.sku} />
      <Form form={form} layout="vertical">
        <Form.Item label="Nhà cung cấp" name="supplierId" rules={[{ required: true, message: 'Chọn nhà cung cấp' }]}><RecordSelect kind="supplier" placeholder="Tìm nhà cung cấp" /></Form.Item>
        <Form.Item label="Kho tổng nhận hàng" name="storeId" rules={[{ required: true, message: 'Chọn kho nhận' }]}><StoreSelect kind="warehouse" width={420} placeholder="Chọn kho tổng" onChange={(v) => form.setFieldValue('storeId', v)} /></Form.Item>
        <Form.Item label="Ngày dự kiến" name="expectedDate" getValueProps={(v:string|undefined) => ({ value: v ? dayjs(v) : undefined })} normalize={(v:dayjs.Dayjs|null) => (v ? v.format('YYYY-MM-DD') : undefined)}><DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" /></Form.Item>
        <Form.Item label="Ghi chú" name="note"><Input.TextArea maxLength={500} /></Form.Item>
        <Form.List name="items" initialValue={[{}]}>{(fields,{add,remove})=><Space direction="vertical" style={{ width:'100%' }}>
          {fields.map(({key,name})=><Space key={key} align="start" wrap>
            <Form.Item name={[name,'productVariantId']} rules={[{required:true,message:'Chọn mặt hàng'}]}>
              <RecordSelect kind="variant" placeholder="Tìm tên hoặc mã hàng" width={320} knownLabel={fromUrl.name ?? fromUrl.sku}/></Form.Item>
            <Form.Item name={[name,'quantity']} rules={[{required:true,message:'Nhập số lượng'}]}>
              <InputNumber placeholder="Số lượng" precision={0} min={1}/></Form.Item>
            <Form.Item name={[name,'unitCost']} rules={[{required:true,message:'Nhập giá nhập'}]}>
              <InputNumber placeholder="Giá nhập" min={0} precision={2}/></Form.Item>
            <Button disabled={fields.length===1} onClick={()=>remove(name)}>Xóa</Button>
          </Space>)}
          <Button onClick={()=>add({})}>+ Thêm dòng sản phẩm</Button>
        </Space>}</Form.List>
      </Form>
    </Modal>
    <Modal title={detail ? `PO ${detail.poNumber}` : 'Chi tiết'} open={Boolean(detail)} onCancel={() => setDetail(null)} footer={null} width={850}>
      {detail && <Space direction="vertical" style={{ width:'100%' }} size={12}>
        <Text><strong>{detail.supplierName}</strong> → {detail.storeName} · <StatusTag code={detail.status} /></Text>
        <Descriptions size="small" column={1}>
          <Descriptions.Item label="Kho nhận">{detail.storeName}</Descriptions.Item>
          <Descriptions.Item label="Tổng tiền">{money(detail.totalAmount)}</Descriptions.Item>
          <Descriptions.Item label="Ngày tạo">{dayjs(detail.createdAt).format('DD/MM/YYYY')}</Descriptions.Item>
          <Descriptions.Item label="Ngày dự kiến">{detail.expectedDate ? dayjs(detail.expectedDate).format('DD/MM/YYYY') : '—'}</Descriptions.Item>
        </Descriptions>
        <Table<PoLine> rowKey="id" size="small" pagination={false} dataSource={detail.items}
          columns={[{title:'SKU',dataIndex:'sku'},{title:'Sản phẩm',dataIndex:'productName'},
            {title:'Đặt',dataIndex:'quantityOrdered'},{title:'Đã nhận',dataIndex:'quantityReceived'},
            {title:'Đơn giá',dataIndex:'unitCost',render:(v:number)=>money(v)}]} />
        <Text strong>Phiếu nhập liên quan</Text>
        <Table<Receipt> rowKey="id" size="small" pagination={false} dataSource={detail.receipts ?? []}
          columns={[{title:'Mã nhập',dataIndex:'receiptCode'},{title:'Giá trị',dataIndex:'totalCost',render:(v:number)=>money(v)},
            {title:'Ngày nhận',dataIndex:'receivedDate',render:(v:string)=>dayjs(v).format('DD/MM/YYYY')}]} />
        <Space wrap>
          {detail.status==='DRAFT' && <Popconfirm title="Duyệt và gửi PO? Người duyệt phải khác người lập." onConfirm={()=>void action('approve-send')}>
            <Button type="primary" disabled={busy}>Duyệt & gửi</Button></Popconfirm>}
          {detail.status==='SENT' && <Popconfirm title="Xác nhận NCC đã nhận và chấp nhận PO?" onConfirm={()=>void action('confirm')}>
            <Button type="primary" disabled={busy}>NCC xác nhận</Button></Popconfirm>}
          {['DRAFT','SENT','CONFIRMED'].includes(detail.status) && <Popconfirm title="Hủy PO chưa nhận hàng?" onConfirm={()=>void action('cancel')}>
            <Button danger disabled={busy}>Hủy PO</Button></Popconfirm>}
          {['CONFIRMED','PARTIALLY_RECEIVED'].includes(detail.status) && <Text type="secondary">Nhập hàng tại trang Nhập / điều chỉnh kho.</Text>}
        </Space>
      </Space>}
    </Modal>
  </div>
}
