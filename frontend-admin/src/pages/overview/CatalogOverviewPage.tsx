import { Col, Row, Typography, theme } from 'antd'
import { Link } from 'react-router-dom'
import Table from '../../components/common/DataTable'
import { Flag } from '../../components/common/StatusTag'
import { BarRows } from '../../components/overview/charts'
import { useItemLinks } from '../../components/overview/itemLinks'
import OverviewBlock, { ItemName, RowLink, StatRow, suggest, watch } from '../../components/overview/OverviewBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can, useStores } from '../../components/overview/useStores'
import { TheSoLieu, MocSo } from '../../components/khung'
import type { BundleReport } from '../../api/bundlesApi'
import { fmtMonth } from '../../lib/format'
import { useOverviewData, useOverviewList } from '../../lib/overviewData'
import { changeOf, num, percent, shortMoney, signed, storeShort } from '../../lib/overviewFormat'
import { RULES } from '../../lib/overviewRules'
import { useOverviewParams } from '../../lib/urlParams'
import type { CoverageItem, CoverageReport, ProductsReport, RevenueReport, SeasonalReport, TrendsReport } from './types'
import dayjs from 'dayjs'

const { Text } = Typography

interface AbcItem { productVariantId: string; sku: string; productName: string; soldQty: number; abcClass: 'A' | 'B' | 'C' }
interface AbcReport {
  asOf: string
  windowDays: number
  stores: { storeId: string; storeName: string; noSaleItems: number; classes: Record<'A' | 'B' | 'C', { items: number; sharePercent: number }>; items: AbcItem[] }[]
}

function AbcBlock() {
  const { storeId, link } = useOverviewParams()
  const links = useItemLinks()
  const showMoney = can('REPORT_VIEW_BASIC')
  const now = useOverviewData<AbcReport>('/admin/reports/abc', { storeId, limit: 500 }, 1)
  const beforeDay = now.data ? dayjs(now.data.asOf).subtract(now.data.windowDays, 'day').format('YYYY-MM-DD') : null
  const before = useOverviewData<AbcReport>(beforeDay ? '/admin/reports/abc' : null, { storeId, limit: 500, asOf: beforeDay }, 4)
  const stores = (now.data?.stores ?? []).filter((s) => s.classes.A.items + s.classes.B.items + s.classes.C.items > 0)
  const fallen = stores.flatMap((s) => {
    const classes = new Map(s.items.map((i) => [i.productVariantId, i]))
    const old = before.data?.stores.find((o) => o.storeId === s.storeId)
    return (old?.items ?? [])
      .filter((i) => i.abcClass === 'A' && i.soldQty >= RULES.shortageMinUnits)
      .map((i) => ({ ...i, storeId: s.storeId, storeName: s.storeName, now: classes.get(i.productVariantId) }))
      .filter((i) => !i.now || i.now.abcClass === 'C')
  })
  const first = fallen[0]
  const lead = [...stores].sort((a, b) => a.classes.A.items - b.classes.A.items)[0]
  return (
    <OverviewBlock
      title="Hàng chủ lực"
      hint="28 ngày gần nhất"
      sources={[now]}
      empty={now.data && stores.length === 0 ? 'Chưa có mã nào bán được trong 28 ngày.' : null}
      detail={link('/admin/reports/abc')}
      insight={
        lead &&
        (showMoney
          ? `${storeShort(lead.storeName)}: ${lead.classes.A.items} mã chủ lực mang về ${percent(lead.classes.A.sharePercent, 0)} doanh thu; ${lead.noSaleItems} mã còn hàng mà không bán được món nào.`
          : `${storeShort(lead.storeName)} có ${lead.classes.A.items} mã chủ lực.`)
      }
      conclusion={
        first
          ? suggest(`Cân nhắc kiểm tồn ${fallen.length} mã chủ lực kỳ trước nay gần như không bán, có thể vì hết hàng. Đầu danh sách: ${first.productName} ở ${storeShort(first.storeName)}.`)
          : watch(before.loading ? 'đang so với kỳ trước…' : 'không có mã chủ lực bán chạy nào tụt hẳn so với 28 ngày trước.')
      }
      actions={[first && { label: 'Kiểm tồn mã này', to: links.stock(first, first.storeId) }]}
      notes={[
        'Nhóm chủ lực (A) là các mã bán chạy nhất cộng lại đủ khoảng 80% doanh thu, nhóm B thêm 15%, nhóm C là 5% còn lại.',
        `Chỉ nhắc mã từng bán từ ${RULES.shortageMinUnits} đơn vị trong 28 ngày trước.`,
      ]}
    >
      <Table
        noIndex
        size="small"
        rowKey="storeId"
        pagination={false}
        dataSource={stores}
        columns={[
          { title: 'Cửa hàng', render: (_, s) => storeShort(s.storeName) },
          { title: 'Chủ lực (A)', align: 'right', render: (_, s) => `${s.classes.A.items} mã` },
          { title: 'Trung bình (B)', align: 'right', render: (_, s) => `${s.classes.B.items} mã` },
          { title: 'Ít (C)', align: 'right', render: (_, s) => `${s.classes.C.items} mã` },
          { title: 'Không bán', align: 'right', render: (_, s) => `${s.noSaleItems} mã` },
        ]}
      />
    </OverviewBlock>
  )
}

