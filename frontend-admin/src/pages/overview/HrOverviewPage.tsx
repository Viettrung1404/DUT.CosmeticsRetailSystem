import { Col, Row, Typography, theme } from 'antd'
import Table from '../../components/common/DataTable'
import { BarRows, HourHeatmap } from '../../components/overview/charts'
import OverviewBlock, { StatRow } from '../../components/overview/OverviewBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can, useStores } from '../../components/overview/useStores'
import { GhiChuThongTin, MocSo, TheSoLieu } from '../../components/khung'
import { useOverviewData, useOverviewList } from '../../lib/overviewData'
import { changeOf, num, percent, shortMoney, storeShort } from '../../lib/overviewFormat'
import { useOverviewParams } from '../../lib/urlParams'
import type { BreakEvenReport, HrReport, StaffKpi, TrendsReport } from './types'

const { Text } = Typography
const marksOf = (r?: HrReport) => (r ? r.attendance.present + r.attendance.late + r.attendance.absent : 0)

function HeadcountBlock() {
  const { period, storeId, link } = useOverviewParams()
  const q = useOverviewData<HrReport>('/admin/reports/hr', { ...period, storeId }, 0)
  const d = q.data
  const places = [...(d?.byStore ?? [])].sort((a, b) => b.count - a.count)
  const top = places[0]
  const low = places[places.length - 1]
  return (
    <OverviewBlock
      title="Quân số"
      sources={[q]}
      empty={d && d.totalEmployees === 0 ? 'Chưa có hồ sơ nhân viên nào.' : null}
      detail={link('/admin/reports/hr')}
      insight={top && low && places.length > 1 && (top.count === low.count ? `Mỗi nơi đều có ${top.count} người.` : `${storeShort(top.name)} đông nhất với ${top.count} người, ${storeShort(low.name)} ít nhất với ${low.count} người.`)}
      actions={[{ label: 'Mở nhân viên', to: link('/admin/employees') }]}
    >
      {d && (
        <>
          <StatRow>
            <TheSoLieu title="Đang làm việc" value={num(d.activeEmployees)} />
            <TheSoLieu title="Tạm nghỉ" value={num(d.onLeaveEmployees)} />
          </StatRow>
          {places.length > 1 && <BarRows labelWidth={150} format={(v) => `${num(v)} người`} data={places.map((p) => ({ name: storeShort(p.name), value: p.count }))} />}
        </>
      )}
    </OverviewBlock>
  )
}

function AttendanceBlock() {
  const { period, previous, storeId, link } = useOverviewParams()
  const now = useOverviewData<HrReport>('/admin/reports/hr', { ...period, storeId }, 0)
  const before = useOverviewData<HrReport>('/admin/reports/hr', { ...previous, storeId }, 2)
  const a = now.data?.attendance
  const b = marksOf(before.data) > 0 ? before.data?.attendance : undefined
  return (
    <OverviewBlock
      title="Chuyên cần"
      hint="tính trên cả đội"
      sources={[now]}
      empty={now.data && marksOf(now.data) === 0 ? 'Kỳ này chưa có dữ liệu chấm công.' : null}
      insight={a && `Đi muộn ${percent(a.lateRatePercent)} số lượt${b ? `, kỳ trước ${percent(b.lateRatePercent)}` : ''}.`}
      actions={[{ label: 'Mở chấm công', to: link('/admin/attendance') }]}
    >
      {a && (
        <StatRow>
          <TheSoLieu title="Tỷ lệ đi muộn" value={percent(a.lateRatePercent)} moc={<MocSo neutral value={b ? Math.round((a.lateRatePercent - b.lateRatePercent) * 10) / 10 : null} label="so với kỳ trước" unit="điểm %" />} />
          <TheSoLieu title="Lượt vắng" value={num(a.absent)} moc={<MocSo neutral value={b ? changeOf(a.absent, b.absent) : null} label="so với kỳ trước" />} />
        </StatRow>
      )}
    </OverviewBlock>
  )
}

function useStaff() {
  const { period, storeId } = useOverviewParams()
  const { retail } = useStores()
  const targets = storeId ? retail.filter((s) => s.id === storeId) : retail
  const q = useOverviewList<StaffKpi>(targets.map((s) => ({ url: '/admin/reports/staff-kpi', params: { ...period, storeId: s.id } })), 1)
  const stores = targets.map((s, i) => ({ store: s, rows: q.data[i]?.rows ?? [] })).filter((s) => s.rows.length > 0)
  return { source: { ...q, data: q.loading || q.error || targets.length === 0 ? undefined : q.data }, stores }
}

