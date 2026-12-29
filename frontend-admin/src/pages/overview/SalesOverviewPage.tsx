import { Col, Row, Typography, theme } from 'antd'
import Table from '../../components/common/DataTable'
import { BarRows, ColumnChart, PairRows } from '../../components/overview/charts'
import OverviewBlock, { RowLink, StatRow, suggest, watch } from '../../components/overview/OverviewBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can, useStores } from '../../components/overview/useStores'
import { MocSo, TheSoLieu } from '../../components/khung'
import { fmtDate } from '../../lib/format'
import { useOverviewData, useOverviewList } from '../../lib/overviewData'
import { num, percent, shortMoney, signed, storeShort } from '../../lib/overviewFormat'
import { RULES } from '../../lib/overviewRules'
import { useOverviewParams } from '../../lib/urlParams'
import type { RevenueReport, TrendsReport } from './types'

const { Text } = Typography
const REVENUE = '/admin/reports/revenue'

function useRevenue(compare: 'previous' | 'last_year', priority: number) {
  const { period, storeId } = useOverviewParams()
  return useOverviewData<RevenueReport>(REVENUE, { ...period, storeId, compare }, priority)
}

const enoughOrders = (r?: RevenueReport) => Boolean(r?.comparison) && Math.min(r!.totals.orders, r!.comparison!.totals.orders) >= RULES.minOrdersPerPeriod
const isDown = (r?: RevenueReport) => (r?.comparison?.change.netRevenue ?? 0) <= -RULES.revenueShiftPercent

// Giảm rõ ở cả hai mốc mới coi là vấn đề; một mốc có thể chỉ do mùa
function useDrop() {
  const previous = useRevenue('previous', 0)
  const lastYear = useRevenue('last_year', 1)
  const both = isDown(previous.data) && isDown(lastYear.data) && enoughOrders(previous.data)
  const b = previous.data?.comparison?.breakdown
  return { previous, lastYear, both, byOrders: b ? Math.abs(b.byOrders) >= Math.abs(b.byAverageOrderValue) : true }
}

function ResultBlock() {
  const { link } = useOverviewParams()
  const q = useRevenue('previous', 0)
  const d = q.data
  const c = d?.comparison
  const label = c ? `so với ${fmtDate(c.from).slice(0, 5)} – ${fmtDate(c.to).slice(0, 5)}` : 'kỳ trước'
  return (
    <OverviewBlock title="Kết quả kỳ này" sources={[q]} detail={link('/admin/reports/revenue')} empty={d && d.totals.orders === 0 ? 'Không có đơn hoàn tất nào trong kỳ này.' : null}>
      {d && (
        <>
          <StatRow min={170}>
            <TheSoLieu title="Doanh thu thuần" value={shortMoney(d.totals.netRevenue)} moc={<MocSo value={c?.change.netRevenue} label={label} />} />
            <TheSoLieu title="Số đơn" value={num(d.totals.orders)} moc={<MocSo value={c?.change.orders} label={label} />} />
            <TheSoLieu title="Giá trị trung bình đơn" value={shortMoney(d.totals.averageOrderValue)} moc={<MocSo value={c?.change.averageOrderValue} label={label} />} note="Chưa trừ hàng khách trả lại" />
            <TheSoLieu title="Tỷ lệ hủy" value={percent(d.totals.cancelRate)} moc={<MocSo value={c ? Math.round((d.totals.cancelRate - c.totals.cancelRate) * 10) / 10 : null} label={label} inverse unit="điểm %" />} />
          </StatRow>
          <ColumnChart
            height={190}
            x="day"
            format={shortMoney}
            series={[{ key: 'value', label: 'Doanh thu thuần' }]}
            data={d.rows.map((r) => ({ day: fmtDate(r.period).slice(0, 5), value: r.netRevenue }))}
          />
          <Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>Doanh thu thuần theo ngày.</Text>
        </>
      )}
    </OverviewBlock>
  )
}

