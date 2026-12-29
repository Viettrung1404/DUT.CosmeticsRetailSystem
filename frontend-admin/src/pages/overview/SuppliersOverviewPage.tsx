import { Col, Row, Typography, theme } from 'antd'
import dayjs from 'dayjs'
import { Link } from 'react-router-dom'
import Table from '../../components/common/DataTable'
import { Flag } from '../../components/common/StatusTag'
import { BarRows } from '../../components/overview/charts'
import { useItemLinks } from '../../components/overview/itemLinks'
import OverviewBlock, { ItemName, RowLink, StatRow, suggest, watch } from '../../components/overview/OverviewBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can, useStores } from '../../components/overview/useStores'
import { TheSoLieu } from '../../components/khung'
import { fmtDate } from '../../lib/format'
import { useOverviewData, useOverviewList } from '../../lib/overviewData'
import { num, percent, shortMoney, storeShort } from '../../lib/overviewFormat'
import { RULES } from '../../lib/overviewRules'
import { reportNow } from '../../lib/reportClock'
import { useOverviewParams } from '../../lib/urlParams'
import type { CashOutflow, ReorderReport, RevenueReport } from './types'

const { Text } = Typography
const DEBT_NOTE = 'Hạn trả được giả định là 30 ngày kể từ ngày nhận hàng, vì đơn mua chưa ghi hạn trả.'

const useCash = (days: number, priority: number) => useOverviewData<CashOutflow>('/admin/reports/cash-outflow', { horizonDays: days }, priority)

export function CashBlock() {
  const { link } = useOverviewParams()
  const q = useCash(30, 0)
  const to = reportNow().subtract(1, 'day')
  const revenue = useOverviewData<RevenueReport>('/admin/reports/revenue', { from: to.subtract(29, 'day').format('YYYY-MM-DD'), to: to.format('YYYY-MM-DD'), compare: 'previous' }, 1)
  const d = q.data
  const income = revenue.data?.totals.netRevenue
  const debt = d?.supplierDebt ? d.supplierDebt.overdue + d.supplierDebt.dueInHorizon : null
  const share = d && income ? (d.totalOutflow / income) * 100 : null
  return (
    <OverviewBlock
      title="Tiền phải chi 30 ngày tới"
      sources={[q]}
      detail={link('/admin/reports/cash-outflow')}
      insight={d && (share === null ? `30 ngày tới phải chi khoảng ${shortMoney(d.totalOutflow)}.` : `Phải chi khoảng ${shortMoney(d.totalOutflow)}, bằng ${percent(share, 0)} doanh thu 30 ngày qua (${shortMoney(income)}).`)}
      conclusion={
        share !== null && share > 100
          ? suggest('Cân nhắc giãn các đơn mua mới: tiền phải chi nhiều hơn doanh thu.')
          : watch('hệ thống chưa biết số dư quỹ, cần đối chiếu với tiền đang có.')
      }
      notes={[DEBT_NOTE, 'Lương là lương cố định của một tháng.']}
    >
      {d && (
        <StatRow>
          <TheSoLieu title="Tổng phải chi" value={shortMoney(d.totalOutflow)} />
          {debt !== null && <TheSoLieu title="Trả nhà cung cấp" value={shortMoney(debt)} />}
          <TheSoLieu title="Lương" value={shortMoney(d.payroll.monthlySalary)} note={`${num(d.payroll.activeEmployees)} người đang làm`} />
          <TheSoLieu title="Hoa hồng chưa chi" value={shortMoney(d.pendingCommission)} />
        </StatRow>
      )}
    </OverviewBlock>
  )
}

