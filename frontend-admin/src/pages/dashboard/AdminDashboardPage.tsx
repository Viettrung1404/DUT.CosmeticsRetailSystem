import { Progress, Skeleton, Tag, Typography, theme, Row, Col } from 'antd'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Table from '../../components/common/DataTable'
import { ForecastChart } from '../../components/overview/charts'
import DutyBlock, { useDuty } from '../../components/overview/DutyBlock'
import OverviewBlock, { StatRow, suggest, watch } from '../../components/overview/OverviewBlock'
import PromotionPlanBlock from '../../components/overview/PromotionPlanBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can } from '../../components/overview/useStores'
import { GhiChuThongTin, MocSo, TheSoLieu } from '../../components/khung'
import { fmtDate, fmtMonth } from '../../lib/format'
import { useOverviewData, useOverviewList, type Loaded } from '../../lib/overviewData'
import { changeOf, num, percent, shortMoney, signed, storeShort } from '../../lib/overviewFormat'
import { RULES } from '../../lib/overviewRules'
import { canOpen, useOverviewParams } from '../../lib/urlParams'
import { CashBlock } from '../overview/SuppliersOverviewPage'
import type { BreakEvenReport, DashboardReport, HrReport, RevenueReport, SeasonalReport, TrendsReport } from '../overview/types'

const { Text } = Typography

const useDashboard = () => useOverviewData<DashboardReport>('/admin/dashboard', undefined, 0)

// Admin tìm nguyên nhân từ đây: chữ thường, mỗi số mở danh sách đã lọc theo nơi đó
function StoresBlock() {
  const { period, link } = useOverviewParams()
  const q = useDuty()
  const stores = q.data?.stores ?? []
  const retail = stores.filter((s) => !s.isWarehouse)
  const money = useOverviewList<RevenueReport>(retail.map((s) => ({ url: '/admin/reports/revenue', params: { ...period, storeId: s.storeId, compare: 'previous' } })), 2)
  const revenueOf = (id: string) => money.data[retail.findIndex((s) => s.storeId === id)]
  const reasonsOf = (s: (typeof stores)[number]) => {
    const r = s.isWarehouse ? undefined : revenueOf(s.storeId)
    const change = r?.comparison?.change.netRevenue
    const enough = r?.comparison && Math.min(r.totals.orders, r.comparison.totals.orders) >= RULES.minOrdersPerPeriod
    return [
      enough && typeof change === 'number' && change <= -RULES.revenueShiftPercent && `Doanh thu giảm ${percent(-change)} so kỳ trước`,
      s.shortage * 100 > s.displayed * RULES.shortageSharePercent && s.displayed > 0 && `${num(s.shortage)} trong ${num(s.displayed)} mã đang bày đã hết hoặc sắp thiếu`,
      s.expiringSoon > 0 && `${num(s.expiringSoon)} lô còn 30 ngày hạn trở xuống`,
      s.lateOrders > 0 && `${num(s.lateOrders)} đơn chờ quá 48 giờ`,
    ].filter((x): x is string => Boolean(x))
  }
  const plain = { from: undefined, to: undefined }
  const cell = (value: number | null, to: string) => (value === null ? '–' : value === 0 ? '0' : <Link to={to}>{num(value)}</Link>)
  return (
    <OverviewBlock
      title="Cửa hàng nào cần để ý"
      hint="bấm vào số để xem chi tiết của nơi đó"
      sources={[q]}
      notes={['Cần để ý khi: doanh thu giảm từ 10% (mỗi kỳ ít nhất 30 đơn), quá 10% mã đang bày hết hoặc sắp thiếu, có lô còn 30 ngày hạn trở xuống, hoặc có đơn chờ quá 48 giờ.', 'Doanh thu theo kỳ đang chọn; các cột còn lại là tình trạng hiện tại.', 'Mã thiếu tính cả mã bán ít và mã chuỗi đã ngừng nhập. Quản lý cửa hàng và kho tổng là người xử lý các số này.']}
    >
      <Table
        noIndex
        size="small"
        rowKey="storeId"
        pagination={false}
        dataSource={stores}
        columns={[
          { title: 'Nơi', render: (_, s) => <Text strong>{storeShort(s.storeName)}</Text> },
          {
            title: 'Đánh giá',
            width: 280,
            render: (_, s) => {
              const reasons = reasonsOf(s)
              const r = s.isWarehouse ? undefined : revenueOf(s.storeId)
              if (reasons.length > 0) return <div><Tag color="warning">Cần để ý</Tag>{reasons.map((x) => <div key={x}>{x}</div>)}</div>
              if (!s.isWarehouse && !r) return money.loading ? '…' : <Text type="secondary">Chưa xem được doanh thu</Text>
              return <Tag color="green">Ổn</Tag>
            },
          },
          {
            title: 'Doanh thu',
            align: 'right',
            render: (_, s) => {
              const r = s.isWarehouse ? undefined : revenueOf(s.storeId)
              if (!r) return s.isWarehouse || !money.loading ? '–' : '…'
              return <Link to={link('/admin/sales/overview', { storeId: s.storeId })}>{shortMoney(r.totals.netRevenue)} ({signed(r.comparison?.change.netRevenue)})</Link>
            },
          },
          { title: 'Mã hết hoặc sắp thiếu', align: 'right', render: (_, s) => cell(s.shortage, link('/admin/inventory/overview#sap-thieu', { storeId: s.storeId })) },
          { title: 'Lô gấp', align: 'right', render: (_, s) => cell(s.urgentBatches, link('/admin/reports/dead-stock', { ...plain, storeId: s.storeId, urgent: 1 })) },
          { title: 'Đơn chờ xác nhận', align: 'right', render: (_, s) => cell(s.pendingOrders, link('/admin/orders', { ...plain, storeId: s.storeId, status: 'PENDING' })) },
        ]}
      />
    </OverviewBlock>
  )
}