function BestSellersBlock() {
  const { period, previous, storeId, link } = useOverviewParams()
  const links = useItemLinks()
  const { retail } = useStores()
  const now = useOverviewData<ProductsReport>('/admin/reports/products', { ...period, storeId, limit: 100 }, 0)
  const before = useOverviewData<ProductsReport>('/admin/reports/products', { ...previous, storeId, limit: 100 }, 1)
  const targets = storeId ? retail.filter((s) => s.id === storeId) : retail
  const stock = useOverviewList<CoverageReport>(targets.map((s) => ({ url: '/admin/reports/stock-coverage', params: { storeId: s.id, limit: 500 } })), 1)
  const lowest = new Map<string, CoverageItem>()
  stock.data.forEach((r) =>
    r?.items.forEach((i) => {
      const held = lowest.get(i.productVariantId)
      if (!held || (i.daysOfCover ?? Infinity) < (held.daysOfCover ?? Infinity)) lowest.set(i.productVariantId, i)
    }),
  )
  const old = new Map((before.data?.bestSellers ?? []).map((i) => [i.productVariantId, i.quantity]))
  const rows = (now.data?.bestSellers ?? []).slice(0, 10).map((i) => {
    const prior = old.get(i.productVariantId)
    return { ...i, prior, change: prior === undefined ? null : changeOf(i.quantity, prior), cover: lowest.get(i.productVariantId) }
  })
  const short = rows.filter((r) => r.cover && (r.cover.status === 'HET_HANG' || r.cover.status === 'SAP_THIEU') && r.quantity >= RULES.itemMinUnits)
  const first = short[0]
  const top = rows[0]
  return (
    <OverviewBlock
      title="Bán chạy và còn đủ hàng không"
      sources={[now]}
      empty={now.data && rows.length === 0 ? 'Chưa có sản phẩm nào bán được trong kỳ này.' : null}
      detail={link('/admin/reports/products')}
      skeletonRows={8}
      insight={
        first?.cover
          ? `${first.productName} bán ${num(first.quantity)} trong kỳ, ${storeShort(first.cover.storeName)} ${first.cover.onHand === 0 ? 'đã hết hàng' : `chỉ còn đủ ${num(first.cover.daysOfCover)} ngày`}.`
          : top && `Bán chạy nhất là ${top.productName}: ${num(top.quantity)} trong kỳ${top.change === null ? '' : `, ${signed(top.change, 0)} so với kỳ trước`}.`
      }
      conclusion={
        first?.cover
          ? suggest(`Cân nhắc bổ sung hàng cho ${short.length} mã bán chạy đang thiếu.`)
          : watch(stock.loading ? 'đang tính số ngày còn hàng…' : 'mười mã bán chạy đều còn đủ hàng trong thời gian chờ nhập.')
      }
      actions={[first?.cover && { label: 'Xem tồn mã này', to: links.stock(first, first.cover.storeId) }]}
      notes={['Số ngày còn hàng = tồn ÷ số bán trung bình mỗi ngày trong 28 ngày, lấy cửa hàng còn ít ngày nhất.']}
    >
      <Table
        size="small"
        rowKey="productVariantId"
        pagination={false}
        scroll={{ x: 760 }}
        dataSource={rows}
        columns={[
          { title: 'Sản phẩm', render: (_, r) => <ItemName name={r.productName} sku={r.sku} width={360} /> },
          { title: 'Đã bán', align: 'right', width: 90, render: (_, r) => num(r.quantity) },
          { title: 'So kỳ trước', align: 'right', width: 130, render: (_, r) => (before.data ? (r.change === null ? 'Mới vào nhóm đầu' : signed(r.change, 0)) : '…') },
          {
            title: 'Còn bán được',
            width: 240,
            render: (_, r) => {
              if (!r.cover) return stock.loading ? '…' : <Text type="secondary">Chưa có tồn ở cửa hàng</Text>
              const where = storeShort(r.cover.storeName)
              if (r.cover.onHand === 0) return <Flag tone="danger">Hết hàng ở {where}</Flag>
              if (r.cover.status === 'SAP_THIEU') return <Flag tone="warn">{num(r.cover.daysOfCover)} ngày ở {where}</Flag>
              return `${num(r.cover.daysOfCover, 0)} ngày ở ${where}`
            },
          },
          { title: '', width: 90, render: (_, r) => (r.cover || !stock.loading ? <RowLink to={links.stock(r, r.cover?.storeId)}>Xem tồn</RowLink> : '…') },
        ]}
      />
    </OverviewBlock>
  )
}