function DebtScheduleBlock() {
  const { link } = useOverviewParams()
  const month = useCash(30, 0)
  const week = useCash(7, 1)
  const debt = month.data?.supplierDebt
  const soon = week.data?.supplierDebt?.dueInHorizon ?? 0
  const later = (debt?.dueInHorizon ?? 0) - soon
  if (month.data && !debt) return null
  return (
    <OverviewBlock
      title="Lịch trả nhà cung cấp"
      sources={[month, week]}
      empty={debt && debt.balance === 0 ? 'Không còn nợ nhà cung cấp nào.' : null}
      insight={debt && (debt.overdue > 0 ? `${num(debt.overdueSuppliers)} nhà cung cấp đang có khoản quá hạn.` : soon > later ? 'Phần lớn tiền nợ rơi vào 7 ngày tới.' : `Trong 7 ngày tới cần ${shortMoney(soon)}, phần còn lại trả sau.`)}
      conclusion={debt && debt.overdue > 0 ? suggest('Cân nhắc trả khoản quá hạn trước.') : watch('không có khoản nào quá hạn.')}
      actions={[{ label: 'Mở công nợ', to: link('/admin/supplier-payments') }]}
      notes={[DEBT_NOTE]}
    >
      {debt && (
        <BarRows
          labelWidth={140}
          format={shortMoney}
          data={[
            { name: 'Đã quá hạn', value: debt.overdue },
            { name: 'Trong 7 ngày', value: soon },
            { name: 'Từ ngày 8 đến 30', value: later },
          ]}
        />
      )}
    </OverviewBlock>
  )
}

function DebtBySupplierBlock() {
  const { link } = useOverviewParams()
  const q = useCash(30, 0)
  const debt = q.data?.supplierDebt
  const list = debt?.suppliers.slice(0, 5) ?? []
  const top = list[0]
  if (q.data && !debt) return null
  return (
    <OverviewBlock
      title="Nợ theo nhà cung cấp"
      sources={[q]}
      empty={debt && list.length === 0 ? 'Không còn nợ nhà cung cấp nào.' : null}
      insight={top && debt && `${top.supplierName} chiếm ${percent((top.balance / debt.balance) * 100, 0)} tổng nợ${top.nextDueDay ? `, hạn gần nhất ${fmtDate(top.nextDueDay)}` : ''}.`}
      conclusion={watch('chuẩn bị tiền theo hạn gần nhất của từng nơi.')}
      actions={[{ label: 'Mở công nợ', to: link('/admin/supplier-payments') }]}
    >
      <Table
        noIndex
        size="small"
        rowKey="supplierId"
        pagination={false}
        dataSource={list}
        columns={[
          { title: 'Nhà cung cấp', render: (_, s) => s.supplierName },
          { title: 'Đang nợ', align: 'right', render: (_, s) => shortMoney(s.balance) },
          { title: 'Quá hạn', align: 'right', render: (_, s) => (s.overdue > 0 ? <Flag tone="danger">{shortMoney(s.overdue)}</Flag> : '—') },
          { title: 'Hạn gần nhất', align: 'right', render: (_, s) => fmtDate(s.nextDueDay) },
        ]}
      />
    </OverviewBlock>
  )
}

interface PurchaseOrder {
  id: string
  poNumber: string
  supplierName: string
  status: string
  expectedDate: string | null
  items: { productVariantId: string; quantityOrdered: number; quantityReceived: number }[]
}
const OPEN_STATUSES = ['SENT', 'CONFIRMED', 'PARTIALLY_RECEIVED']
const seesOrders = () => can('PO_CREATE', 'PO_APPROVE', 'PO_RECEIVE', 'SUPPLIER_VIEW')

function useOpenOrders() {
  const allowed = seesOrders()
  const q = useOverviewList<{ data: PurchaseOrder[] }>(allowed ? OPEN_STATUSES.map((status) => ({ url: '/admin/purchase-orders', params: { status, limit: 100 } })) : [], 2)
  const orders = q.data.flatMap((p) => p?.data ?? [])
  const incoming = new Map<string, number>()
  orders.forEach((o) => o.items.forEach((i) => incoming.set(i.productVariantId, (incoming.get(i.productVariantId) ?? 0) + Math.max(0, i.quantityOrdered - i.quantityReceived))))
  return { q, orders, incoming, known: allowed && !q.loading && !q.error }
}

