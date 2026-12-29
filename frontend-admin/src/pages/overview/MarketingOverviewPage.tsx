import { Col, Progress, Row, Typography, theme } from 'antd'
import dayjs from 'dayjs'
import Table from '../../components/common/DataTable'
import { useItemLinks } from '../../components/overview/itemLinks'
import OverviewBlock, { ItemName, RowLink, StatRow, suggest, watch } from '../../components/overview/OverviewBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can } from '../../components/overview/useStores'
import { TheSoLieu } from '../../components/khung'
import { fmtDate, fmtMonth } from '../../lib/format'
import { useOverviewData, useOverviewList } from '../../lib/overviewData'
import { num, percent, shortMoney, storeShort } from '../../lib/overviewFormat'
import { inMonthlyReview, RULES } from '../../lib/overviewRules'
import { reportNow } from '../../lib/reportClock'
import { useOverviewParams } from '../../lib/urlParams'
import type { DeadStockReport, PromotionRow, PromotionStats, SeasonalReport } from './types'

const { Text } = Typography
const SEASON_CAVEAT = 'So với những ngày liền trước đợt, có thể lẫn yếu tố mùa vụ.'

type BatchRow = DeadStockReport['batches'][number] & { places: number }
const usePromotions = () => useOverviewData<{ data: PromotionRow[] }>('/admin/promotions', { limit: 100 }, 0)
const daysOf = (p: PromotionRow) => Math.max(1, Math.round(dayjs(p.endDate).diff(dayjs(p.startDate), 'hour') / 24))

function RunningBlock() {
  const { link } = useOverviewParams()
  const q = usePromotions()
  const now = reportNow()
  const rows = (q.data?.data ?? [])
    .filter((p) => p.isActive && !dayjs(p.startDate).isAfter(now) && !dayjs(p.endDate).isBefore(now))
    .map((p) => ({ ...p, left: dayjs(p.endDate).startOf('day').diff(now.startOf('day'), 'day'), ran: now.diff(dayjs(p.startDate), 'day') }))
    .sort((a, b) => a.left - b.left)
  const ending = rows.filter((r) => r.left <= 3).length
  const young = rows.filter((r) => r.ran < RULES.promoMinDays).length
  const next = (q.data?.data ?? []).filter((p) => p.isActive && dayjs(p.startDate).isAfter(now)).sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  return (
    <OverviewBlock
      title="Đợt đang chạy"
      sources={[q]}
      insight={
        rows.length > 0
          ? `${rows.length} đợt đang chạy${ending > 0 ? `, ${ending} đợt kết thúc trong 3 ngày tới` : ''}.`
          : next
            ? `Chưa có đợt nào đang chạy; đợt kế tiếp là ${next.name}, bắt đầu ${fmtDate(next.startDate)}.`
            : 'Không có đợt nào đang chạy và chưa lên lịch đợt kế tiếp.'
      }
      conclusion={watch(young > 0 ? `${young} đợt chưa chạy đủ ${RULES.promoMinDays} ngày nên chưa kết luận.` : 'xem kết quả sau khi đợt kết thúc.')}
      actions={[{ label: 'Mở Khuyến mãi', to: link('/admin/promotions') }]}
    >
      {rows.length > 0 && (
        <Table
          noIndex
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={rows.slice(0, 5)}
          columns={[
            { title: 'Đợt', render: (_, p) => <ItemName name={p.name} width={260} /> },
            { title: 'Kết thúc', align: 'right', render: (_, p) => fmtDate(p.endDate) },
            { title: 'Còn lại', align: 'right', render: (_, p) => (p.left <= 0 ? 'Hôm nay' : `${p.left} ngày`) },
          ]}
        />
      )}
    </OverviewBlock>
  )
}