function WhyBlock() {
  const { link } = useOverviewParams()
  const { previous, lastYear, both, byOrders } = useDrop()
  const c = previous.data?.comparison
  const ly = lastYear.data?.comparison?.change.netRevenue
  const change = c?.change.netRevenue
  const conclusion = !c
    ? null
    : both
      ? byOrders
        ? suggest('Cân nhắc khuyến mãi kéo khách: doanh thu giảm ở cả hai mốc, chủ yếu vì ít đơn hơn.')
        : suggest('Cân nhắc bán kèm: khách vẫn mua nhưng mỗi đơn nhỏ hơn.')
      : !enoughOrders(previous.data)
        ? watch(`một trong hai kỳ dưới ${RULES.minOrdersPerPeriod} đơn, chưa đủ để kết luận.`)
        : isDown(previous.data)
          ? watch(ly === null || ly === undefined ? 'chưa có số cùng kỳ năm trước để đối chiếu.' : 'chỉ giảm so với kỳ trước, có thể do mùa.')
          : watch('doanh thu không giảm đáng kể, chưa cần hành động.')
  return (
    <OverviewBlock
      title="Vì sao tăng, giảm"
      hint="so với kỳ trước"
      sources={[previous]}
      empty={previous.data && !c?.breakdown ? 'Chưa có kỳ trước để so.' : null}
      insight={
        c && (
          <>
            Doanh thu {signed(change)}: số đơn {signed(c.change.orders)}, giá trị mỗi đơn {signed(c.change.averageOrderValue)}.
            {ly !== null && ly !== undefined && <> So với cùng kỳ năm trước: {signed(ly)}.</>}
          </>
        )
      }
      conclusion={conclusion}
      actions={[
        both && byOrders && { label: 'Xem Khuyến mãi', to: link('/admin/marketing/overview') },
        both && !byOrders && { label: 'Xem cặp hay mua cùng', to: link('/admin/catalog/overview#mua-cung') },
      ]}
      notes={['Phần do số đơn = chênh lệch số đơn × giá trị đơn kỳ trước. Phần do giá trị đơn = chênh lệch giá trị đơn × số đơn kỳ này.']}
    >
      {c?.breakdown && (
        <BarRows
          diverging
          labelWidth={140}
          format={(v) => (v > 0 ? `+${shortMoney(v)}` : shortMoney(v))}
          data={[
            { name: 'Do số đơn', value: c.breakdown.byOrders },
            { name: 'Do giá trị mỗi đơn', value: c.breakdown.byAverageOrderValue },
          ]}
        />
      )}
    </OverviewBlock>
  )
}

function ProfitBlock() {
  const { link } = useOverviewParams()
  const q = useRevenue('previous', 0)
  const d = q.data
  const c = d?.comparison
  const margin = d?.totals.grossMargin
  const before = c?.totals.grossMargin
  const points = margin !== undefined && before !== undefined ? (margin - before) * 100 : null
  const squeeze = (c?.change.netRevenue ?? 0) > 0 && (c?.change.grossProfit ?? 0) < 0
  return (
    <OverviewBlock
      title="Lãi gộp"
      hint="so với kỳ trước"
      sources={[q]}
      empty={d && d.totals.grossProfit === undefined ? 'Chưa đủ dữ liệu giá vốn.' : null}
      insight={
        points !== null && c && `Doanh thu ${signed(c.change.netRevenue)}, lãi gộp ${signed(c.change.grossProfit)}: cứ 100đ bán ra còn lãi ${num(margin! * 100)}đ, kỳ trước ${num(before! * 100)}đ.`
      }
      conclusion={
        squeeze
          ? suggest('Cân nhắc xem lại mức giảm giá: bán nhiều hơn mà lãi ít hơn.')
          : watch(points !== null && points < -1 ? 'biên lãi giảm nhưng tổng lãi gộp chưa giảm, xem các món lãi thấp.' : 'biên lãi giữ ổn.')
      }
      actions={[
        squeeze && { label: 'Xem Khuyến mãi', to: link('/admin/marketing/overview') },
        { label: 'Xem món bán nhiều, lãi ít', to: link('/admin/catalog/overview#lai-it') },
      ]}
      notes={['Lãi gộp = doanh thu thuần − giá vốn chốt lúc bán. Chưa trừ lương, mặt bằng, hoa hồng.']}
    >
      {d?.totals.grossProfit !== undefined && (
        <StatRow>
          <TheSoLieu title="Lãi gộp" value={shortMoney(d.totals.grossProfit)} moc={<MocSo value={c?.change.grossProfit} label="so với kỳ trước" />} />
          <TheSoLieu title="Biên lãi gộp" value={percent((margin ?? 0) * 100)} moc={<MocSo value={points === null ? null : Math.round(points * 10) / 10} label="so với kỳ trước" unit="điểm %" />} />
        </StatRow>
      )}
    </OverviewBlock>
  )
}

