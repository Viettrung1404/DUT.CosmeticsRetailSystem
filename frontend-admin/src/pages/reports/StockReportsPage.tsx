/* eslint-disable @typescript-eslint/no-explicit-any */
import { ReloadOutlined } from '@ant-design/icons'
import { Checkbox, Alert, Button, Col, DatePicker, Row, Select, Skeleton, Space, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { reportNow } from '../../lib/reportClock'
import { urlParam } from '../../lib/urlParams'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { apiGet, errorText, money } from '../../api/sprint5Api'
import { CategorySelect, Details, Explain, FormulaNote, KpiCard, StoreSelect, million } from '../../components/analytics/StatBlocks'
import Table, { type DataColumn } from '../../components/common/DataTable'
import NextStep from '../../components/analytics/NextStep'
import { useItemLinks } from '../../components/overview/itemLinks'
import { RowLink, suggest, watch } from '../../components/overview/OverviewBlock'
import { RULES } from '../../lib/overviewRules'
import { planFor } from '../../lib/restockPlan'
import PageTitle from '../../components/common/PageTitle'
import { Flag } from '../../components/common/StatusTag'
import { fmtDate, fmtMonth, fmtTextDates } from '../../lib/format'

type Row0 = Record<string, any>
export type StockMode = 'stock-coverage' | 'abc' | 'inventory-capital' | 'dead-stock' | 'clearance' | 'cash-outflow' | 'co-purchase' | 'seasonal-forecast' | 'repurchase'

const { Text } = Typography

const subtitles: Record<StockMode, string> = {
  'stock-coverage': 'Mỗi mã bán nhanh hay chậm, còn đủ bán bao nhiêu ngày và khi nào phải đặt thêm.',
  abc: 'Số ít mã nào tạo phần lớn doanh thu (A), mã nào bán ít (C).',
  'inventory-capital': 'Bao nhiêu tiền vốn đang nằm trong tồn kho và quay vòng chậm hay nhanh.',
  'dead-stock': 'Hàng lâu không bán và lô sắp hết hạn, kèm số tiền vốn bị kẹt.',
  clearance: 'Các đợt thanh lý thu về bao nhiêu phần vốn, mã nào lỗ nhiều và còn tồn bao nhiêu.',
  'cash-outflow': 'Trong những ngày tới phải chi bao nhiêu cho nhà cung cấp, lương và hoa hồng.',
  'co-purchase': 'Hai sản phẩm nào hay nằm chung một đơn hàng; gợi ý để quản lý tự cân nhắc khuyến mãi.',
  'seasonal-forecast': 'Dự báo tháng tới theo doanh thu cùng kỳ năm trước và độ mạnh của mùa.',
  repurchase: 'Bao nhiêu khách quay lại mua lần thứ hai trở đi trong 12 tháng gần nhất.',
}

function useReport<T>(path: string, params: Record<string, unknown>) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const key = JSON.stringify(params)
  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await apiGet<T>(path, JSON.parse(key)))
    } catch (e) {
      setData(null)
      setError(errorText(e))
    } finally {
      setLoading(false)
    }
  }, [path, key])
  useEffect(() => {
    void load()
  }, [load])
  return { data, loading, error, reload: load }
}