function CategoriesBlock() {
  const { period, days, storeId, link } = useOverviewParams()
  const q = useOverviewData<TrendsReport>('/admin/reports/trends', { ...period, storeId, compare: 'previous' }, 2)
  const c = q.data?.comparison
  const list = [...(c?.categories ?? [])].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6)
  const before = c?.totals.previousRevenue ?? 0
  const weak = (c?.categories ?? [])
    .filter((x) => (x.changePercent ?? 0) <= -RULES.categoryShiftPercent && before > 0 && (x.previousRevenue / before) * 100 >= RULES.categoryMinSharePercent)
    .sort((a, b) => a.change - b.change)[0]
  const most = list[0]
  const act = weak && days >= RULES.minPeriodDaysForTrend
  return (
    <OverviewBlock
      title="Danh mục tăng, giảm nhiều nhất"
      hint="so với kỳ trước"
      sources={[q]}
      empty={q.data && list.length === 0 ? 'Chưa có danh mục nào để so.' : null}
      detail={link('/admin/reports/trends')}
      insight={most && `${most.categoryName} thay đổi nhiều nhất: ${most.change > 0 ? '+' : ''}${shortMoney(most.change)} (${signed(most.changePercent, 0)}).`}
      conclusion={
        act
          ? suggest(`Cân nhắc xem tồn và khuyến mãi của danh mục ${weak.categoryName}.`)
          : watch(weak ? `${weak.categoryName} đang giảm, cần kỳ đủ ${RULES.minPeriodDaysForTrend} ngày mới kết luận.` : 'không danh mục lớn nào giảm mạnh.')
      }
      actions={[weak && { label: `Xem tồn ${weak.categoryName}`, to: link('/admin/inventory/overview', { categoryId: weak.categoryId, categoryName: weak.categoryName }) }]}
      notes={[`Chỉ coi là vấn đề khi danh mục giảm từ ${RULES.categoryShiftPercent}% và chiếm từ ${RULES.categoryMinSharePercent}% doanh thu kỳ trước.`]}
    >
      <BarRows diverging labelWidth={130} format={(v) => (v > 0 ? `+${shortMoney(v)}` : shortMoney(v))} data={list.map((x) => ({ name: x.categoryName, value: x.change }))} />
    </OverviewBlock>
  )
}