type Signal = { state: 'ok' | 'look' | 'watch'; text: ReactNode }
const stateTag = { ok: { label: 'Ổn', color: 'green' }, look: { label: 'Cần xem', color: 'warning' }, watch: { label: 'Theo dõi', color: 'default' } }

function SignalRow({ name, to, source, signal }: { name: string; to: string; source: Pick<Loaded<unknown>, 'data' | 'loading' | 'error' | 'reload'>; signal: Signal | null }) {
  const { token } = theme.useToken()
  const waiting = source.data === undefined && source.loading
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '130px minmax(0, 1fr) 90px 96px', gap: token.margin, alignItems: 'center', padding: `${token.paddingSM}px 0`, borderTop: `1px solid ${token.colorBorderSecondary}` }}>
      <Text strong>{name}</Text>
      {waiting ? (
        <Skeleton active title={false} paragraph={{ rows: 1, width: '60%' }} />
      ) : signal ? (
        <Text>{signal.text}</Text>
      ) : (
        <Text type="secondary">{source.error ? <>Không tải được. <a onClick={source.reload}>Thử lại</a></> : 'Chưa đủ dữ liệu'}</Text>
      )}
      <span>{!waiting && signal && <Tag color={stateTag[signal.state].color}>{stateTag[signal.state].label}</Tag>}</span>
      <span style={{ textAlign: 'right' }}>{canOpen(to) && <Link to={to}>Mở mục</Link>}</span>
    </div>
  )
}