function ReorderBlock() {
  const { variantId, sku, name, link, patch } = useOverviewParams()
  const links = useItemLinks()
  const { warehouse, retail, ready } = useStores()
  const open = useOpenOrders()
  const own = !warehouse && retail.length === 1 ? retail[0] : undefined
  const place = warehouse ?? own
  const q = useOverviewData<ReorderReport>(ready && place ? '/admin/reports/reorder-points' : null, { storeId: place?.id, onlyReached: true, limit: 500 }, 1)
  const wide = useOverviewData<ReorderReport>(variantId && place ? '/admin/reports/reorder-points' : null, { storeId: place?.id, limit: 500 }, 1)
  const source = variantId ? wide : q
  const rows = (source.data?.items ?? [])
    .filter((i) => !variantId || i.productVariantId === variantId)
    .map((i) => {
      const coming = i.incomingQty ?? (open.known ? open.incoming.get(i.productVariantId) ?? 0 : null)
      return { ...i, coming, covered: coming !== null && coming > 0 && i.onHand + coming > i.reorderPoint }
    })
  const act = rows.filter((r) => r.belowReorderPoint && !r.slowMover && !r.covered && (warehouse || r.dailyRate * RULES.coverageWindowDays >= RULES.shortageMinUnits - 0.5))
  const top = act[0] ?? rows[0]
  const wanted = variantId ? { productVariantId: variantId, sku: sku ?? '', productName: name ?? sku ?? 'Mặt hàng' } : null
  const assumed = rows.some((r) => r.leadTimeSource === 'G2')
  if (ready && !place) return null
  return (
    <OverviewBlock
      id="dat-lai"
      title={warehouse ? 'Kho tổng cần đặt lại' : `Mã ${storeShort(own?.name)} cần xin thêm hàng`}
      hint={!variantId && rows.length > 10 ? `10 trong ${num(rows.length)} mã` : undefined}
      sources={ready ? [source] : [{ data: undefined, loading: true, reload: () => undefined }]}
      skeletonRows={8}
      detail={link('/admin/reports/stock-coverage')}
      insight={
        variantId && rows.length === 0
          ? `${wanted?.productName}: kho tổng không ghi nhận xuất hàng trong 28 ngày nên chưa tính được mức cần đặt lại.`
          : top
            ? `${top.productName}: nên đặt lại khi còn ${num(top.reorderPoint)}, hiện còn ${num(top.onHand)}${top.covered ? `, đang về ${num(top.coming)}` : ''}.`
            : `Không mã nào xuống dưới mức cần đặt lại, trên ${num(source.data?.totalSelling)} mã đang bán.`
      }
      conclusion={
        act.length > 0
          ? warehouse
            ? suggest(`Cân nhắc đặt thêm ${variantId ? 'mã này' : `${act.length} mã`}.`)
            : suggest('Cân nhắc gửi yêu cầu chuyển kho; việc đặt nhà cung cấp do kho tổng làm.')
          : watch(
              rows.some((r) => r.covered)
                ? 'hàng đang trên đường về, chờ nhận trước khi đặt thêm.'
                : own && rows.length > 0
                  ? `các mã này bán dưới ${RULES.shortageMinUnits} sản phẩm trong 28 ngày, chưa đủ để đề xuất.`
                  : 'chưa có mã nào cần đặt.',
            )
      }
      actions={[
        wanted && warehouse && { label: 'Tạo đơn mua mã này', to: links.purchase({ ...wanted, supplierId: rows[0]?.supplierId }, warehouse.id) },
        wanted && { label: 'Quay lại tồn kho mã này', to: links.stock(wanted) },
      ]}
      notes={[
        'Mức cần đặt lại = số xuất mỗi ngày × số ngày chờ hàng + 3 ngày dự phòng.',
        assumed && 'Có mã chưa từng nhập hàng nên số ngày chờ là giả định 7 ngày.',
        open.known || rows.some((r) => r.incomingQty !== undefined) ? 'Cột “Đang về” cộng hàng của các đơn mua đã gửi mà chưa nhận đủ.' : 'Chưa trừ hàng đang trên đường về: xem đơn mua đang mở trước khi đặt.',
      ]}
    >
      {rows.length > 0 && (
        <Table
          size="small"
          rowKey={(r) => `${r.storeId}-${r.productVariantId}`}
          pagination={false}
          scroll={{ x: 900 }}
          dataSource={rows.slice(0, 10)}
          columns={[
            { title: 'Mặt hàng', render: (_, r) => <ItemName name={r.productName} sku={r.sku} width={270} /> },
            ...(rows.some((r) => r.supplierName) ? [{ title: 'Nhà cung cấp', width: 230, render: (_: unknown, r: { supplierName?: string | null }) => <ItemName name={r.supplierName ?? '—'} width={215} /> }] : []),
            { title: 'Tồn', align: 'right', width: 60, render: (_, r) => num(r.onHand) },
            { title: 'Mức đặt lại', align: 'right', width: 95, render: (_, r) => num(r.reorderPoint) },
            { title: 'Đang về', align: 'right', width: 80, render: (_, r) => (r.coming === null ? '—' : num(r.coming)) },
            { title: 'Chờ hàng', align: 'right', width: 90, render: (_, r) => `${num(r.leadTimeDays)} ngày` },
            {
              title: '',
              width: 130,
              render: (_, r) =>
                r.covered ? (
                  <Text type="secondary">Chờ hàng về</Text>
                ) : r.slowMover ? (
                  <Text type="secondary">Bán chậm</Text>
                ) : !r.belowReorderPoint ? (
                  <Text type="secondary">Còn đủ</Text>
                ) : warehouse ? (
                  <RowLink to={links.purchase(r, warehouse.id)}>Đặt thêm</RowLink>
                ) : (
                  <RowLink to={links.transfer(r, r.storeId)}>Xin chuyển kho</RowLink>
                ),
            },
          ]}
        />
      )}
      {variantId && <a onClick={() => patch({ variantId: undefined, sku: undefined, name: undefined })}>Xem tất cả mã cần đặt lại</a>}
    </OverviewBlock>
  )
}