function LowMarginBlock() {
  const { period, storeId, link } = useOverviewParams()
  const links = useItemLinks()
  const q = useOverviewData<ProductsReport>('/admin/reports/products', { ...period, storeId, limit: 100 }, 0)
  const total = useOverviewData<RevenueReport>('/admin/reports/revenue', { ...period, storeId, compare: 'previous' }, 2)
  const overall = total.data?.totals.grossMargin === undefined ? null : total.data.totals.grossMargin * 100
  const rows = (q.data?.bestSellers ?? [])
    .filter((i) => i.grossProfit !== undefined && i.revenue > 0 && i.quantity >= RULES.itemMinUnits)
    .map((i) => ({ ...i, margin: (i.grossProfit! / i.revenue) * 100 }))
    .filter((i) => overall !== null && overall - i.margin >= RULES.marginGapPoints)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5)
  const first = rows[0]
  return (
    <OverviewBlock
      id="lai-it"
      title="Bán nhiều mà lãi ít"
      sources={[q, total]}
      insight={
        first
          ? `${first.productName} bán ${num(first.quantity)} nhưng biên lãi ${percent(first.margin, 0)}, toàn kỳ ${percent(overall, 0)}.`
          : overall !== null && `Biên lãi gộp toàn kỳ ${percent(overall)}.`
      }
      conclusion={first ? suggest('Cân nhắc xem lại giá bán hoặc giá nhập của các mã này.') : watch('không có mã bán chạy nào lãi thấp hơn hẳn mức chung.')}
      actions={[first && { label: 'Mở sản phẩm đầu bảng', to: links.product(first) }]}
      notes={[
        `Lấy mã bán từ ${RULES.itemMinUnits} đơn vị và có biên lãi thấp hơn toàn kỳ từ ${RULES.marginGapPoints} điểm %.`,
        'Giảm giá tính trên cả đơn chưa chia về từng món nên biên lãi thật có thể thấp hơn.',
      ]}
      detail={link('/admin/reports/products')}
    >
      {rows.length > 0 && (
        <Table
          noIndex
          size="small"
          rowKey="productVariantId"
          pagination={false}
          dataSource={rows}
          columns={[
            { title: 'Sản phẩm', render: (_, r) => <Link to={links.product(r)}><ItemName name={r.productName} width={250} /></Link> },
            { title: 'Đã bán', align: 'right', render: (_, r) => num(r.quantity) },
            { title: 'Doanh thu', align: 'right', render: (_, r) => shortMoney(r.revenue) },
            { title: 'Biên lãi', align: 'right', render: (_, r) => percent(r.margin, 0) },
          ]}
        />
      )}
    </OverviewBlock>
  )
}

interface CoPurchase {
  totalOrders: number
  pairs: { productAId: string; productAName: string; productBId: string; productBName: string; orders: number; lift: number }[]
  proposalStatus: string
  proposalNote: string
}

function PairsBlock() {
  const { storeId, link } = useOverviewParams()
  const q = useOverviewData<CoPurchase>('/admin/reports/co-purchase', { storeId, limit: 5 }, 4)
  const pairs = q.data?.pairs ?? []
  const top = pairs[0]
  return (
    <OverviewBlock
      id="mua-cung"
      title="Hay mua cùng"
      hint="180 ngày gần nhất"
      sources={[q]}
      empty={q.data && pairs.length === 0 ? 'Chưa có cặp sản phẩm nào đủ số đơn chung để xét.' : null}
      detail={link('/admin/reports/co-purchase')}
      insight={top && `Cặp có nhiều đơn chung nhất: ${num(top.orders)} đơn, gấp ${num(top.lift)} lần so với mua ngẫu nhiên.`}
      conclusion={
        q.data?.proposalStatus === 'CO_DE_XUAT'
          ? suggest('Cân nhắc ghép combo hoặc giảm giá món thứ hai khi mua món thứ nhất.')
          : watch(q.data?.proposalNote ?? '')
      }
      actions={[
        { label: 'Mở Combo', to: link('/admin/bundles') },
        { label: 'Mở Khuyến mãi', to: link('/admin/promotions') },
      ]}
      notes={['“Gấp mấy lần” so số đơn có cả hai món với số đơn sẽ có nếu khách chọn hai món độc lập với nhau. Bằng 1 nghĩa là không liên quan; chỉ liệt kê cặp gấp từ 2 lần.']}
    >
      <Table
        noIndex
        size="small"
        rowKey={(r) => `${r.productAId}-${r.productBId}`}
        pagination={false}
        dataSource={pairs}
        columns={[
          { title: 'Cặp sản phẩm', render: (_, r) => <div><ItemName name={r.productAName} width={330} /><ItemName name={`+ ${r.productBName}`} width={330} /></div> },
          { title: 'Đơn chung', align: 'right', width: 100, render: (_, r) => num(r.orders) },
          { title: 'Gấp mấy lần', align: 'right', width: 110, render: (_, r) => num(r.lift) },
        ]}
      />
    </OverviewBlock>
  )
}