function SectionsBlock() {
  const { period, previous, link } = useOverviewParams()
  const forecast = can('REPORT_FORECAST')
  const hrAllowed = can('EMPLOYEE_VIEW')
  const dash = useDashboard()
  const revenue = useOverviewData<RevenueReport>('/admin/reports/revenue', { ...period, compare: 'previous' }, 2)
  const trends = useOverviewData<TrendsReport>('/admin/reports/trends', { ...period, compare: 'previous' }, 2)
  const season = useOverviewData<SeasonalReport>(forecast ? '/admin/reports/seasonal-forecast' : null, undefined, 4)
  const hr = useOverviewData<HrReport>(hrAllowed ? '/admin/reports/hr' : null, period, 4)
  const hrBefore = useOverviewData<HrReport>(hrAllowed ? '/admin/reports/hr' : null, previous, 4)
  const alert = (code: string) => dash.data?.alerts?.find((a) => a.code === code)

  const sales = ((): Signal | null => {
    const c = revenue.data?.comparison
    if (!revenue.data || !c || c.change.netRevenue === null) return null
    const enough = Math.min(revenue.data.totals.orders, c.totals.orders) >= RULES.minOrdersPerPeriod
    const mainly = c.breakdown && Math.abs(c.breakdown.byOrders) >= Math.abs(c.breakdown.byAverageOrderValue) ? 'số đơn' : 'giá trị mỗi đơn'
    const text = `Doanh thu ${signed(c.change.netRevenue)} so với kỳ trước, chủ yếu do ${mainly}`
    if (!enough) return { state: 'watch', text: `${text} (còn ít đơn)` }
    return { state: c.change.netRevenue <= -RULES.revenueShiftPercent ? 'look' : 'ok', text }
  })()

  const goods = ((): Signal | null => {
    const c = trends.data?.comparison
    if (!c || !c.totals.previousRevenue) return null
    const weak = c.categories.filter(
      (x) => (x.changePercent ?? 0) <= -RULES.categoryShiftPercent && (x.previousRevenue / c.totals.previousRevenue) * 100 >= RULES.categoryMinSharePercent,
    )
    if (weak.length > 0) return { state: 'look', text: `Danh mục giảm mạnh: ${weak.map((x) => `${x.categoryName} (${signed(x.changePercent, 0)})`).join(', ')}` }
    return { state: 'ok', text: 'Không danh mục lớn nào giảm mạnh so với kỳ trước' }
  })()

  const stock = ((): Signal | null => {
    const a = alert('LOW_STOCK_ITEMS')
    if (!a) return null
    return a.count > 0 ? { state: 'look', text: `${num(a.count)} mã đã hết hoặc sắp thiếu` } : { state: 'ok', text: 'Không có mã nào sắp thiếu' }
  })()

  const suppliers = ((): Signal | null => {
    const debt = alert('SUPPLIER_DEBT_OVERDUE')
    const waiting = alert('PO_AWAITING_RECEIPT')
    if (debt && debt.count > 0) return { state: 'look', text: 'Có khoản nợ nhà cung cấp đã quá hạn' }
    if (waiting && waiting.count > 0) return { state: 'watch', text: `${num(waiting.count)} đơn mua đã gửi, đang chờ hàng về` }
    return debt || waiting ? { state: 'ok', text: 'Không có nợ quá hạn, không có đơn mua chờ hàng' } : null
  })()

  const promo = ((): Signal | null => {
    const s = season.data
    if (!s || s.seasonalIndex === null) return null
    return s.isPeakMonth
      ? { state: 'look', text: `Tháng ${fmtMonth(s.month)} là tháng cao điểm: năm trước gấp ${num(s.seasonalIndex)} lần tháng trung bình` }
      : { state: 'ok', text: `Tháng ${fmtMonth(s.month)} không phải tháng cao điểm` }
  })()

  const people = ((): Signal | null => {
    const now = hr.data
    if (!now) return null
    const marks = (r?: HrReport) => (r ? r.attendance.present + r.attendance.late + r.attendance.absent : 0)
    if (marks(now) === 0) return { state: 'watch', text: `${now.activeEmployees} người đang làm; kỳ này chưa có dữ liệu chấm công` }
    const before = marks(hrBefore.data) > 0 ? `, kỳ trước ${percent(hrBefore.data?.attendance.lateRatePercent)}` : ''
    return { state: 'watch', text: `Đi muộn ${percent(now.attendance.lateRatePercent)} số lượt${before}` }
  })()

  return (
    <OverviewBlock title="Mục nào cần để ý" hint={`${fmtDate(period.from)} – ${fmtDate(period.to)}`}>
      <div>
        <SignalRow name="Bán hàng" to={link('/admin/sales/overview')} source={revenue} signal={sales} />
        <SignalRow name="Hàng hóa" to={link('/admin/catalog/overview')} source={trends} signal={goods} />
        <SignalRow name="Kho" to={link('/admin/inventory/overview')} source={dash} signal={stock} />
        {suppliers && <SignalRow name="Nhà cung cấp" to={link('/admin/suppliers/overview')} source={dash} signal={suppliers} />}
        {forecast && <SignalRow name="Khuyến mãi" to={link('/admin/marketing/overview')} source={season} signal={promo} />}
        {hrAllowed && <SignalRow name="Nhân sự" to={link('/admin/hr/overview')} source={hr} signal={people} />}
      </div>
    </OverviewBlock>
  )
}

