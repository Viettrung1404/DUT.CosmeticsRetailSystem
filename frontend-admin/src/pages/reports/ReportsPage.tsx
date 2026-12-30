import { DownOutlined, DownloadOutlined, ReloadOutlined, UpOutlined } from '@ant-design/icons'
import { fmtPeriod, fmtDate, fmtTextDates } from '../../lib/format'
import { Alert, Button, Col, DatePicker, Row, Select, Space, Tooltip, Typography, message } from 'antd'
import Table from '../../components/common/DataTable'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { reportNow } from '../../lib/reportClock'
import { urlParam, urlRange } from '../../lib/urlParams'
import { useCallback, useEffect, useState } from 'react'
import { apiGet, errorText, exportReport, money } from '../../api/sprint5Api'
import { BarPlot } from '../../components/analytics/MiniCharts'
import { SeriesChart } from '../../components/analytics/SeriesChart'
import { Details, Explain, FormulaNote, KpiCard, StoreSelect, million } from '../../components/analytics/StatBlocks'
import NextStep from '../../components/analytics/NextStep'
import { suggest, watch } from '../../components/overview/OverviewBlock'
import { RULES } from '../../lib/overviewRules'
import PageTitle from '../../components/common/PageTitle'
import { canAccess, readPermissions } from '../../lib/permissions'

type RecordRow = Record<string, unknown>
interface Meta { layer?: string; formulas?: string[]; assumptions?: string[]; comparedTo?: string }
interface Revenue {
  rows: RecordRow[]
  totals: { orders: number; revenue: number; netRevenue?: number; grossProfit?: number; averageOrderValue: number; grossMargin?: number; cancelRate?: number }
  comparison?: {
    from: string
    to: string
    totals: Record<string, number>
    change: Record<string, number | null>
    breakdown?: { totalChange: number; byOrders: number; byAverageOrderValue: number; ordersChange: number; averageOrderValueChange: number }
    explanation?: string
  }
  meta?: Meta
}
interface Products { bestSellers: RecordRow[]; slowMovers: RecordRow[]; byCategory: RecordRow[]; slowMoverDays: number; meta?: Meta }

const { Text } = Typography
const initialDates: [dayjs.Dayjs, dayjs.Dayjs] = [reportNow().subtract(29, 'day'), reportNow()]
const periodLabel: Record<string, string> = { day: 'Ngày', week: 'Tuần', month: 'Tháng', quarter: 'Quý', year: 'Năm' }
const metricLabel: Record<string, string> = { netRevenue: 'Doanh thu thuần', grossProfit: 'Lợi nhuận gộp', orders: 'Số đơn', cost: 'Giá vốn' }

const moneyCol = (title: string, key: string): ColumnsType<RecordRow>[number] => ({
  title,
  align: 'right',
  className: 'glowup-money',
  render: (_, r) => money(r[key] as number),
})