function ResultsBlock() {
  const { link } = useOverviewParams()
  const list = usePromotions()
  const now = reportNow()
  const ended = (list.data?.data ?? []).filter((p) => dayjs(p.endDate).isBefore(now)).sort((a, b) => b.endDate.localeCompare(a.endDate)).slice(0, 4)
  const stats = useOverviewList<PromotionStats>(ended.map((p) => ({ url: `/admin/promotions/${p.id}/stats` })), 2)
  const rows = ended.flatMap((p, i) => {
    const s = stats.data[i]
    if (!s || s.incrementalGrossProfit === undefined) return []
    const days = s.period?.days ?? daysOf(p)
    return [{ ...s, id: p.id, days, gain: s.incrementalGrossProfit, enough: days >= RULES.promoMinDays && s.orderCount >= RULES.promoMinOrders }]
  })
  const latest = rows[0]
  const judged = rows.find((r) => r.enough)
  const outcome = (gain: number) => (gain > 0 ? `tăng thêm ${shortMoney(gain)}` : `giảm ${shortMoney(Math.abs(gain))}`)
  return (
    <OverviewBlock
      title="Kết quả các đợt gần nhất"
      hint="so với cùng số ngày liền trước"
      sources={[list, { ...stats, data: stats.loading || (stats.error && rows.length === 0) ? undefined : stats.data }]}
      empty={list.data && ended.length === 0 ? 'Chưa có đợt khuyến mãi nào kết thúc.' : rows.length === 0 ? 'Chưa đủ dữ liệu lãi gộp để đánh giá.' : null}
      insight={latest && `${latest.name} giảm giá ${shortMoney(latest.discountTotal)}, lãi gộp ${outcome(latest.gain)}. ${SEASON_CAVEAT}`}
      conclusion={
        judged
          ? judged.gain > 0
            ? suggest(`Cân nhắc lặp lại cách làm của “${judged.name}” ở dịp tương tự.`)
            : suggest(`Với kiểu đợt như “${judged.name}”, cân nhắc hạ mức giảm hoặc thu hẹp nhóm hàng.`)
          : watch(`các đợt đều ngắn hơn ${RULES.promoMinDays} ngày hoặc ít đơn, chưa đủ để kết luận lời hay lỗ.`)
      }
      actions={[{ label: 'Mở Khuyến mãi', to: link('/admin/promotions') }]}
      notes={[
        'Lãi gộp thay đổi = lãi gộp trong đợt − lãi gộp cùng số ngày liền trước. Đã trừ tiền giảm giá.',
        'Đơn tại quầy gộp chung tiền giảm của khuyến mãi và mã giảm giá, nên tiền giảm có thể cao hơn thực tế.',
      ]}
    >
      <Table
        noIndex
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={rows}
        columns={[
          { title: 'Đợt', render: (_, r) => <ItemName name={r.name} width={380} /> },
          { title: 'Dài', align: 'right', render: (_, r) => `${num(r.days, 0)} ngày` },
          { title: 'Số đơn', align: 'right', render: (_, r) => num(r.orderCount) },
          { title: 'Đã giảm', align: 'right', render: (_, r) => shortMoney(r.discountTotal) },
          { title: 'Lãi gộp thay đổi', align: 'right', render: (_, r) => <Text type={r.gain < 0 ? 'danger' : undefined}>{r.gain > 0 ? '+' : ''}{shortMoney(r.gain)}</Text> },
        ]}
      />
    </OverviewBlock>
  )
}

interface Clearance {
  configured: boolean
  total: { recoveryPercent: number | null; netRevenue: number; cost: number; units: number; remainingUnits: number; remainingCost: number }
  campaigns: { promotionId: string; name: string; isActive: boolean; period: { from: string; to: string }; recoveryPercent: number | null; units: number; remainingUnits: number }[]
}

function ClearanceBlock() {
  const { token } = theme.useToken()
  const { link } = useOverviewParams()
  const q = useOverviewData<Clearance>('/admin/reports/clearance', undefined, 1)
  const d = q.data
  const t = d?.total
  const today = reportNow()
  const open = d?.campaigns.find((c) => c.isActive && c.remainingUnits > 0 && today.diff(dayjs(c.period.from), 'day') >= RULES.promoMinDays)
  return (
    <OverviewBlock
      title="Thanh lý thu hồi vốn"
      sources={[q]}
      empty={d && (!d.configured || d.campaigns.length === 0) ? 'Chưa đánh dấu đợt khuyến mãi nào là thanh lý.' : null}
      detail={link('/admin/reports/clearance')}
      insight={t && `Bán ${num(t.units)} sản phẩm, thu về ${shortMoney(t.netRevenue)} trên ${shortMoney(t.cost)} giá vốn.`}
      conclusion={
        open
          ? suggest(`Cân nhắc kéo dài hoặc tăng mức giảm cho hàng còn lại của “${open.name}”.`)
          : watch('đợt mới chạy hoặc đã hết hàng, chưa cần đổi.')
      }
      notes={['100% nghĩa là thu lại đủ giá vốn. Thanh lý thường chấp nhận dưới 100% để tránh mất trắng khi hàng hết hạn.']}
    >
      {t && d && (
        <>
          <StatRow>
            <TheSoLieu title="Vốn thu về" value={percent(t.recoveryPercent)} />
            <TheSoLieu title="Hàng còn lại" value={num(t.remainingUnits)} note={`còn giữ ${shortMoney(t.remainingCost)} tiền vốn`} />
          </StatRow>
          <div style={{ display: 'grid', gap: token.marginXS }}>
            {d.campaigns.slice(0, 4).map((c) => (
              <div key={c.promotionId}>
                <Text>{c.name}</Text>
                <Progress percent={Math.min(100, c.recoveryPercent ?? 0)} format={() => percent(c.recoveryPercent, 0)} strokeColor={token.colorInfo} />
              </div>
            ))}
          </div>
        </>
      )}
    </OverviewBlock>
  )
}