function TodayBlock() {
  const { token } = theme.useToken()
  const q = useDashboard()
  const d = q.data
  const change = d?.comparison?.change ?? {}
  const label = 'so với cùng giờ tuần trước'
  const usual = d?.today.target?.usualDayRevenue
  const done = usual ? ((d?.today.revenue ?? 0) / usual) * 100 : null
  return (
    <OverviewBlock
      title={`Hôm nay${d?.comparison && !d.reportingDay?.isFinal ? ` tới ${d.comparison.cutoffTime}` : ''}`}
      hint={d ? fmtDate(d.date) : undefined}
      sources={[q]}
      conclusion={watch('Số trong ngày chỉ để theo dõi, chưa kết luận từ số một ngày.')}
    >
      {d && (
        <>
          <StatRow>
            <TheSoLieu title="Doanh thu" value={shortMoney(d.today.revenue)} moc={<MocSo value={change.revenueVsLastWeek} label={label} neutral />} />
            <TheSoLieu title="Đơn hoàn tất" value={num(d.today.orders)} moc={<MocSo value={change.ordersVsLastWeek} label={label} neutral />} />
            <TheSoLieu title="Đơn mới đặt" value={num(d.today.placedOrders)} moc={<MocSo value={change.placedOrdersVsLastWeek} label={label} neutral />} />
            <TheSoLieu title="Khách mới" value={num(d.today.newCustomers)} note={d.comparison?.sameWeekdayLastWeek ? `Cùng giờ tuần trước: ${d.comparison.sameWeekdayLastWeek.newCustomers}` : undefined} />
          </StatRow>
          {done !== null && usual ? (
            <div>
              <Text type="secondary">Bằng {percent(done, 0)} một {d.today.target?.usualDayLabel ?? 'ngày'} bình thường ({shortMoney(usual)})</Text>
              <Progress percent={Math.min(100, Math.round(done))} showInfo={false} strokeColor={token.colorInfo} />
            </div>
          ) : null}
          {d.reportingDay?.notice && <GhiChuThongTin>{d.reportingDay.notice}</GhiChuThongTin>}
        </>
      )}
    </OverviewBlock>
  )
}

function YesterdayBlock() {
  const { link } = useOverviewParams()
  const q = useDashboard()
  const y = q.data?.previousDay
  const change = y?.comparison?.change ?? {}
  const label = 'so với trung bình 4 tuần cùng thứ'
  return (
    <OverviewBlock
      title="Hôm qua, trọn ngày"
      hint={y ? fmtDate(y.date) : undefined}
      sources={[q]}
      empty={q.data && !y ? 'Chưa đủ dữ liệu của hôm qua.' : null}
      conclusion={watch('Một ngày chưa đủ để kết luận, xem xu hướng cả kỳ ở mục Bán hàng.')}
      actions={[{ label: 'Xem Bán hàng', to: link('/admin/sales/overview') }]}
    >
      {y && (
        <StatRow>
          <TheSoLieu title="Doanh thu" value={shortMoney(y.revenue)} moc={<MocSo value={change.revenueVsAverage} label={label} neutral />} />
          <TheSoLieu title="Số đơn" value={num(y.orders)} moc={<MocSo value={change.ordersVsAverage} label={label} neutral />} />
          <TheSoLieu title="Giá trị trung bình đơn" value={shortMoney(y.averageOrderValue)} />
          <TheSoLieu title="Đơn hủy" value={num(y.cancelledOrders)} note={`trên ${num(y.placedOrders)} đơn đặt`} />
        </StatRow>
      )}
    </OverviewBlock>
  )
}