const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: digits })}%`)
const num = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: digits }))
const basisLabel = (b: string) => (b === 'transfers_out' ? 'Theo lượng xuất chuyển kho' : b === 'sales' ? 'Theo tốc độ bán' : b)
const clip = (v: string, width = 280) => <Text ellipsis={{ tooltip: v }} style={{ maxWidth: width, display: 'block' }}>{v}</Text>

function Shell({ mode, onReload, loading, filters, error, children }: { mode: StockMode; onReload: () => void; loading: boolean; filters: ReactNode; error: string; children: ReactNode }) {
  return (
    <div>
      <div className="glowup-page-header">
        <div>
          <PageTitle />
          <Text className="glowup-page-subtitle">{subtitles[mode]}</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={onReload} loading={loading}>
          Làm mới
        </Button>
      </div>
      <div className="glowup-filter-row">{filters}</div>
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}
      {loading && <Skeleton active paragraph={{ rows: 3 }} />}
      {!loading && children}
    </div>
  )
}

const kpiRow = (items: { label: string; value: ReactNode; note?: ReactNode }[]) => (
  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
    {items.map((k) => (
      <Col xs={24} sm={12} xl={6} key={k.label}>
        <KpiCard label={k.label} value={k.value} note={k.note} />
      </Col>
    ))}
  </Row>
)

const DAYS = (list: number[], suffix = 'ngày') => list.map((v) => ({ value: v, label: `${v} ${suffix}` }))

// ---- 1. Tốc độ bán & hàng sắp thiếu ----
const statusMeta: Record<string, { label: string; tone: 'danger' | 'warn' | 'calm' }> = {
  HET_HANG: { label: 'Hết hàng', tone: 'danger' },
  SAP_THIEU: { label: 'Sắp thiếu', tone: 'warn' },
  BAN_CHAM: { label: 'Bán chậm', tone: 'calm' },
  THUA: { label: 'Tồn thừa', tone: 'calm' },
  KHONG_BAN: { label: 'Không bán', tone: 'calm' },
  ON_DINH: { label: 'Ổn định', tone: 'calm' },
}
const StatusFlag = ({ code }: { code: string }) => {
  const m = statusMeta[code] ?? { label: code, tone: 'calm' as const }
  return m.tone === 'calm' ? <span className="glowup-calm">{m.label}</span> : <Flag tone={m.tone}>{m.label}</Flag>
}

function StockCoverageView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [categoryId, setCategoryId] = useState<string>()
  const [windowDays, setWindowDays] = useState(28)
  const [status, setStatus] = useState<string>()
  const common = { storeId, categoryId, windowDays }
  const cov = useReport<Row0>('/admin/reports/stock-coverage', { ...common, status, limit: 200 })
  const sum = useReport<Row0>('/admin/reports/stock-coverage', { ...common, limit: 1 })
  const reo = useReport<Row0>('/admin/reports/reorder-points', { ...common, onlyReached: true, limit: 200 })
  const slow = useReport<Row0>('/admin/reports/stock-coverage', { ...common, status: 'BAN_CHAM', limit: 200 })
  const loading = cov.loading || sum.loading || reo.loading || slow.loading
  const s = sum.data?.summary ?? {}
  const empty = sum.data && sum.data.totalItems === 0
  const links = useItemLinks()
  // Kho tổng không bán lẻ: tốc độ là lượng xuất cho cửa hàng
  const isWarehouse = Boolean(storeId) && sum.data?.items?.[0]?.storeType === 'WAREHOUSE'
  const verb = isWarehouse ? 'Xuất' : 'Bán'
  const need = new Map<string, number>()
  ;(reo.data?.items ?? []).forEach((r: Row0) => r.storeType !== 'WAREHOUSE' && need.set(r.productVariantId, (need.get(r.productVariantId) ?? 0) + r.shortageQty))
  const planOf = (r: Row0) =>
    planFor(
      { storeType: r.storeType, onHand: r.onHand, shortageQty: r.shortageQty ?? 0, soldInWindow: r.soldInWindow ?? Math.round(r.dailyRate * windowDays), incomingQty: r.incomingQty, warehouseOnHand: r.warehouseOnHand },
      need.get(r.productVariantId) ?? r.shortageQty ?? 0,
    )
  const planCell = (r: Row0) => {
    const plan = planOf(r)
    const item = { productVariantId: r.productVariantId, productId: r.productId, sku: r.sku, productName: r.productName, supplierId: r.supplierId }
    return (
      <div>
        <Text type={plan.suggested ? undefined : 'secondary'}>{plan.text}</Text>
        <div>
          <Space size={12}>
            {plan.transfer && <RowLink to={links.transfer(item, r.storeId)}>Chuyển kho</RowLink>}
            {plan.order && <RowLink to={links.supplier(item)}>Đặt nhà cung cấp</RowLink>}
          </Space>
        </div>
      </div>
    )
  }
  // Mã cần hành động đứng trước mã chỉ chờ hàng về
  const all: Row0[] = reo.data?.items ?? []
  const suggested = all.filter((r) => planOf(r).suggested)
  const reached = [...suggested, ...all.filter((r) => !planOf(r).suggested)]
  const worst = suggested.find((r) => r.shortageQty > 0) ?? all.find((r) => r.shortageQty > 0) ?? all[0]
  const byTransfer = suggested.filter((r) => planOf(r).transfer).length
  const byOrder = suggested.filter((r) => planOf(r).order).length
  const chips = [
    { v: '', label: 'Tất cả', n: sum.data?.totalItems, tone: 'neutral' },
    { v: 'HET_HANG', label: 'Hết hàng', n: s.hetHang, tone: 'danger' },
    { v: 'SAP_THIEU', label: 'Sắp thiếu', n: s.sapThieu, tone: 'warn' },
    { v: 'ON_DINH', label: 'Ổn định', n: s.onDinh, tone: 'calm' },
    { v: 'BAN_CHAM', label: `${verb} chậm`, n: s.banCham, tone: 'calm' },
    { v: 'THUA', label: 'Tồn thừa', n: s.thua, tone: 'calm' },
    { v: 'KHONG_BAN', label: `Không ${verb.toLowerCase()}`, n: s.khongBan, tone: 'calm' },
  ]
  const base: DataColumn<Row0>[] = [
    { title: 'Cửa hàng', dataIndex: 'storeName', width: 160 },
    { title: 'Sản phẩm', dataIndex: 'productName', render: (v: string, r) => (<div style={{ maxWidth: 300 }}>{clip(v)}<span className="glowup-muted">{r.sku}</span></div>) },
  ]
  return (
    <Shell
      mode="stock-coverage"
      loading={loading}
      error={cov.error || reo.error || slow.error}
      onReload={() => { void cov.reload(); void sum.reload(); void reo.reload(); void slow.reload() }}
      filters={
        <>
          <StoreSelect value={storeId} onChange={setStoreId} />
          <CategorySelect value={categoryId} onChange={setCategoryId} />
          <Select value={windowDays} onChange={setWindowDays} style={{ width: 170 }} options={DAYS([14, 28, 56, 90]).map((o) => ({ ...o, label: `Tính trong ${o.label}` }))} />
        </>
      }
    >
      {empty ? (
        <Alert type="info" showIcon message="Chưa có lịch sử bán hoặc nhập/chuyển kho để tính tốc độ bán." style={{ marginBottom: 16 }} />
      ) : (
        <>
          {kpiRow([
            { label: 'Hết hàng', value: num(s.hetHang, 0), note: isWarehouse ? 'Cửa hàng còn lấy mà kho tổng đã hết' : 'Mã đang bán mà tồn bằng 0' },
            { label: 'Sắp thiếu', value: num(s.sapThieu, 0), note: 'Dự kiến hết trước khi hàng về' },
            { label: 'Chạm điểm đặt lại', value: num(reo.data?.reachedCount, 0), note: `Trên ${num(reo.data?.totalSelling, 0)} mã đang ${isWarehouse ? 'xuất' : 'bán'}` },
            { label: 'Tồn thừa', value: num(s.thua, 0), note: `Đủ ${isWarehouse ? 'xuất' : 'bán'} trên 90 ngày · ${num(s.khongBan, 0)} mã không ${isWarehouse ? 'xuất' : 'bán'}` },
          ])}
          <NextStep
            items={[
              suggested.length > 0
                ? { value: suggest(`Cân nhắc bổ sung ${suggested.length} mã: ${[byTransfer && `chuyển từ kho tổng${byOrder ? ` ${byTransfer} mã` : ''}`, byOrder && `đặt nhà cung cấp${byTransfer ? ` ${byOrder} mã` : ''}`].filter(Boolean).join(', ')}. Bấm nút ở từng dòng bên dưới.`) }
                : { value: watch(reached.length > 0 ? 'các mã chạm điểm đặt lại đã có hàng đang về hoặc ' + verb.toLowerCase() + ' còn ít.' : 'chưa mã nào cần đặt thêm.') },
            ]}
          />
          <div className="glowup-facts">
            {worst && (
              <div className="glowup-fact">
                <span className="glowup-muted">Thiếu nhiều nhất</span>
                <b>{clip(worst.productName, 420)}</b>
                <div>{worst.storeName}: còn {num(worst.onHand, 0)}, {verb.toLowerCase()} {num(worst.dailyRate, 2)} mỗi ngày</div>
                <div>Hàng về sau {num(worst.leadTimeDays, 0)} ngày, nên có sẵn {num(worst.reorderPoint, 0)}</div>
              </div>
            )}
            <div className="glowup-fact">
              <span className="glowup-muted">{isWarehouse ? 'Không cửa hàng nào lấy' : 'Bán chậm, tách riêng'}</span>
              <b>{num(isWarehouse ? s.khongBan : s.banCham, 0)} mã</b>
              <div>{isWarehouse ? `Còn tồn mà ${windowDays} ngày qua không xuất: không đặt thêm.` : `Dưới 3 sản phẩm trong ${windowDays} ngày: quá ít để tính, không xếp vào thiếu hàng.`}</div>
            </div>
          </div>
          <div className="glowup-chips">
            {chips.map((c) => (
              <button key={c.v} type="button" className={`glowup-chip is-${c.tone}${(status ?? '') === c.v ? ' is-active' : ''}`} onClick={() => setStatus(c.v || undefined)}>
                {c.label}
                <b>{num(c.n, 0)}</b>
              </button>
            ))}
          </div>
          <Details
            key={status ? 'filtered' : 'all'}
            defaultOpen={status ? ['coverage'] : ['reorder']}
            items={[
              {
                key: 'reorder',
                title: 'Mã cần đặt thêm và lấy hàng ở đâu',
                hint: `${reo.data?.reachedCount ?? 0} mã đã chạm điểm đặt lại`,
                content: (
                  <Table<Row0>
                    rowKey={(r) => `${r.storeId}-${r.productVariantId}`}
                    size="small"
                    dataSource={reached}
                    locale={{ emptyText: 'Chưa mã nào chạm điểm đặt lại' }}
                    pagination={{ pageSize: 10, hideOnSinglePage: true }}
                    scroll={{ x: 900 }}
                    columns={[
                      ...base,
                      { title: 'Đang tồn', dataIndex: 'onHand', align: 'right', className: 'glowup-money' },
                      { title: 'Điểm đặt lại', dataIndex: 'reorderPoint', align: 'right', className: 'glowup-money' },
                      { title: 'Cần đặt thêm', dataIndex: 'shortageQty', align: 'right', className: 'glowup-money', render: (v: number) => (v > 0 ? <Flag tone="danger">{num(v, 0)}</Flag> : <span className="glowup-calm">0</span>) },
                      { title: 'Hướng xử lý', width: 260, render: (_: unknown, r) => planCell(r) },
                      { title: `${verb} mỗi ngày`, dataIndex: 'dailyRate', align: 'right', className: 'glowup-money', defaultHidden: true, render: (v: number) => num(v, 2) },
                      { title: 'Cơ sở tính', dataIndex: 'basis', defaultHidden: true, render: (v: string) => basisLabel(v) },
                    ]}
                  />
                ),
              },
              ...(isWarehouse ? [] : [{
                key: 'slow',
                title: 'Mã bán chậm (tách riêng, không tính là thiếu hàng)',
                hint: `${s.banCham ?? 0} mã`,
                content: (
                  <Table<Row0>
                    rowKey={(r) => `${r.storeId}-${r.productVariantId}`}
                    size="small"
                    dataSource={slow.data?.items ?? []}
                    locale={{ emptyText: 'Không có mã bán chậm' }}
                    pagination={{ pageSize: 10, hideOnSinglePage: true }}
                    scroll={{ x: 760 }}
                    columns={[
                      ...base,
                      { title: 'Đang tồn', dataIndex: 'onHand', align: 'right', className: 'glowup-money' },
                      { title: 'Đã bán trong kỳ', dataIndex: 'soldInWindow', align: 'right', className: 'glowup-money' },
                      { title: 'Bán mỗi ngày', dataIndex: 'dailyRate', align: 'right', className: 'glowup-money', render: (v: number) => num(v, 2) },
                    ]}
                  />
                ),
              }]),
              {
                key: 'coverage',
                title: `Tốc độ ${verb.toLowerCase()} và số ngày còn đủ ${verb.toLowerCase()}`,
                hint: `${cov.data?.items?.length ?? 0} dòng đầu`,
                content: (
                  <Table<Row0>
                    rowKey={(r) => `${r.storeId}-${r.productVariantId}`}
                    size="small"
                    dataSource={cov.data?.items ?? []}
                    pagination={{ pageSize: 15, hideOnSinglePage: true }}
                    scroll={{ x: 960 }}
                    columns={[
                      ...base,
                      { title: 'Tình trạng', dataIndex: 'status', render: (v: string) => <StatusFlag code={v} /> },
                      { title: 'Đang tồn', dataIndex: 'onHand', align: 'right', className: 'glowup-money' },
                      { title: `${verb} mỗi ngày`, dataIndex: 'dailyRate', align: 'right', className: 'glowup-money', render: (v: number) => num(v, 2) },
                      { title: `Đủ ${verb.toLowerCase()}`, dataIndex: 'daysOfCover', align: 'right', className: 'glowup-money', render: (v: number | null) => (v === null ? '—' : `${num(v, 0)} ngày`) },
                      { title: 'Hướng xử lý', width: 260, render: (_: unknown, r) => (['HET_HANG', 'SAP_THIEU'].includes(r.status) ? planCell(r) : <span className="glowup-calm">—</span>) },
                      { title: 'Thời gian giao hàng', dataIndex: 'leadTimeDays', align: 'right', defaultHidden: true, render: (v: number) => `${v} ngày` },
                      { title: 'Cơ sở tính', dataIndex: 'basis', defaultHidden: true, render: (v: string) => basisLabel(v) },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={cov.data?.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 2. ABC ----
const classFlag = (c: string) => (c === 'A' ? <Flag tone="warn">A</Flag> : <span className="glowup-calm">{c}</span>)

function AbcView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [windowDays, setWindowDays] = useState(28)
  const [pick, setPick] = useState<string>()
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/abc', { storeId, windowDays })
  const stores: Row0[] = data?.stores ?? []
  const cur = stores.find((s) => s.storeId === pick) ?? stores[0]
  return (
    <Shell
      mode="abc"
      loading={loading}
      error={error}
      onReload={reload}
      filters={
        <>
          <StoreSelect kind="retail" value={storeId} onChange={(v) => { setStoreId(v); setPick(undefined) }} />
          <Select value={windowDays} onChange={setWindowDays} style={{ width: 170 }} options={DAYS([14, 28, 56, 90]).map((o) => ({ ...o, label: `Tính trong ${o.label}` }))} />
          {stores.length > 1 && <Select value={cur?.storeId} onChange={setPick} style={{ width: 220 }} options={stores.map((s) => ({ value: s.storeId, label: `Xem: ${s.storeName}` }))} />}
        </>
      }
    >
      {!cur ? (
        <Alert type="info" showIcon message="Chưa có doanh thu trong kỳ để phân loại." />
      ) : (
        <>
          {kpiRow([
            { label: 'Nhóm A', value: `${cur.classes.A.items} mã`, note: `${pct(cur.classes.A.sharePercent)} doanh thu` },
            { label: 'Nhóm B', value: `${cur.classes.B.items} mã`, note: `${pct(cur.classes.B.sharePercent)} doanh thu` },
            { label: 'Nhóm C', value: `${cur.classes.C.items} mã`, note: `${pct(cur.classes.C.sharePercent)} doanh thu` },
            { label: 'Mã không bán được', value: num(cur.noSaleItems, 0), note: `Doanh thu ${windowDays} ngày: ${million(cur.totalRevenue)}` },
          ])}
          <Explain>{fmtTextDates(data?.explanation)}</Explain>
          <Details
            defaultOpen={['items']}
            items={[
              {
                key: 'items',
                title: `Xếp hạng mã hàng — ${cur.storeName}`,
                hint: `${cur.items.length} mã đầu`,
                content: (
                  <Table<Row0>
                    rowKey="productVariantId"
                    size="small"
                    dataSource={cur.items}
                    pagination={{ pageSize: 15, hideOnSinglePage: true }}
                    scroll={{ x: 800 }}
                    columns={[
                      { title: 'Nhóm', dataIndex: 'abcClass', width: 80, align: 'center', render: (v: string) => classFlag(v) },
                      { title: 'Sản phẩm', dataIndex: 'productName', render: (v: string, r) => <div style={{ maxWidth: 320 }}>{clip(v, 320)}<span className="glowup-muted">{r.sku}</span></div> },
                      { title: 'Đã bán', dataIndex: 'soldQty', align: 'right', className: 'glowup-money' },
                      { title: 'Doanh thu', dataIndex: 'revenue', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Tỷ trọng', dataIndex: 'sharePercent', align: 'right', className: 'glowup-money', render: (v: number) => pct(v) },
                      { title: 'Cộng dồn', dataIndex: 'cumulativePercent', align: 'right', className: 'glowup-money', defaultHidden: true, render: (v: number) => pct(v) },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={data?.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 3. Vốn trong tồn ----
function CapitalView() {
  const [dates, setDates] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([reportNow().subtract(29, 'day'), reportNow()])
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/inventory-capital', { from: dates[0].format('YYYY-MM-DD'), to: dates[1].format('YYYY-MM-DD') })
  const t = data?.total
  return (
    <Shell
      mode="inventory-capital"
      loading={loading}
      error={error}
      onReload={reload}
      filters={<DatePicker.RangePicker value={dates} allowClear={false} format="DD/MM/YYYY" onChange={(v) => v?.[0] && v[1] && setDates([v[0], v[1]])} />}
    >
      {!t ? (
        <Alert type="info" showIcon message="Chưa có số liệu tồn kho và giá vốn để tính." />
      ) : (
        <>
          {kpiRow([
            { label: 'Vốn nằm trong tồn', value: million(t.capitalInStock), note: `${t.storeCount} cửa hàng` },
            { label: 'Bằng bao nhiêu ngày giá vốn', value: `${num(t.capitalDays, 0)} ngày`, note: 'Càng thấp, hàng quay vòng càng nhanh' },
            { label: 'Vốn đã thu hồi trong kỳ', value: million(t.recoveredCost), note: `Doanh thu thuần ${million(t.netRevenue)}` },
            { label: 'Lãi gộp trong kỳ', value: million(t.grossProfit), note: `Biên gộp ${pct((t.grossMargin ?? 0) * 100)}` },
          ])}
          <Explain>{fmtTextDates(data?.explanation)}</Explain>
          <Details
            defaultOpen={['stores']}
            items={[
              {
                key: 'stores',
                title: 'Từng cửa hàng',
                content: (
                  <Table<Row0>
                    rowKey="storeId"
                    size="small"
                    dataSource={data?.stores ?? []}
                    pagination={false}
                    scroll={{ x: 900 }}
                    expandable={{ expandedRowRender: (r) => fmtTextDates(r.explanation), rowExpandable: (r) => Boolean(r.explanation) }}
                    columns={[
                      { title: 'Cửa hàng', dataIndex: 'name' },
                      { title: 'Vốn trong tồn', dataIndex: 'capitalInStock', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Quay vòng', dataIndex: 'capitalDays', align: 'right', className: 'glowup-money', render: (v: number) => (v > 365 ? <Flag tone="danger">{num(v, 0)} ngày</Flag> : v > 180 ? <Flag tone="warn">{num(v, 0)} ngày</Flag> : `${num(v, 0)} ngày`) },
                      { title: 'Doanh thu thuần', dataIndex: 'netRevenue', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Lãi gộp', dataIndex: 'grossProfit', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Biên gộp', dataIndex: 'grossMargin', align: 'right', defaultHidden: true, render: (v: number) => pct(v * 100) },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={data?.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 4. Hàng chết & cận date ----
const urgencyFlag = (u: string) => (u === 'HET_HAN' ? <Flag tone="danger">Hết hạn</Flag> : u === 'GAP' ? <Flag tone="danger">Gấp</Flag> : <Flag tone="warn">Chú ý</Flag>)

function DeadStockView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [categoryId, setCategoryId] = useState<string>()
  const [deadDays, setDeadDays] = useState(30)
  const [urgentOnly, setUrgentOnly] = useState(() => urlParam('urgent') === '1')
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/dead-stock', { storeId, categoryId, deadDays, limit: 200 })
  const s = data?.summary ?? {}
  const hasCost = s.tiedCapitalDeadStock !== undefined
  const links = useItemLinks()
  const batches: Row0[] = (data?.batches ?? []).filter((b: Row0) => !urgentOnly || b.urgency !== 'CHU_Y')
  const firstBatch: Row0 | undefined = data?.batches?.[0]
  const deadKeys = new Set((data?.deadStock ?? []).map((d: Row0) => `${d.storeId}-${d.productVariantId}`))
  const complete = (data?.deadStock?.length ?? 0) >= (s.deadCount ?? 0)
  const overlap = complete ? (data?.batches ?? []).filter((b: Row0) => deadKeys.has(`${b.storeId}-${b.productVariantId}`)).length : 0
  const long = (data?.deadStock ?? []).filter((d: Row0) => (d.daysSinceSale ?? 0) >= RULES.deadUrgentDays)
  const itemOf = (r: Row0) => ({ productVariantId: r.productVariantId, productId: r.productId, sku: r.sku, productName: r.productName })
  return (
    <Shell
      mode="dead-stock"
      loading={loading}
      error={error}
      onReload={reload}
      filters={
        <>
          <StoreSelect value={storeId} onChange={setStoreId} />
          <CategorySelect value={categoryId} onChange={setCategoryId} />
          <Checkbox checked={urgentOnly} onChange={(e) => setUrgentOnly(e.target.checked)}>Chỉ lô gấp</Checkbox>
          <Select value={deadDays} onChange={setDeadDays} style={{ width: 200 }} options={DAYS([14, 30, 60, 90]).map((o) => ({ ...o, label: `Không bán ${o.label}` }))} />
        </>
      }
    >
      {!data ? null : (
        <>
          {kpiRow([
            { label: 'Lô sắp hết hạn', value: num(s.nearExpiryBatches, 0), note: `${num(s.urgentBatches, 0)} lô gấp; thêm ${num(s.soonExpiryBatches ?? 0, 0)} lô sắp cận date (3–6 tháng)` },
            { label: 'Lô đã hết hạn', value: num(s.expiredBatches, 0), note: s.expiredBatches > 0 ? 'Cần xử lý ngay' : 'Không có' },
            { label: 'Mã lâu không bán', value: num(s.deadCount, 0), note: `Còn từ 4 cái mà ${deadDays} ngày không bán, chỉ tính ở cửa hàng` },
            { label: 'Tiền vốn bị kẹt', value: hasCost ? million(s.tiedCapitalDeadStock) : '—', note: hasCost ? 'Giá vốn của hàng lâu không bán' : 'Cần quyền xem giá vốn' },
          ])}
          <Explain>
            {fmtTextDates(data.explanation)} Hai nhóm đếm riêng: lô sắp hết hạn xét hạn dùng, hàng lâu không bán xét ngày bán gần nhất.
            {overlap > 0 && ` ${num(overlap, 0)} lô nằm trong cả hai nhóm.`}
          </Explain>
          <NextStep
            items={[
              s.expiredBatches > 0 && { value: { kind: 'rule', text: `Phải ngừng bán ${num(s.expiredBatches, 0)} lô đã hết hạn.` }, actions: [{ label: 'Mở lô hàng & hạn dùng', to: '/admin/batches' }] },
              s.urgentBatches > 0 && firstBatch
                ? { value: suggest(`Cân nhắc thanh lý tại quầy ${num(s.urgentBatches, 0)} lô gấp: hàng còn dưới 3 tháng hạn không được bán online.`), actions: [{ label: 'Xem các đợt thanh lý', to: '/admin/marketing/overview' }, { label: 'Tạo khuyến mãi', to: links.promotion(itemOf(firstBatch)) }] }
                : { value: watch('chưa có lô nào phải xử lý gấp.') },
              long.length > 0 && { value: watch(`${long.length} mã quá ${RULES.deadUrgentDays} ngày không bán: đừng đặt thêm, xét thanh lý ở kỳ tổng kết tháng.`) },
            ]}
          />
          <Details
            defaultOpen={['batches', 'dead']}
            items={[
              {
                key: 'batches',
                title: 'Lô sắp hết hạn',
                hint: `${batches.length} lô${urgentOnly ? ' gấp' : ''}`,
                content: (
                  <Table<Row0>
                    rowKey={(r) => r.batchId}
                    size="small"
                    dataSource={batches}
                    locale={{ emptyText: 'Không có lô cận date' }}
                    pagination={{ pageSize: 10, hideOnSinglePage: true }}
                    scroll={{ x: 900 }}
                    columns={[
                      { title: 'Mức', dataIndex: 'urgency', width: 120, render: (v: string, r) => (r.status === 'SAP_CAN_DATE' ? <Tag color="gold">Sắp cận date</Tag> : urgencyFlag(v)) },
                      { title: 'Sản phẩm', dataIndex: 'productName', render: (v: string, r) => <div style={{ maxWidth: 300 }}>{clip(v)}<span className="glowup-muted">Lô {r.batchNumber} · {r.storeName}</span></div> },
                      { title: 'Số lượng', dataIndex: 'quantity', align: 'right', className: 'glowup-money' },
                      { title: 'Hạn dùng', dataIndex: 'expiryDay', render: (v: string) => fmtDate(v) },
                      { title: 'Còn lại', dataIndex: 'daysToExpiry', align: 'right', className: 'glowup-money', render: (v: number) => (v < 0 ? <Flag tone="danger">Quá hạn {-v} ngày</Flag> : `${v} ngày`) },
                      { title: 'Xử lý', width: 150, render: (_: unknown, r) => <RowLink to={links.promotion(itemOf(r))}>Tạo khuyến mãi</RowLink> },
                      { title: 'Bán hết sau', dataIndex: 'daysToSellOut', align: 'right', defaultHidden: true, render: (v: number | null) => (v === null ? 'Không bán' : `${num(v, 0)} ngày`) },
                      { title: 'Vốn kẹt', dataIndex: 'tiedCapital', align: 'right', defaultHidden: true, render: (v: number | undefined) => (v === undefined ? '—' : money(v)) },
                    ]}
                  />
                ),
              },
              {
                key: 'dead',
                title: 'Hàng lâu không bán',
                hint: complete ? `${num(s.deadCount, 0)} mã` : `${data.deadStock?.length ?? 0} trong ${num(s.deadCount, 0)} mã`,
                content: (
                  <Table<Row0>
                    rowKey={(r) => `${r.storeId}-${r.productVariantId}`}
                    size="small"
                    dataSource={data.deadStock ?? []}
                    locale={{ emptyText: 'Không có hàng lâu không bán' }}
                    pagination={{ pageSize: 15, hideOnSinglePage: true }}
                    scroll={{ x: 900 }}
                    columns={[
                      { title: 'Mức', dataIndex: 'urgency', width: 90, render: (v: string) => urgencyFlag(v) },
                      { title: 'Sản phẩm', dataIndex: 'productName', render: (v: string, r) => <div style={{ maxWidth: 300 }}>{clip(v)}<span className="glowup-muted">{r.storeName}</span></div> },
                      { title: 'Đang tồn', dataIndex: 'onHand', align: 'right', className: 'glowup-money' },
                      { title: 'Bán lần cuối', dataIndex: 'lastSoldDay', render: (v: string | null) => (v ? fmtDate(v) : <span className="glowup-calm">Chưa từng bán</span>) },
                      { title: 'Số ngày không bán', dataIndex: 'daysSinceSale', align: 'right', defaultHidden: true, render: (v: number | null) => (v === null ? '—' : `${v} ngày`) },
                      { title: 'Vốn kẹt', dataIndex: 'tiedCapital', align: 'right', className: 'glowup-money', render: (v: number | undefined) => (v === undefined ? '—' : money(v)) },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={data.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 4b. Thanh lý (R12, F15) ----
const recoveryFlag = (rate: number | null | undefined, percent: number | null | undefined) =>
  rate === null || rate === undefined ? '—' : rate < 1 ? <Flag tone={rate < 0.7 ? 'danger' : 'warn'}>{pct(percent)}</Flag> : <span className="glowup-calm">{pct(percent)}</span>

function ClearanceView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/clearance', { storeId, limit: 100 })
  const t = data?.total
  return (
    <Shell mode="clearance" loading={loading} error={error} onReload={reload} filters={<StoreSelect kind="retail" value={storeId} onChange={setStoreId} />}>
      {!data ? null : !data.configured ? (
        <Alert type="info" showIcon message="Chưa đánh dấu đợt thanh lý nào" description="Thêm id khuyến mãi vào cấu hình báo cáo (settings, khóa report_config, trường clearancePromotionIds) để báo cáo này có số liệu." />
      ) : (
        <>
          {t &&
            kpiRow([
              { label: 'Vốn thu hồi', value: pct(t.recoveryPercent), note: `Thu ${million(t.netRevenue)} trên ${million(t.cost)} giá vốn` },
              { label: 'Số đợt thanh lý', value: num(t.campaignCount, 0), note: data.missingPromotionIds?.length ? `${data.missingPromotionIds.length} id không còn khuyến mãi` : undefined },
              { label: 'Sản phẩm đã giải phóng', value: num(t.units, 0), note: 'Đã trừ hàng khách trả lại' },
              { label: 'Còn tồn các mã này', value: num(t.remainingUnits, 0), note: `Vốn ${million(t.remainingCost)}` },
            ])}
          <Explain>{fmtTextDates(data.explanation)}</Explain>
          <Details
            defaultOpen={['campaigns']}
            items={[
              {
                key: 'campaigns',
                title: 'Từng đợt thanh lý',
                hint: `${data.campaigns?.length ?? 0} đợt`,
                content: (
                  <Table<Row0>
                    rowKey="promotionId"
                    size="small"
                    dataSource={data.campaigns ?? []}
                    locale={{ emptyText: 'Không tìm thấy khuyến mãi nào trong cấu hình' }}
                    pagination={false}
                    scroll={{ x: 900 }}
                    expandable={{
                      expandedRowRender: (c) => (
                        <div>
                          <p>{fmtTextDates(c.explanation)}</p>
                          <Table<Row0>
                            rowKey="productVariantId"
                            size="small"
                            dataSource={c.items ?? []}
                            pagination={{ pageSize: 10, hideOnSinglePage: true }}
                            columns={[
                              { title: 'Sản phẩm', dataIndex: 'productName', render: (v: string, r) => <div style={{ maxWidth: 300 }}>{clip(v)}<span className="glowup-muted">{r.sku}</span></div> },
                              { title: 'Đã bán', dataIndex: 'units', align: 'right', className: 'glowup-money' },
                              { title: 'Doanh thu thuần', dataIndex: 'netRevenue', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                              { title: 'Giá vốn', dataIndex: 'cost', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                              { title: 'Vốn thu hồi', dataIndex: 'recoveryPercent', align: 'right', render: (_: unknown, r) => recoveryFlag(r.recoveryRate, r.recoveryPercent) },
                              { title: 'Còn tồn', dataIndex: 'remainingUnits', align: 'right', defaultHidden: true },
                              { title: 'Vốn còn tồn', dataIndex: 'remainingCost', align: 'right', defaultHidden: true, render: (v: number) => money(v) },
                            ]}
                          />
                        </div>
                      ),
                    }}
                    columns={[
                      { title: 'Đợt', dataIndex: 'name', render: (v: string, r) => <div style={{ maxWidth: 300 }}>{clip(v)}<span className="glowup-muted">{fmtDate(r.period.from)} – {fmtDate(r.period.to)}</span></div> },
                      { title: 'Đã bán', dataIndex: 'units', align: 'right', className: 'glowup-money' },
                      { title: 'Doanh thu thuần', dataIndex: 'netRevenue', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Giá vốn', dataIndex: 'cost', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Vốn thu hồi', dataIndex: 'recoveryPercent', align: 'right', render: (_: unknown, r) => recoveryFlag(r.recoveryRate, r.recoveryPercent) },
                      { title: 'Còn tồn', dataIndex: 'remainingUnits', align: 'right', defaultHidden: true },
                      { title: 'Vốn còn tồn', dataIndex: 'remainingCost', align: 'right', defaultHidden: true, render: (v: number) => money(v) },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={data.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 5. Tiền sắp phải chi ----
function CashOutflowView() {
  const [horizonDays, setHorizon] = useState(30)
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/cash-outflow', { horizonDays })
  const debt = data?.supplierDebt
  return (
    <Shell
      mode="cash-outflow"
      loading={loading}
      error={error}
      onReload={reload}
      filters={<Select value={horizonDays} onChange={setHorizon} style={{ width: 180 }} options={DAYS([7, 14, 30, 60, 90]).map((o) => ({ ...o, label: `${o.label} tới` }))} />}
    >
      {!data ? null : (
        <>
          {kpiRow([
            { label: `Cần chi trong ${horizonDays} ngày`, value: million(data.totalOutflow), note: 'Nợ nhà cung cấp + lương + hoa hồng' },
            { label: 'Nợ nhà cung cấp phải trả', value: debt ? million(debt.overdue + debt.dueInHorizon) : '—', note: debt ? `Trong đó quá hạn ${million(debt.overdue)}` : 'Chưa có công nợ để tính' },
            { label: 'Lương cố định', value: million(data.payroll.monthlySalary), note: `${data.payroll.activeEmployees} nhân viên đang làm` },
            { label: 'Hoa hồng chưa chi', value: million(data.pendingCommission) },
          ])}
          <Explain>{fmtTextDates(data.explanation)}</Explain>
          <Details
            defaultOpen={['debt']}
            items={[
              {
                key: 'debt',
                title: 'Công nợ từng nhà cung cấp',
                hint: debt ? `Hạn thanh toán ${debt.paymentTermDays} ngày kể từ ngày nhận hàng` : undefined,
                content: (
                  <Table<Row0>
                    rowKey="supplierId"
                    size="small"
                    dataSource={debt?.suppliers ?? []}
                    locale={{ emptyText: 'Chưa có công nợ nhà cung cấp (chưa có phiếu nhận hàng còn nợ)' }}
                    pagination={false}
                    scroll={{ x: 800 }}
                    columns={[
                      { title: 'Nhà cung cấp', dataIndex: 'supplierName' },
                      { title: 'Tổng nợ', dataIndex: 'balance', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Quá hạn', dataIndex: 'overdue', align: 'right', className: 'glowup-money', render: (v: number) => (v > 0 ? <Flag tone="danger">{money(v)}</Flag> : <span className="glowup-calm">0</span>) },
                      { title: 'Đến hạn trong kỳ', dataIndex: 'dueInHorizon', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Hạn gần nhất', dataIndex: 'nextDueDay', render: (v: string | null) => fmtDate(v) },
                      { title: 'Đến hạn sau', dataIndex: 'dueLater', align: 'right', defaultHidden: true, render: (v: number) => money(v) },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={data.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 6. Cặp hay mua cùng ----
function CoPurchaseView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [windowDays, setWindowDays] = useState(180)
  const [minOrders, setMinOrders] = useState(3)
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/co-purchase', { storeId, windowDays, minOrders })
  const pairs: Row0[] = data?.pairs ?? []
  return (
    <Shell
      mode="co-purchase"
      loading={loading}
      error={error}
      onReload={reload}
      filters={
        <>
          <StoreSelect value={storeId} onChange={setStoreId} />
          <Select value={windowDays} onChange={setWindowDays} style={{ width: 170 }} options={DAYS([90, 180, 365]).map((o) => ({ ...o, label: `Xét ${o.label}` }))} />
          <Select value={minOrders} onChange={setMinOrders} style={{ width: 190 }} options={[2, 3, 5, 10].map((v) => ({ value: v, label: `Từ ${v} đơn trở lên` }))} />
        </>
      }
    >
      {!data ? null : pairs.length === 0 ? (
        <Alert type="info" showIcon message="Chưa có cặp sản phẩm nào đủ số đơn mua cùng trong khoảng này." />
      ) : (
        <>
          {kpiRow([
            { label: 'Đơn đã xét', value: num(data.totalOrders, 0), note: `${fmtDate(data.from)} – ${fmtDate(data.to)}` },
            { label: 'Cặp đủ điều kiện', value: num(pairs.length, 0), note: `Từ ${minOrders} đơn mua cùng` },
            { label: 'Cặp mua cùng nhiều nhất', value: `${pairs[0].orders} đơn`, note: `Cao gấp ${num(pairs[0].lift, 1)} lần so với ngẫu nhiên` },
            { label: 'Đề xuất khuyến mãi', value: num((data.proposals ?? []).length, 0), note: 'Quản lý tự quyết có tạo hay không' },
          ])}
          <Explain>{fmtTextDates(data.explanation)}</Explain>
          <Details
            defaultOpen={['pairs']}
            items={[
              {
                key: 'pairs',
                title: 'Các cặp hay mua cùng',
                hint: `${pairs.length} cặp`,
                content: (
                  <Table<Row0>
                    rowKey={(r) => `${r.productAId}-${r.productBId}`}
                    size="small"
                    dataSource={pairs}
                    pagination={{ pageSize: 10, hideOnSinglePage: true }}
                    scroll={{ x: 900 }}
                    columns={[
                      { title: 'Sản phẩm A', dataIndex: 'productAName', render: (v: string) => clip(v, 260) },
                      { title: 'Sản phẩm B', dataIndex: 'productBName', render: (v: string) => clip(v, 260) },
                      { title: 'Số đơn', dataIndex: 'orders', align: 'right', className: 'glowup-money', render: (v: number) => <strong>{v}</strong> },
                      { title: 'Cao hơn ngẫu nhiên', dataIndex: 'lift', align: 'right', className: 'glowup-money', render: (v: number) => (v >= 10 ? <Flag tone="warn">{num(v, 1)} lần</Flag> : `${num(v, 1)} lần`) },
                      { title: 'Mua A thì mua B', dataIndex: 'confidenceAtoB', align: 'right', defaultHidden: true, render: (v: number) => pct(v * 100) },
                      { title: 'Mua B thì mua A', dataIndex: 'confidenceBtoA', align: 'right', defaultHidden: true, render: (v: number) => pct(v * 100) },
                    ]}
                  />
                ),
              },
              ...((data.proposals ?? []).length > 0
                ? [
                    {
                      key: 'proposals',
                      title: 'Gợi ý khuyến mãi',
                      hint: 'Chỉ là gợi ý, không tự tạo',
                      content: (
                        <Space direction="vertical" size={8}>
                          <Text type="secondary">{data.proposalNote}</Text>
                          {(data.proposals as Row0[]).map((p) => (
                            <div key={p.pair}>
                              <strong>{p.pair}</strong>
                              <div className="glowup-muted">{p.basis} · {p.createWith?.note}</div>
                            </div>
                          ))}
                        </Space>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          <FormulaNote meta={data.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 7. Dự báo theo mùa ----
function SeasonalView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [month, setMonth] = useState<dayjs.Dayjs | null>(null)
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/seasonal-forecast', { storeId, month: month?.format('YYYY-MM') })
  return (
    <Shell
      mode="seasonal-forecast"
      loading={loading}
      error={error}
      onReload={reload}
      filters={
        <>
          <DatePicker picker="month" value={month} placeholder="Tháng sau (mặc định)" format="MM/YYYY" onChange={setMonth} />
          <StoreSelect value={storeId} onChange={setStoreId} />
        </>
      }
    >
      {!data ? null : (
        <>
          {kpiRow([
            { label: `Dự báo tháng ${fmtMonth(data.month)}`, value: million(data.forecastRevenue), note: `Tăng ${pct(data.growth * 100, 0)} so với cùng kỳ (${data.growthSource === 'mac_dinh' ? 'giả định mặc định' : 'theo cấu hình'})` },
            { label: `Doanh thu ${fmtMonth(data.lastYearMonth)}`, value: million(data.lastYearRevenue), note: 'Cùng kỳ năm trước' },
            { label: 'Độ mạnh của mùa', value: `${num(data.seasonalIndex, 1)} lần`, note: 'So với trung bình tháng của năm trước' },
            { label: 'Tháng cao điểm', value: data.isPeakMonth ? 'Có' : 'Không', note: data.proposalStatus === 'NGOAI_KY_TRUOC_MUA' ? 'Chưa tới kỳ chuẩn bị mùa' : undefined },
          ])}
          <Explain>
            <div>{fmtTextDates(data.explanation)}</div>
            {data.proposalNote && <div className="glowup-muted">{data.proposalNote}</div>}
          </Explain>
          <Details
            defaultOpen={['cats']}
            items={[
              {
                key: 'cats',
                title: 'Danh mục dẫn đầu',
                content: (
                  <Table<Row0>
                    rowKey="categoryId"
                    size="small"
                    dataSource={data.topCategories ?? []}
                    locale={{ emptyText: 'Chưa có dữ liệu danh mục cùng kỳ năm trước' }}
                    pagination={false}
                    columns={[
                      { title: 'Danh mục', dataIndex: 'categoryName' },
                      { title: 'Cùng kỳ năm trước', dataIndex: 'lastYearRevenue', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                      { title: 'Dự báo', dataIndex: 'forecast', align: 'right', className: 'glowup-money', render: (v: number) => <strong>{money(v)}</strong> },
                    ]}
                  />
                ),
              },
              ...((data.proposals ?? []).length > 0
                ? [{ key: 'prop', title: 'Gợi ý chuẩn bị mùa', hint: 'Chỉ là gợi ý', content: <Space direction="vertical">{(data.proposals as Row0[]).map((p, i) => <span key={i}>{p.basis ?? JSON.stringify(p)}</span>)}</Space> }]
                : []),
            ]}
          />
          <FormulaNote meta={data.meta} />
        </>
      )}
    </Shell>
  )
}

// ---- 8. Tỷ lệ mua lại ----
function RepurchaseView() {
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const { data, loading, error, reload } = useReport<Row0>('/admin/reports/repurchase', { storeId })
  const o = data?.overall
  const groupCols: DataColumn<Row0>[] = [
    { title: 'Nhóm', dataIndex: 'name' },
    { title: 'Số khách có mua', dataIndex: 'customers', align: 'right', className: 'glowup-money', render: (v: number) => num(v, 0) },
    { title: 'Khách mua lại', dataIndex: 'repeaters', align: 'right', className: 'glowup-money', render: (v: number) => num(v, 0) },
    { title: 'Tỷ lệ mua lại', dataIndex: 'repurchaseRate', align: 'right', className: 'glowup-money', render: (v: number) => <strong>{pct(v)}</strong> },
  ]
  return (
    <Shell mode="repurchase" loading={loading} error={error} onReload={reload} filters={<StoreSelect value={storeId} onChange={setStoreId} />}>
      {!o ? null : (
        <>
          {kpiRow([
            { label: 'Tỷ lệ khách mua lại', value: pct(o.repurchaseRate), note: `${fmtDate(data?.windowFrom)} – ${fmtDate(data?.windowTo)}` },
            { label: 'Khách có mua', value: num(o.customers, 0) },
            { label: 'Khách mua từ 2 đơn', value: num(o.repeaters, 0) },
            { label: 'Thành viên so với khách quầy', value: `${pct(data?.byMembership?.[0]?.repurchaseRate)}`, note: data?.byMembership?.[1] ? `${data.byMembership[1].name}: ${pct(data.byMembership[1].repurchaseRate)}` : undefined },
          ])}
          <Explain>{fmtTextDates(data?.explanation)}</Explain>
          <Details
            defaultOpen={['tier']}
            items={[
              { key: 'tier', title: 'Theo hạng thành viên', content: <Table<Row0> rowKey="key" size="small" pagination={false} dataSource={data?.byTier ?? []} columns={groupCols} /> },
              { key: 'mem', title: 'Thành viên và khách quầy', content: <Table<Row0> rowKey="key" size="small" pagination={false} dataSource={data?.byMembership ?? []} columns={groupCols} /> },
            ]}
          />
          <FormulaNote meta={data?.meta} />
        </>
      )}
    </Shell>
  )
}

export default function StockReportsPage({ mode }: { mode: StockMode }) {
  switch (mode) {
    case 'stock-coverage':
      return <StockCoverageView />
    case 'abc':
      return <AbcView />
    case 'inventory-capital':
      return <CapitalView />
    case 'dead-stock':
      return <DeadStockView />
    case 'clearance':
      return <ClearanceView />
    case 'cash-outflow':
      return <CashOutflowView />
    case 'co-purchase':
      return <CoPurchaseView />
    case 'seasonal-forecast':
      return <SeasonalView />
    default:
      return <RepurchaseView />
  }
}