export default function ReportsPage({ mode }: { mode: 'revenue' | 'products' }) {
  const [msg, holder] = message.useMessage()
  const [dates, setDates] = useState<[dayjs.Dayjs, dayjs.Dayjs]>(() => urlRange() ?? initialDates)
  const [period, setPeriod] = useState('day')
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [compare, setCompare] = useState('previous')
  const [chart, setChart] = useState<'line' | 'bar'>('line')
  const [metric, setMetric] = useState('netRevenue')
  const [limit, setLimit] = useState(10)
  const [moreFilters, setMoreFilters] = useState(false)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [revenue, setRevenue] = useState<Revenue | null>(null)
  const [products, setProducts] = useState<Products | null>(null)
  const [error, setError] = useState('')
  const canExport = canAccess(readPermissions(), ['REPORT_EXPORT'])

  const params = {
    from: dates[0].format('YYYY-MM-DD'),
    to: dates[1].format('YYYY-MM-DD'),
    storeId,
    ...(mode === 'revenue' ? { period, compare: compare || undefined } : { limit }),
  }
  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setRevenue(null)
    setProducts(null)
    try {
      if (mode === 'revenue') setRevenue(await apiGet<Revenue>('/admin/reports/revenue', params))
      else setProducts(await apiGet<Products>('/admin/reports/products', params))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, dates, period, storeId, limit, compare])
  useEffect(() => {
    void load()
  }, [load])

  const download = async (format: 'pdf' | 'xlsx') => {
    setExporting(true)
    try {
      await exportReport(mode, format, params)
      msg.success('Đã tải báo cáo')
    } catch (e) {
      msg.error(errorText(e))
    } finally {
      setExporting(false)
    }
  }

  const periodName = (value: unknown) => {
    const text = fmtPeriod(value)
    return period === 'week' && text ? `Tuần ${text.slice(0, 5)}` : text
  }
  const rows = (revenue?.rows ?? []).map((r, i) => ({ key: i, ...r, period: periodName(r.period ?? r.date) }))
  const best = (products?.bestSellers ?? []).map((r, i) => ({ key: i, ...r, label: r.productName ?? r.name ?? r.sku ?? 'Sản phẩm', value: r.revenue ?? r.quantity ?? r.unitsSold ?? 0 }))
  const change = revenue?.comparison?.change ?? {}
  const showProfit = mode !== 'revenue' || !revenue || revenue.totals.grossProfit !== undefined
  const metricOptions = Object.entries(metricLabel).filter(([value]) => showProfit || (value !== 'grossProfit' && value !== 'cost'))
  const compareText = compare === 'last_year' ? 'so với cùng kỳ năm trước' : 'so với kỳ trước'
  const empty = !loading && !error && ((mode === 'revenue' && revenue && revenue.totals.orders === 0) || (mode === 'products' && products && best.length === 0))

  const query = `from=${params.from}&to=${params.to}${storeId ? `&storeId=${storeId}` : ''}`
  const net = change.netRevenue ?? null
  const profit = showProfit ? change.grossProfit ?? null : null
  const fewer = (change.orders ?? 0) <= (change.averageOrderValue ?? 0)
  const enough = (revenue?.totals.orders ?? 0) >= RULES.minOrdersPerPeriod
  const revenueSteps = [
    !enough
      ? { value: watch(`kỳ này dưới ${RULES.minOrdersPerPeriod} đơn, chưa đủ để kết luận.`) }
      : net !== null && net <= -RULES.revenueShiftPercent
        ? {
            value: suggest(fewer ? 'Cân nhắc kéo thêm khách: doanh thu giảm chủ yếu vì ít đơn hơn.' : 'Cân nhắc bán kèm: khách vẫn mua nhưng mỗi đơn nhỏ hơn.'),
            actions: [{ label: 'Xem khuyến mãi', to: `/admin/marketing/overview?${query}` }, { label: 'Xem cửa hàng nào giảm', to: `/admin/sales/overview?${query}` }],
          }
        : { value: watch('doanh thu không giảm đáng kể, chưa cần hành động.'), actions: [{ label: 'Xem từng cửa hàng', to: `/admin/sales/overview?${query}` }] },
    enough && net !== null && profit !== null && net > 0 && profit < 0
      ? { value: suggest('Cân nhắc xem lại mức giảm giá: bán nhiều hơn mà lãi gộp ít hơn.'), actions: [{ label: 'Xem hiệu quả khuyến mãi', to: `/admin/marketing/overview?${query}` }] }
      : enough && net !== null && profit !== null && net - profit >= 5 && { value: watch('lãi gộp tăng chậm hơn doanh thu, để ý các món lãi thấp.'), actions: [{ label: 'Xem hàng hóa', to: `/admin/catalog/overview?${query}` }] },
  ]

  return (
    <div>
      {holder}
      <div className="glowup-page-header">
        <div>
          <PageTitle />
          <Text className="glowup-page-subtitle">
            {mode === 'revenue' ? 'Doanh thu thuần, lợi nhuận gộp và lý do thay đổi so với kỳ trước.' : 'Sản phẩm bán chạy, bán chậm và doanh thu theo danh mục.'}
          </Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
            Làm mới
          </Button>
          <Tooltip title={canExport ? '' : 'Bạn chưa được phân quyền xuất báo cáo'}>
            <Button icon={<DownloadOutlined />} disabled={!canExport} loading={exporting} onClick={() => void download('xlsx')}>
              Excel
            </Button>
          </Tooltip>
          <Tooltip title={canExport ? '' : 'Bạn chưa được phân quyền xuất báo cáo'}>
            <Button disabled={!canExport} loading={exporting} onClick={() => void download('pdf')}>
              PDF
            </Button>
          </Tooltip>
        </Space>
      </div>

      <div className="glowup-filter-row">
        <DatePicker.RangePicker value={dates} allowClear={false} format="DD/MM/YYYY" onChange={(v) => v?.[0] && v[1] && setDates([v[0], v[1]])} />
        <StoreSelect kind="retail" value={storeId} onChange={setStoreId} />
        {mode === 'revenue' ? (
          <>
            <Select value={period} onChange={setPeriod} style={{ width: 130 }} options={Object.entries(periodLabel).map(([value, label]) => ({ value, label: `Theo ${label.toLowerCase()}` }))} />
            <Select
              value={compare}
              onChange={setCompare}
              style={{ width: 190 }}
              options={[
                { value: '', label: 'Không so sánh' },
                { value: 'previous', label: 'So với kỳ trước' },
                { value: 'last_year', label: 'So với cùng kỳ năm trước' },
              ]}
            />
          </>
        ) : (
          <Select value={limit} onChange={setLimit} style={{ width: 130 }} options={[5, 10, 20, 50].map((x) => ({ value: x, label: `Top ${x}` }))} />
        )}
        {mode === 'revenue' && (
          <Button type="link" icon={moreFilters ? <UpOutlined /> : <DownOutlined />} onClick={() => setMoreFilters((v) => !v)}>
            Lọc thêm
          </Button>
        )}
      </div>
      {mode === 'revenue' && moreFilters && (
        <div className="glowup-filter-extra">
          <Space wrap>
            <span className="glowup-muted">Dạng biểu đồ</span>
            <Select value={chart} onChange={setChart} style={{ width: 150 }} options={[{ value: 'line', label: 'Đường' }, { value: 'bar', label: 'Cột' }]} />
            <span className="glowup-muted">Chỉ số vẽ</span>
            <Select value={metric} onChange={setMetric} style={{ width: 170 }} options={metricOptions.map(([value, label]) => ({ value, label }))} />
          </Space>
        </div>
      )}

      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}

      {mode === 'revenue' ? (
        <>
          <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard label="Doanh thu thuần" value={money(revenue?.totals.netRevenue ?? revenue?.totals.revenue ?? 0)} delta={change.netRevenue} deltaText={revenue?.comparison ? compareText : undefined} />
            </Col>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard label="Số đơn hoàn tất" value={revenue?.totals.orders ?? 0} delta={change.orders} deltaText={revenue?.comparison ? compareText : undefined} />
            </Col>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard label="Giá trị đơn trung bình" value={money(revenue?.totals.averageOrderValue ?? 0)} delta={change.averageOrderValue} deltaText={revenue?.comparison ? compareText : undefined} />
            </Col>
            {showProfit && (
            <Col xs={24} sm={12} xl={6}>
              <KpiCard
                label="Lợi nhuận gộp"
                value={money(revenue?.totals.grossProfit ?? 0)}
                delta={change.grossProfit}
                deltaText={revenue?.comparison ? compareText : undefined}
                note={revenue?.totals.grossMargin !== undefined ? `Biên gộp ${(revenue.totals.grossMargin * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : undefined}
              />
            </Col>
            )}
          </Row>

          {revenue?.comparison?.explanation && <Explain>{fmtTextDates(revenue.comparison.explanation)}</Explain>}
          {empty && <Alert type="info" showIcon message="Chưa có đơn hoàn tất trong khoảng này. Thử chọn khoảng ngày khác." style={{ marginBottom: 16 }} />}

          {!empty && revenue?.comparison && <NextStep items={revenueSteps} />}
          <Details
            defaultOpen={['chart']}
            items={[
              ...(revenue?.comparison?.breakdown
                ? [
                    {
                      key: 'why',
                      title: 'Vì sao doanh thu thay đổi',
                      hint: `So với ${fmtDate(revenue.comparison.from)} – ${fmtDate(revenue.comparison.to)}`,
                      content: (
                        <Table
                          size="small"
                          pagination={false}
                          rowKey="name"
                          dataSource={[
                            { name: 'Do số đơn thay đổi', change: revenue.comparison.breakdown.byOrders, percent: revenue.comparison.breakdown.ordersChange },
                            { name: 'Do giá trị trung bình mỗi đơn thay đổi', change: revenue.comparison.breakdown.byAverageOrderValue, percent: revenue.comparison.breakdown.averageOrderValueChange },
                            { name: 'Tổng thay đổi doanh thu thuần', change: revenue.comparison.breakdown.totalChange, percent: change.netRevenue ?? null },
                          ]}
                          columns={[
                            { title: 'Nguyên nhân', dataIndex: 'name' },
                            { title: 'Tác động', align: 'right', className: 'glowup-money', render: (_, r) => `${r.change >= 0 ? '+' : '−'}${million(Math.abs(r.change))}` },
                            { title: 'Mức thay đổi', align: 'right', className: 'glowup-money', render: (_, r) => (r.percent === null ? '—' : `${r.percent > 0 ? '+' : ''}${r.percent}%`) },
                          ]}
                        />
                      ),
                    },
                  ]
                : []),
              {
                key: 'chart',
                title: `${metricLabel[metric]} theo ${periodLabel[period].toLowerCase()}`,
                hint: `${rows.length} ${periodLabel[period].toLowerCase()}`,
                content: <SeriesChart rows={rows} kind={chart} series={[{ key: metric, label: metricLabel[metric] }]} />,
              },
              ...(revenue?.comparison
                ? [
                    {
                      key: 'cmp',
                      title: 'Kỳ này và kỳ đối chiếu',
                      content: (
                        <SeriesChart
                          kind="bar"
                          rows={[
                            { period: 'Kỳ này', netRevenue: revenue.totals.netRevenue, grossProfit: revenue.totals.grossProfit },
                            { period: 'Kỳ đối chiếu', netRevenue: revenue.comparison.totals.netRevenue, grossProfit: revenue.comparison.totals.grossProfit },
                          ]}
                          series={showProfit ? [{ key: 'netRevenue', label: 'Doanh thu thuần' }, { key: 'grossProfit', label: 'Lợi nhuận gộp' }] : [{ key: 'netRevenue', label: 'Doanh thu thuần' }]}
                        />
                      ),
                    },
                  ]
                : []),
              {
                key: 'table',
                title: `Bảng chi tiết theo ${periodLabel[period].toLowerCase()}`,
                hint: `${rows.length} dòng`,
                content: (
                  <Table
                    rowKey="key"
                    loading={loading}
                    dataSource={rows}
                    scroll={{ x: 800 }}
                    pagination={{ pageSize: 15, hideOnSinglePage: true }}
                    columns={[
                      { title: 'Kỳ', render: (_, r) => String(r.period || '—') },
                      { title: 'Số đơn', align: 'right', className: 'glowup-money', render: (_, r) => String(r.orders ?? 0) },
                      moneyCol('Doanh thu', 'revenue'),
                      moneyCol('Doanh thu thuần', 'netRevenue'),
                      ...(showProfit ? [moneyCol('Giá vốn', 'cost'), moneyCol('Lợi nhuận gộp', 'grossProfit')] : []),
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={revenue?.meta} />
        </>
      ) : (
        <>
          {empty && <Alert type="info" showIcon message="Chưa có dữ liệu bán hàng trong khoảng này." style={{ marginBottom: 16 }} />}
          <Details
            defaultOpen={['best']}
            items={[
              { key: 'best', title: 'Sản phẩm bán chạy', hint: `Top ${limit}`, content: <BarPlot data={best} labelKey="label" valueKey="value" /> },
              {
                key: 'slow',
                title: `Sản phẩm bán chậm (không bán trong ${products?.slowMoverDays ?? 30} ngày)`,
                content: (
                  <Table
                    rowKey={(_, i) => String(i)}
                    size="small"
                    dataSource={products?.slowMovers ?? []}
                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                    columns={[
                      { title: 'Sản phẩm', render: (_, r) => String(r.productName ?? r.name ?? r.sku ?? '—') },
                      { title: 'Tồn', align: 'right', render: (_, r) => String(r.stock ?? r.quantity ?? '—') },
                    ]}
                  />
                ),
              },
              {
                key: 'board',
                title: 'Bảng xếp hạng chi tiết',
                content: (
                  <Table
                    rowKey="key"
                    loading={loading}
                    dataSource={best}
                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                    scroll={{ x: 700 }}
                    columns={[
                      { title: 'Sản phẩm', dataIndex: 'label', render: (v: string) => <Text ellipsis={{ tooltip: v }} style={{ maxWidth: 280 }}>{v}</Text> },
                      moneyCol('Doanh thu', 'revenue') as never,
                      { title: 'Số lượng', align: 'right', className: 'glowup-money', render: (_: unknown, r: RecordRow) => String(r.quantity ?? r.unitsSold ?? 0) },
                      moneyCol('Lợi nhuận gộp', 'grossProfit') as never,
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote meta={products?.meta} />
        </>
      )}
    </div>
  )
}