function OpenOrdersBlock() {
  const { variantId, link } = useOverviewParams()
  const { q, orders } = useOpenOrders()
  const today = reportNow().startOf('day')
  const rows = orders
    .filter((o) => !variantId || o.items.some((i) => i.productVariantId === variantId))
    .map((o) => ({ ...o, late: o.expectedDate ? today.diff(dayjs(o.expectedDate).startOf('day'), 'day') : null, waiting: o.items.reduce((n, i) => n + Math.max(0, i.quantityOrdered - i.quantityReceived), 0) }))
    .sort((a, b) => (b.late ?? -999) - (a.late ?? -999))
  const late = rows.filter((r) => (r.late ?? 0) > 0)
  return (
    <OverviewBlock
      title="Đơn mua chờ hàng về"
      hint={variantId ? 'có mặt hàng đang xem' : undefined}
      sources={[{ ...q, data: q.loading || q.error ? undefined : q.data }]}
      empty={rows.length === 0 ? (variantId ? 'Chưa có đơn mua nào đang mở cho mặt hàng này.' : 'Không có đơn mua nào đang chờ hàng.') : null}
      insight={late.length > 0 ? `${late.length} trong ${rows.length} đơn đã trễ ngày hẹn, lâu nhất ${num(late[0].late)} ngày.` : `${rows.length} đơn đang chờ, chưa đơn nào trễ hẹn.`}
      conclusion={watch('xem các đơn này trước khi đặt thêm.')}
      actions={[{ label: 'Mở đơn mua', to: link('/admin/purchase-orders', { from: undefined, to: undefined, storeId: undefined }) }]}
    >
      <Table
        noIndex
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={rows.slice(0, 6)}
        columns={[
          { title: 'Số đơn', render: (_, o) => <Link to={link('/admin/purchase-orders', { from: undefined, to: undefined, storeId: undefined, search: o.poNumber })}>{o.poNumber}</Link> },
          { title: 'Nhà cung cấp', render: (_, o) => <ItemName name={o.supplierName} width={280} /> },
          { title: 'Còn chờ', align: 'right', render: (_, o) => `${num(o.waiting)} sản phẩm` },
          { title: 'Hẹn giao', align: 'right', render: (_, o) => ((o.late ?? 0) > 0 ? <Flag tone="danger">Trễ {num(o.late)} ngày</Flag> : fmtDate(o.expectedDate)) },
        ]}
      />
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const { variantId } = useOverviewParams()
  const money = can('REPORT_REVENUE')
  const stock = can('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  const orders = seesOrders()
  return (
    <Row gutter={[token.margin, token.margin]}>
      {stock && variantId && <Col span={24}><ReorderBlock /></Col>}
      {money && <Col span={24}><CashBlock /></Col>}
      {money && <Col xs={24} xl={12}><DebtScheduleBlock /></Col>}
      {money && <Col xs={24} xl={12}><DebtBySupplierBlock /></Col>}
      {stock && !variantId && <Col span={24}><ReorderBlock /></Col>}
      {orders && <Col span={24}><OpenOrdersBlock /></Col>}
    </Row>
  )
}

export default function SuppliersOverviewPage() {
  return (
    <OverviewFrame subTitle="Sắp phải trả bao nhiêu, cho ai, mã nào cần đặt lại và đơn nào hàng chưa về." showPeriod={false} showStore={false}>
      <Body />
    </OverviewFrame>
  )
}