function StoresBlock() {
  const { period, link } = useOverviewParams()
  const { retail } = useStores()
  const chain = useOverviewData<RevenueReport>(REVENUE, { ...period, compare: 'previous' }, 0)
  const q = useOverviewList<RevenueReport>(retail.map((s) => ({ url: REVENUE, params: { ...period, storeId: s.id, compare: 'previous' } })), 3)
  const rows = retail
    .map((s, i) => ({ store: s, report: q.data[i] }))
    .filter((r) => r.report && (r.report.totals.orders > 0 || (r.report.comparison?.totals.orders ?? 0) > 0))
    .map(({ store, report }) => ({ store, report: report!, change: report!.comparison?.change.netRevenue ?? null, breakdown: report!.comparison?.breakdown }))
  const chainDown = isDown(chain.data)
  const weak = rows.filter((r) => isDown(r.report) && enoughOrders(r.report)).sort((a, b) => (a.change ?? 0) - (b.change ?? 0))
  const lowest = [...rows].sort((a, b) => (a.change ?? 0) - (b.change ?? 0))[0]
  const single = !chainDown && weak.length > 0 ? weak[0] : undefined
  return (
    <OverviewBlock
      title="Theo cửa hàng"
      hint="so với kỳ trước"
      sources={[chain, { ...q, data: q.loading ? undefined : q.data }]}
      empty={!q.loading && rows.length === 0 ? 'Chưa cửa hàng nào có đơn trong kỳ.' : null}
      insight={lowest && `${storeShort(lowest.store.name)} thay đổi thấp nhất (${signed(lowest.change)}), toàn chuỗi ${signed(chain.data?.comparison?.change.netRevenue)}.`}
      conclusion={
        single
          ? suggest(`Cân nhắc xem ${storeShort(single.store.name)} có thiếu hàng bán chạy không: chỉ cửa hàng này giảm rõ.`)
          : weak.length > 0
            ? watch('cả chuỗi cùng giảm, xem khối “Vì sao tăng, giảm”.')
            : watch('không cửa hàng nào giảm rõ.')
      }
      actions={[single && { label: `Xem kho ${storeShort(single.store.name)}`, to: link('/admin/inventory/overview', { storeId: single.store.id }) }]}
    >
      <Table
        noIndex
        size="small"
        rowKey={(r) => r.store.id}
        pagination={false}
        dataSource={rows}
        columns={[
          { title: 'Cửa hàng', render: (_, r) => <RowLink to={link('/admin/sales/overview', { storeId: r.store.id })}>{storeShort(r.store.name)}</RowLink> },
          { title: 'Doanh thu', align: 'right', render: (_, r) => shortMoney(r.report.totals.netRevenue) },
          { title: 'Thay đổi', align: 'right', render: (_, r) => signed(r.change) },
          {
            title: 'Chủ yếu do',
            render: (_, r) => (r.breakdown ? (Math.abs(r.breakdown.byOrders) >= Math.abs(r.breakdown.byAverageOrderValue) ? 'Số đơn' : 'Giá trị mỗi đơn') : '—'),
          },
        ]}
      />
    </OverviewBlock>
  )
}