function BreakEvenBlock() {
  const { token } = theme.useToken()
  const { link } = useOverviewParams()
  const q = useOverviewData<BreakEvenReport>('/admin/reports/break-even', undefined, 1)
  const d = q.data
  const enough = d ? d.daysElapsed >= RULES.breakEvenMinDays : false
  const weak = (d?.stores ?? []).filter((s) => s.projectedPercentOfBreakEven !== null && s.projectedPercentOfBreakEven < 100)
  const worst = [...weak].sort((a, b) => a.projectedPercentOfBreakEven! - b.projectedPercentOfBreakEven!)[0]
  const elapsed = d ? (d.daysElapsed / d.daysInMonth) * 100 : 0
  const conclusion = !d
    ? null
    : !enough
      ? watch(`mới qua ${d.daysElapsed} ngày, chưa đủ để nói về cả tháng.`)
      : worst
        ? suggest(`Cân nhắc xem vì sao ${storeShort(worst.name)} thấp trước khi hết tháng.`)
        : d.total.breakEvenRevenue === null
          ? watch('chưa tính được mốc hòa vốn.')
          : watch('các cửa hàng đều đã hoặc sẽ vượt hòa vốn, chưa cần hành động.')
  return (
    <OverviewBlock
      title="Hòa vốn tháng này"
      hint={d ? `Tháng ${fmtMonth(d.month)}, đã qua ${d.daysElapsed}/${d.daysInMonth} ngày` : undefined}
      sources={[q]}
      empty={d && d.stores.length === 0 ? 'Chưa đủ dữ liệu để tính hòa vốn.' : null}
      detail={link('/admin/reports/break-even')}
      insight={
        d &&
        (worst
          ? `${storeShort(worst.name)} giữ tốc độ này cuối tháng đạt ${percent(worst.projectedPercentOfBreakEven, 0)} hòa vốn, cần bán ${shortMoney(worst.requiredPerRemainingDay)} mỗi ngày trong ${d.daysRemaining} ngày còn lại.`
          : `Toàn chuỗi đã bán bằng ${percent(d.total.achievedPercent, 0)} mức hòa vốn của cả tháng.`)
      }
      conclusion={conclusion}
      actions={[worst && { label: `Xem bán hàng ${storeShort(worst.name)}`, to: link('/admin/sales/overview', { storeId: worst.storeId }) }]}
      notes={
        d
          ? [
              'Hòa vốn = chi phí cố định ÷ (biên lãi gộp − tỷ lệ hoa hồng).',
              `Chi phí cố định ${shortMoney(d.config.fixedCostPerStoreMonthly)} mỗi cửa hàng mỗi tháng${d.config.fixedCostSource === 'mac_dinh' ? ' là mức giả định, chưa nhập số thật' : ''}; hoa hồng ${percent(d.config.commissionRate * 100)}.`,
            ]
          : []
      }
    >
      {d && (
        <div style={{ display: 'grid', gap: token.marginSM }}>
          {[{ storeId: '', name: 'Toàn chuỗi', ...d.total }, ...d.stores].map((s) => (
            <div key={s.storeId || 'all'} title={`Đã bán ${shortMoney(s.netRevenue)} trên ${shortMoney(s.breakEvenRevenue)}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: token.marginXS }}>
                {s.storeId ? <Link to={link('/admin/sales/overview', { storeId: s.storeId })}>{storeShort(s.name)}</Link> : <Text strong>{s.name}</Text>}
                <Text>
                  <Text strong>{percent(s.achievedPercent, 0)}</Text>
                  <Text type="secondary"> · dự kiến cuối tháng {percent(s.projectedPercentOfBreakEven, 0)}</Text>
                </Text>
              </div>
              <Progress
                percent={Math.min(100, s.achievedPercent ?? 0)}
                showInfo={false}
                strokeColor={(s.achievedPercent ?? 0) >= 100 ? token.colorSuccess : token.colorInfo}
              />
            </div>
          ))}
          <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>
            Thanh đầy = đủ hòa vốn cả tháng. Thời gian đã qua {percent(elapsed, 0)} tháng.
          </Text>
        </div>
      )}
    </OverviewBlock>
  )
}

interface Forecast {
  history: { period: string; revenue: number }[]
  forecast: { period: string; revenue: number; lower: number; upper: number }[]
}

function ForecastBlock() {
  const { link } = useOverviewParams()
  const q = useOverviewData<Forecast>('/admin/reports/forecast', { months: 2 }, 3)
  const seasonal = useOverviewData<SeasonalReport>('/admin/reports/seasonal-forecast', undefined, 4)
  const next = q.data?.forecast[1]
  const last = q.data?.history[q.data.history.length - 1]
  const s = seasonal.data?.month === next?.period ? seasonal.data : undefined
  const outside = s?.forecastRevenue && next ? s.forecastRevenue < next.lower || s.forecastRevenue > next.upper : false
  return (
    <OverviewBlock
      title="Dự báo tháng sau"
      hint={next ? `Tháng ${fmtMonth(next.period)}` : undefined}
      sources={[q]}
      empty={q.data && !next ? 'Chưa đủ dữ liệu để dự báo.' : null}
      detail={link('/admin/reports/forecast')}
      insight={
        s?.seasonalIndex
          ? `Cùng tháng năm trước bán ${shortMoney(s.lastYearRevenue)}, gấp ${num(s.seasonalIndex)} lần tháng trung bình.`
          : 'Chưa đủ 12 tháng dữ liệu để so với cùng kỳ năm trước.'
      }
      conclusion={
        s?.isPeakMonth
          ? suggest('Cân nhắc chuẩn bị hàng và khuyến mãi cho tháng cao điểm.')
          : watch(outside ? 'hai cách tính (3 tháng gần nhất và cùng kỳ năm trước) đang lệch nhau.' : 'tháng tới không phải tháng cao điểm.')
      }
      actions={[
        { label: 'Xem Khuyến mãi', to: link('/admin/marketing/overview') },
        { label: 'Xem theo mùa', to: link('/admin/catalog/overview#theo-mua') },
      ]}
      notes={['Dự báo = trung bình doanh thu 3 tháng gần nhất, kèm khoảng thấp – cao với độ tin cậy 95%. Đây là ước tính.']}
    >
      {next && q.data && (
        <>
          <TheSoLieu
            title="Doanh thu dự kiến"
            value={shortMoney(next.revenue)}
            moc={last && <MocSo value={changeOf(next.revenue, last.revenue)} label={`so với tháng ${fmtMonth(last.period)}`} neutral />}
            note={`Khoảng ${shortMoney(next.lower)} – ${shortMoney(next.upper)}`}
          />
          <ForecastChart
            format={shortMoney}
            data={[
              ...q.data.history.map((h) => ({ period: fmtMonth(h.period), value: h.revenue })),
              ...q.data.forecast.map((f) => ({ period: fmtMonth(f.period), value: f.revenue, range: [f.revenue - f.lower, f.upper - f.revenue] as [number, number], forecast: true })),
            ]}
          />
          <Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>Cột nhạt là dự báo (tháng này và tháng sau), vạch dọc là khoảng thấp – cao.</Text>
        </>
      )}
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const duty = useDuty().data?.duty
  const money = can('REPORT_REVENUE')
  const forecast = can('REPORT_FORECAST')
  const half = money && forecast ? 12 : 24
  return (
    <div style={{ display: 'grid', gap: token.marginLG, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <DutyBlock />
      <PromotionPlanBlock />
      <Row gutter={[token.margin, token.margin]}>
        {duty === 'ADMIN' && <Col span={24}><StoresBlock /></Col>}
        {duty === 'ACCOUNTANT' && money ? <Col span={24}><CashBlock /></Col> : <Col span={24}><SectionsBlock /></Col>}
        {money && <Col xs={24} xl={half}><BreakEvenBlock /></Col>}
        {forecast && <Col xs={24} xl={half}><ForecastBlock /></Col>}
        <Col xs={24} xl={12}><TodayBlock /></Col>
        <Col xs={24} xl={12}><YesterdayBlock /></Col>
      </Row>
    </div>
  )
}

export default function AdminDashboardPage() {
  return (
    <OverviewFrame subTitle="Việc cần xử lý, tình hình từng mục và đường đi tới mức hòa vốn." showStore={false} periodNote="Kỳ này chỉ đổi doanh thu và các mục Bán hàng, Hàng hóa, Nhân sự; so với khoảng dài bằng nó ngay trước đó.">
      <Body />
    </OverviewFrame>
  )
}