function CandidatesBlock() {
  const { storeId, variantId, link } = useOverviewParams()
  const links = useItemLinks()
  const q = useOverviewData<DeadStockReport>('/admin/reports/dead-stock', { storeId, limit: 500 }, 3)
  const review = inMonthlyReview()
  const mine = (v: string) => !variantId || v === variantId
  const batches = (q.data?.batches ?? [])
    .filter((b) => b.urgency === 'GAP' && mine(b.productVariantId))
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry)
    // Khuyến mãi áp dụng cho mặt hàng, nên các lô cùng mặt hàng gom thành một dòng
    .reduce<BatchRow[]>((out, b) => {
      const same = out.find((x) => x.productVariantId === b.productVariantId)
      if (same) Object.assign(same, { quantity: same.quantity + b.quantity, places: same.places + 1, storeName: '' })
      else out.push({ ...b, places: 1 })
      return out
    }, [])
    .map((b) => ({ ...b, key: `b-${b.batchId}-${b.storeId}`, qty: b.quantity, reason: b.daysToExpiry < 0 ? 'Đã hết hạn, phải ngừng bán' : `Còn ${b.daysToExpiry} ngày hạn${b.places > 1 ? `, ở ${b.places} nơi` : ''}`, batch: true }))
  const dead = (q.data?.deadStock ?? [])
    .filter((d) => (d.daysSinceSale ?? 0) >= RULES.deadUrgentDays && mine(d.productVariantId))
    .sort((a, b) => (b.tiedCapital ?? b.onHand) - (a.tiedCapital ?? a.onHand))
    .map((d) => ({ ...d, key: `d-${d.storeId}-${d.productVariantId}`, qty: d.onHand, reason: `${num(d.daysSinceSale)} ngày không bán`, batch: false }))
  const rows = variantId ? [...batches, ...dead] : [...batches.slice(0, 3), ...dead.slice(0, 3)]
  const act = batches.length > 0 || (dead.length > 0 && review)
  return (
    <OverviewBlock
      title="Hàng nên xét thanh lý"
      sources={[q]}
      empty={q.data && rows.length === 0 ? (variantId ? 'Mặt hàng đang xem chưa tới mức cần thanh lý.' : 'Không có hàng nào tới mức cần thanh lý.') : null}
      detail={link('/admin/reports/dead-stock')}
      insight={`${num(batches.length)} mặt hàng có lô gấp (kể cả chỉ còn vài cái), ${num(dead.length)} mã quá ${RULES.deadUrgentDays} ngày không bán.`}
      conclusion={
        act
          ? suggest('Cân nhắc đưa các mã này vào đợt thanh lý. Hàng còn dưới 3 tháng hạn chỉ được bán tại quầy.')
          : watch('chờ tới kỳ tổng kết tháng (ngày 26 đến mùng 5) để xét.')
      }
      actions={[{ label: 'Xem tất cả ở Kho', to: link('/admin/inventory/overview#sap-het-han') }]}
    >
      <Table
        noIndex
        size="small"
        rowKey="key"
        pagination={false}
        dataSource={rows}
        columns={[
          { title: 'Mặt hàng', render: (_, r) => <ItemName name={r.productName} sku={r.storeName ? storeShort(r.storeName) : r.sku} width={210} /> },
          { title: 'Còn', align: 'right', width: 55, render: (_, r) => num(r.qty) },
          { title: 'Lý do', render: (_, r) => r.reason },
          { title: '', width: 120, render: (_, r) => <RowLink to={links.promotion(r)}>Tạo đợt giảm</RowLink> },
        ]}
      />
    </OverviewBlock>
  )
}