function HoursBlock() {
  const { period, storeId, link } = useOverviewParams()
  const q = useOverviewData<TrendsReport>('/admin/reports/trends', { ...period, storeId, compare: 'previous' }, 3)
  const drop = useDrop()
  const bands = q.data?.comparison?.hourBands ?? []
  const total = bands.reduce((n, b) => n + b.revenue, 0)
  const busiest = [...bands].sort((a, b) => b.revenue - a.revenue)[0]
  const worst = [...bands].filter((b) => b.change < 0).sort((a, b) => a.change - b.change)[0]
  const name = (band: string) => band.replace('–', ' – ')
  const attract = drop.both && drop.byOrders && worst
  return (
    <OverviewBlock
      title="Khung giờ"
      hint="doanh thu, kỳ này và kỳ trước"
      sources={[q]}
      empty={q.data && total === 0 ? 'Chưa có đơn nào để chia theo giờ.' : null}
      detail={link('/admin/reports/trends')}
      insight={
        busiest && (
          <>
            Bán nhiều nhất khung {name(busiest.band)}, chiếm {percent((busiest.revenue / total) * 100, 0)} doanh thu.
            {worst && <> Giảm nhiều nhất là khung {name(worst.band)} ({signed(worst.changePercent, 0)}, tương đương {shortMoney(worst.change)}).</>}
          </>
        )
      }
      conclusion={attract ? suggest(`Cân nhắc đặt khuyến mãi vào khung ${name(worst.band)}.`) : watch('doanh thu chung chưa giảm rõ nên chưa cần khuyến mãi theo giờ.')}
      actions={[attract && { label: 'Xem Khuyến mãi', to: link('/admin/marketing/overview') }]}
    >
      <ColumnChart
        x="band"
        format={shortMoney}
        series={[{ key: 'previousRevenue', label: 'Kỳ trước', compare: true }, { key: 'revenue', label: 'Kỳ này' }]}
        data={bands.map((b) => ({ ...b }))}
      />
    </OverviewBlock>
  )
}

interface Segments {
  totalCustomers: number
  segments: { segment: string; label: string; customers: number; monetary: number }[]
}

function SegmentsBlock() {
  const { storeId, link } = useOverviewParams()
  const q = useOverviewData<Segments>('/admin/customers/segments', { storeId }, 5)
  const list = q.data?.segments ?? []
  const spend = list.reduce((n, s) => n + s.monetary, 0)
  const risk = list.find((s) => s.segment === 'AT_RISK')
  const share = risk && spend ? (risk.monetary / spend) * 100 : 0
  const act = risk && risk.customers >= RULES.segmentMinCustomers && share >= RULES.segmentMinSpendPercent
  return (
    <OverviewBlock
      title="Nhóm khách"
      hint="12 tháng gần nhất"
      sources={[q]}
      empty={q.data && q.data.totalCustomers === 0 ? 'Chưa có khách mua trong 12 tháng.' : null}
      detail={link('/admin/customers/segments')}
      insight={risk && `${num(risk.customers)} khách có nguy cơ rời bỏ, từng chi ${shortMoney(risk.monetary)}, bằng ${percent(share, 0)} tổng chi tiêu.`}
      conclusion={
        act
          ? suggest('Cân nhắc gửi email hoặc mã giảm giá cho nhóm có nguy cơ rời bỏ.')
          : watch(`nhóm có nguy cơ rời bỏ chưa tới ${RULES.segmentMinSpendPercent}% tổng chi tiêu.`)
      }
      actions={[
        act && { label: 'Soạn email', to: link('/admin/marketing/email', { segment: 'AT_RISK' }) },
        { label: 'Xem danh sách khách', to: link('/admin/reports/customers', { segment: 'AT_RISK' }) },
      ]}
      notes={['Khách được chia nhóm theo lần mua gần nhất, số lần mua và số tiền đã chi. Chưa có số kỳ trước để so.']}
    >
      <PairRows
        a="% số khách"
        b="% chi tiêu"
        labelWidth={150}
        format={(v) => percent(v, 0)}
        data={list.map((s) => ({ name: s.label, a: (s.customers / Math.max(1, q.data!.totalCustomers)) * 100, b: spend ? (s.monetary / spend) * 100 : 0 }))}
      />
    </OverviewBlock>
  )
}