function StaffSalesBlock() {
  const { link } = useOverviewParams()
  const { source, stores } = useStaff()
  const rows = stores
    .flatMap((s) => {
      const orders = s.rows.reduce((n, r) => n + r.orders, 0)
      const average = orders ? s.rows.reduce((n, r) => n + r.averageOrderValue * r.orders, 0) / orders : 0
      return s.rows.map((r) => ({ ...r, store: s.store, average }))
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'))
  const averages = stores.map((s) => {
    const row = rows.find((r) => r.store.id === s.store.id)!
    return `${storeShort(s.store.name)} ${shortMoney(row.average)}`
  })
  return (
    <OverviewBlock
      title="Doanh số đội bán hàng"
      hint="đơn tại quầy, xếp theo tên"
      sources={[source]}
      empty={rows.length === 0 ? 'Kỳ này chưa có đơn nào gắn với nhân viên bán hàng.' : null}
      detail={link('/admin/reports/staff-kpi')}
      insight={`Giá trị trung bình mỗi đơn tại quầy: ${averages.join(', ')}. Khác nhau có thể do vị trí và khung giờ trực.`}
      notes={['Mốc so là trung bình của chính cửa hàng nơi người đó bán. Đơn không gắn nhân viên không nằm trong bảng.']}
    >
      <Table
        noIndex
        size="small"
        rowKey={(r) => `${r.store.id}-${r.employeeId}`}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        dataSource={rows}
        columns={[
          { title: 'Nhân viên', render: (_, r) => r.fullName },
          { title: 'Cửa hàng', render: (_, r) => storeShort(r.store.name) },
          { title: 'Số đơn', align: 'right', render: (_, r) => num(r.orders) },
          { title: 'Doanh thu thuần', align: 'right', render: (_, r) => shortMoney(r.netRevenue) },
          { title: 'Trung bình mỗi đơn', align: 'right', render: (_, r) => shortMoney(r.averageOrderValue) },
          { title: 'Trung bình cửa hàng', align: 'right', render: (_, r) => <Text type="secondary">{shortMoney(r.average)}</Text> },
        ]}
      />
    </OverviewBlock>
  )
}

const DAYS = ['thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy', 'Chủ nhật']

function BusyHoursBlock() {
  const { period, storeId, link } = useOverviewParams()
  const q = useOverviewData<TrendsReport>('/admin/reports/trends', { ...period, storeId, compare: 'previous' }, 2)
  const cells = q.data?.heatmap ?? []
  const bands = new Map<string, { weekday: number; start: number; orders: number }>()
  cells.forEach((c) => {
    const start = Math.floor(c.hour / 2) * 2
    const key = `${c.weekday}-${start}`
    bands.set(key, { weekday: c.weekday, start, orders: (bands.get(key)?.orders ?? 0) + c.orders })
  })
  const total = cells.reduce((n, c) => n + c.orders, 0)
  const top = [...bands.values()].sort((a, b) => b.orders - a.orders)[0]
  const open = [...bands.values()].filter((b) => b.orders > 0).length
  return (
    <OverviewBlock
      title="Khung giờ đông khách"
      hint="số đơn theo thứ và giờ, cả kỳ"
      sources={[q]}
      empty={q.data && total === 0 ? 'Chưa có đơn nào trong kỳ.' : null}
      insight={top && `Đông nhất là ${DAYS[top.weekday]} khung ${top.start} – ${top.start + 2}h với ${num(top.orders)} đơn, gấp ${num(top.orders / (total / open))} lần trung bình các khung có đơn.`}
      actions={[{ label: 'Mở ca làm việc', to: link('/admin/shifts') }]}
      notes={['Gồm cả đơn online đã hoàn tất, nên có đơn ngoài giờ mở cửa.']}
    >
      <HourHeatmap cells={cells} />
    </OverviewBlock>
  )
}

function CommissionBlock() {
  const { link } = useOverviewParams()
  const { source, stores } = useStaff()
  const config = useOverviewData<BreakEvenReport>(can('REPORT_REVENUE') ? '/admin/reports/break-even' : null, undefined, 5)
  const rows = stores.flatMap((s) => s.rows)
  const commission = rows.reduce((n, r) => n + r.commission, 0)
  const revenue = rows.reduce((n, r) => n + r.netRevenue, 0)
  const rate = revenue ? (commission / revenue) * 100 : null
  const target = config.data ? config.data.config.commissionRate * 100 : null
  return (
    <OverviewBlock
      title="Hoa hồng trong kỳ"
      sources={[source]}
      empty={rows.length === 0 ? 'Kỳ này chưa phát sinh hoa hồng.' : null}
      insight={rate !== null && `Hoa hồng bằng ${percent(rate)} doanh thu của đội bán hàng${target === null ? '' : `, mức cài đặt là ${percent(target)}`}.`}
      actions={[{ label: 'Mở hoa hồng', to: link('/admin/commissions') }]}
    >
      <StatRow>
        <TheSoLieu title="Tổng hoa hồng" value={shortMoney(commission)} />
        <TheSoLieu title="Tỷ lệ trên doanh thu" value={percent(rate)} note={target === null ? undefined : `Mức cài đặt ${percent(target)}`} />
      </StatRow>
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const people = can('EMPLOYEE_VIEW')
  const kpi = can('REPORT_STAFF_PERF')
  const trends = can('REPORT_VIEW_BASIC', 'REPORT_FORECAST')
  return (
    <>
      <div style={{ marginBottom: token.margin }}>
        <GhiChuThongTin>Trang này chỉ cung cấp thông tin, không đề xuất về nhân sự.</GhiChuThongTin>
      </div>
      <Row gutter={[token.margin, token.margin]}>
        {people && <Col xs={24} xl={12}><HeadcountBlock /></Col>}
        {people && <Col xs={24} xl={12}><AttendanceBlock /></Col>}
        {kpi && <Col span={24}><StaffSalesBlock /></Col>}
        {trends && <Col xs={24} xl={kpi ? 14 : 24}><BusyHoursBlock /></Col>}
        {kpi && <Col xs={24} xl={trends ? 10 : 24}><CommissionBlock /></Col>}
      </Row>
    </>
  )
}

export default function HrOverviewPage() {
  return (
    <OverviewFrame subTitle="Có bao nhiêu người, chuyên cần ra sao, doanh số và hoa hồng của đội bán hàng.">
      <Body />
    </OverviewFrame>
  )
}