// Hệ thống chỉ đề xuất khi còn 28–42 ngày tới đầu tháng cao điểm
function preparableMonth() {
  const today = reportNow().startOf('day')
  for (const ahead of [1, 2]) {
    const first = today.startOf('month').add(ahead, 'month')
    const left = first.diff(today, 'day')
    if (left >= 28 && left <= 42) return first.format('YYYY-MM')
  }
  return undefined
}

function SeasonBlock() {
  const { storeId, link } = useOverviewParams()
  const month = preparableMonth()
  const near = useOverviewData<SeasonalReport>('/admin/reports/seasonal-forecast', { storeId }, 4)
  const target = useOverviewData<SeasonalReport>('/admin/reports/seasonal-forecast', { storeId, month }, 4)
  const shown = near.data?.isPeakMonth ? near.data : target.data
  const plan = target.data
  const ready = plan?.proposalStatus === 'CO_DE_XUAT'
  const category = (ready ? plan : shown)?.topCategories[0]
  const nearPeak = near.data?.isPeakMonth && near.data.month !== plan?.month
  return (
    <OverviewBlock
      title="Dịp sắp tới"
      sources={[near, target]}
      empty={shown && shown.seasonalIndex === null ? 'Chưa đủ 12 tháng dữ liệu để nhìn theo mùa.' : null}
      detail={link('/admin/reports/seasonal-forecast')}
      insight={shown && `Tháng ${fmtMonth(shown.lastYearMonth)} bán ${shortMoney(shown.lastYearRevenue)}, gấp ${num(shown.seasonalIndex)} lần tháng trung bình.`}
      conclusion={
        ready && plan
          ? suggest(`Cân nhắc chuẩn bị khuyến mãi tháng ${fmtMonth(plan.month)} cho danh mục ${category?.categoryName}.`)
          : nearPeak
            ? watch(`tháng ${fmtMonth(near.data!.month)} là cao điểm nhưng đã sát ngày, lần sau nên chuẩn bị trước 4–6 tuần.`)
            : watch(`tháng ${fmtMonth(plan?.month)} không phải tháng cao điểm.`)
      }
      actions={[
        ready && category && { label: `Tạo khuyến mãi ${category.categoryName}`, to: link('/admin/promotions', { from: undefined, to: undefined, storeId: undefined, categoryId: category.categoryId, categoryName: category.categoryName, create: 1 }) },
        { label: 'Xem theo mùa', to: link('/admin/catalog/overview#theo-mua') },
      ]}
    >
      {shown && (
        <Table
          noIndex
          size="small"
          rowKey="categoryId"
          pagination={false}
          dataSource={shown.topCategories}
          columns={[
            { title: 'Danh mục bán nhiều nhất', dataIndex: 'categoryName' },
            { title: 'Doanh thu', align: 'right', render: (_, c) => shortMoney(c.lastYearRevenue) },
          ]}
        />
      )}
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const promo = can('MARKETING_PROMO_VIEW')
  const profit = can('REPORT_REVENUE')
  const stock = can('REPORT_VIEW_BASIC', 'INVENTORY_VIEW')
  const forecast = can('REPORT_FORECAST')
  return (
    <Row gutter={[token.margin, token.margin]}>
      {promo && <Col xs={24} xl={12}><RunningBlock /></Col>}
      {profit && <Col xs={24} xl={12}><ClearanceBlock /></Col>}
      {promo && profit && <Col span={24}><ResultsBlock /></Col>}
      {stock && <Col xs={24} xl={12}><CandidatesBlock /></Col>}
      {forecast && <Col xs={24} xl={12}><SeasonBlock /></Col>}
    </Row>
  )
}

export default function MarketingOverviewPage() {
  return (
    <OverviewFrame subTitle="Đợt vừa rồi lời hay lỗ, thanh lý thu về bao nhiêu vốn, sắp tới nên chuẩn bị dịp nào." showPeriod={false}>
      <Body />
    </OverviewFrame>
  )
}