interface Repurchase {
  overall: { customers: number; repurchaseRate: number }
  byMembership: { key: string; name: string; customers: number; repurchaseRate: number }[]
  byTier: { key: string; name: string; customers: number; repurchaseRate: number }[]
}

function RepurchaseBlock() {
  const { storeId, link } = useOverviewParams()
  const q = useOverviewData<Repurchase>('/admin/reports/repurchase', { storeId }, 5)
  const d = q.data
  const member = d?.byMembership.find((m) => m.key === 'member')
  const walkIn = d?.byMembership.find((m) => m.key === 'walk_in')
  const enough = member && walkIn && Math.min(member.customers, walkIn.customers) >= RULES.repurchaseMinCustomers
  const act = enough && member.repurchaseRate - walkIn.repurchaseRate >= RULES.repurchaseMinGapPoints
  return (
    <OverviewBlock
      title="Khách mua lại"
      hint="12 tháng gần nhất"
      sources={[q]}
      empty={d && d.overall.customers === 0 ? 'Chưa có khách mua trong 12 tháng.' : null}
      detail={link('/admin/reports/repurchase')}
      insight={member && walkIn && `Thành viên mua lại ${percent(member.repurchaseRate, 0)}, khách quầy ${percent(walkIn.repurchaseRate, 0)}; chênh lệch có thể do khách hay mua mới đăng ký.`}
      conclusion={
        act
          ? suggest('Cân nhắc mời khách quầy đăng ký thành viên, đo lại sau 1 tháng.')
          : watch(enough ? 'hai nhóm chưa chênh nhau nhiều.' : `mỗi nhóm cần ít nhất ${RULES.repurchaseMinCustomers} khách để so.`)
      }
      actions={[{ label: 'Xem khách hàng', to: link('/admin/customers') }]}
      notes={['Tỷ lệ mua lại = khách có từ 2 đơn ÷ khách có từ 1 đơn, tính trong 12 tháng.']}
    >
      {d && (
        <BarRows
          labelWidth={150}
          format={(v) => percent(v, 0)}
          max={100}
          data={[
            { name: 'Tất cả khách', value: d.overall.repurchaseRate, muted: true },
            ...d.byMembership.map((m) => ({ name: m.name, value: m.repurchaseRate })),
            ...d.byTier.map((t) => ({ name: `Hạng ${t.name}`, value: t.repurchaseRate })),
          ]}
        />
      )}
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const { storeId } = useOverviewParams()
  const { retail } = useStores()
  const forecast = can('REPORT_FORECAST')
  const profit = can('REPORT_REVENUE')
  const stores = !storeId && retail.length > 1
  const lone = [profit, stores].filter(Boolean).length === 1
  return (
    <Row gutter={[token.margin, token.margin]}>
      <Col span={24}><ResultBlock /></Col>
      <Col xs={24} xl={12}><WhyBlock /></Col>
      {profit && <Col xs={24} xl={12}><ProfitBlock /></Col>}
      {stores && <Col xs={24} xl={12}><StoresBlock /></Col>}
      <Col xs={24} xl={lone ? 24 : 12}><HoursBlock /></Col>
      {forecast && <Col xs={24} xl={12}><SegmentsBlock /></Col>}
      {forecast && <Col xs={24} xl={12}><RepurchaseBlock /></Col>}
    </Row>
  )
}

export default function SalesOverviewPage() {
  return (
    <OverviewFrame subTitle="Bán tốt lên hay kém đi, vì sao, ở cửa hàng và khung giờ nào.">
      <Body />
    </OverviewFrame>
  )
}