function BundlesBlock() {
  const { period, previous, storeId, link } = useOverviewParams()
  const now = useOverviewData<BundleReport>('/admin/reports/bundles', { ...period, storeId }, 5)
  const before = useOverviewData<BundleReport>('/admin/reports/bundles', { ...previous, storeId }, 5)
  const t = now.data?.totals
  const top = [...(now.data?.bundles ?? [])].sort((a, b) => b.bundlesSold - a.bundlesSold)[0]
  return (
    <OverviewBlock
      title="Combo"
      sources={[now]}
      detail={link('/admin/reports/bundles')}
      empty={null}
      insight={top ? `Bán chạy nhất: ${top.name}, ${num(top.bundlesSold)} bộ.` : 'Kỳ này chưa bán được combo nào.'}
      conclusion={watch(t && t.bundlesSold > 0 ? 'chưa đủ mốc so để đề xuất.' : can('REPORT_FORECAST') ? 'xem khối “Hay mua cùng” để chọn món ghép combo.' : 'chưa có số để nhận xét.')}
      actions={[{ label: 'Mở Combo', to: link('/admin/bundles') }]}
    >
      {t && (
        <StatRow>
          <TheSoLieu title="Số bộ đã bán" value={num(t.bundlesSold)} moc={<MocSo value={before.data ? changeOf(t.bundlesSold, before.data.totals.bundlesSold) : null} label="so với kỳ trước" />} />
          <TheSoLieu title="Doanh thu combo" value={shortMoney(t.revenue)} moc={<MocSo value={before.data ? changeOf(t.revenue, before.data.totals.revenue) : null} label="so với kỳ trước" />} />
        </StatRow>
      )}
    </OverviewBlock>
  )
}

function SeasonBlock() {
  const { storeId, link } = useOverviewParams()
  const q = useOverviewData<SeasonalReport>('/admin/reports/seasonal-forecast', { storeId }, 5)
  const d = q.data
  const top = d?.topCategories ?? []
  return (
    <OverviewBlock
      id="theo-mua"
      title="Theo mùa"
      hint={d ? `Tháng ${fmtMonth(d.month)}` : undefined}
      sources={[q]}
      empty={d && d.seasonalIndex === null ? 'Chưa đủ 12 tháng dữ liệu.' : null}
      detail={link('/admin/reports/seasonal-forecast')}
      insight={d && top[0] && `Tháng ${fmtMonth(d.lastYearMonth)} bán gấp ${num(d.seasonalIndex)} lần tháng trung bình, đứng đầu là ${top[0].categoryName}.`}
      conclusion={
        d?.isPeakMonth && top.length > 0
          ? suggest(`Cân nhắc chuẩn bị hàng các danh mục ${top.map((c) => c.categoryName).join(', ')}.`)
          : watch('tháng tới không phải tháng cao điểm.')
      }
      actions={top.slice(0, 1).map((c) => ({ label: `Xem tồn ${c.categoryName}`, to: link('/admin/inventory/overview', { categoryId: c.categoryId, categoryName: c.categoryName }) }))}
    >
      <Text type="secondary">Ba danh mục bán nhiều nhất cùng tháng năm trước</Text>
      <BarRows labelWidth={130} format={shortMoney} data={top.map((c) => ({ name: c.categoryName, value: c.lastYearRevenue }))} />
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const basic = can('REPORT_VIEW_BASIC')
  const forecast = can('REPORT_FORECAST')
  const profit = can('REPORT_REVENUE')
  return (
    <Row gutter={[token.margin, token.margin]}>
      {basic && <Col span={24}><BestSellersBlock /></Col>}
      <Col xs={24} xl={12}><AbcBlock /></Col>
      <Col xs={24} xl={12}><CategoriesBlock /></Col>
      {basic && profit && <Col xs={24} xl={12}><LowMarginBlock /></Col>}
      {forecast && <Col xs={24} xl={12}><PairsBlock /></Col>}
      {forecast && <Col xs={24} xl={12}><SeasonBlock /></Col>}
      {basic && <Col xs={24} xl={profit === forecast && !forecast ? 24 : 12}><BundlesBlock /></Col>}
    </Row>
  )
}

export default function CatalogOverviewPage() {
  return (
    <OverviewFrame subTitle="Mặt hàng nào nuôi cửa hàng, món nào sắp hết, món nào lãi ít và nên bán kèm gì.">
      <Body />
    </OverviewFrame>
  )
}
