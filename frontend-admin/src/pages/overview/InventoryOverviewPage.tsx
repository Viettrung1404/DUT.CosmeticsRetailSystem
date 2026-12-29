import { Col, Row, Space, Typography, theme } from 'antd'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import Table from '../../components/common/DataTable'
import { Flag } from '../../components/common/StatusTag'
import { BarRows } from '../../components/overview/charts'
import DutyBlock, { useDuty } from '../../components/overview/DutyBlock'
import PromotionPlanBlock from '../../components/overview/PromotionPlanBlock'
import { useItemLinks } from '../../components/overview/itemLinks'
import OverviewBlock, { ItemName, RowLink, StatRow, suggest, watch, type Conclusion } from '../../components/overview/OverviewBlock'
import OverviewFrame from '../../components/overview/OverviewFrame'
import { can, useStores } from '../../components/overview/useStores'
import { TheSoLieu } from '../../components/khung'
import { fmtDate } from '../../lib/format'
import { useOverviewData, useOverviewList } from '../../lib/overviewData'
import { num, percent, shortMoney, storeShort } from '../../lib/overviewFormat'
import { inMonthlyReview, RULES } from '../../lib/overviewRules'
import { planFor } from '../../lib/restockPlan'
import { useOverviewParams } from '../../lib/urlParams'
import type { InventoryItem } from '../../types/operations'
import type { CoverageItem, CoverageReport, DeadStockReport, ReorderReport, StockStatus } from './types'

const { Text } = Typography
const COVERAGE = '/admin/reports/stock-coverage'
const statusText: Record<StockStatus, string> = {
  HET_HANG: 'Hết hàng',
  SAP_THIEU: 'Sắp thiếu',
  THUA: 'Dư nhiều',
  KHONG_BAN: 'Không bán',
  ON_DINH: 'Đủ hàng',
  BAN_CHAM: 'Bán chậm',
}
const StatusFlag = ({ status }: { status: StockStatus }) =>
  status === 'HET_HANG' ? <Flag tone="danger">Hết hàng</Flag> : status === 'SAP_THIEU' ? <Flag tone="warn">Sắp thiếu</Flag> : <>{statusText[status]}</>

const useDead = () => {
  const { storeId } = useOverviewParams()
  return useOverviewData<DeadStockReport>('/admin/reports/dead-stock', { storeId, limit: 500 }, 1)
}

// Mã sắp thiếu của phạm vi đang xem; danh sách tách theo trạng thái để không bị cắt ở 500 dòng
function useShortage() {
  const { storeId, variantId, categoryName } = useOverviewParams()
  const out = useOverviewData<CoverageReport>(COVERAGE, { storeId, status: 'HET_HANG', limit: 500 }, 0)
  const low = useOverviewData<CoverageReport>(COVERAGE, { storeId, status: 'SAP_THIEU', limit: 500 }, 0)
  const rows = useMemo(
    () =>
      [...(out.data?.items ?? []), ...(low.data?.items ?? [])]
        .filter((i) => (!variantId || i.productVariantId === variantId) && (!categoryName || i.categoryName === categoryName))
        .sort((a, b) => Number(b.storeType !== 'WAREHOUSE' || b.soldInWindow >= RULES.shortageMinUnits) - Number(a.storeType !== 'WAREHOUSE' || a.soldInWindow >= RULES.shortageMinUnits) || b.shortageQty - a.shortageQty || b.soldInWindow - a.soldInWindow),
    [out.data, low.data, variantId, categoryName],
  )
  return { out, low, rows, sources: [out, low] }
}

function HealthBlock() {
  const { link, storeId } = useOverviewParams()
  const { out, sources } = useShortage()
  const dead = useDead()
  const s = out.data?.summary
  const total = out.data?.totalItems ?? 0
  const share = (n: number) => `${percent(total ? (n / total) * 100 : 0, 0)} trong ${num(total)} mã đang theo dõi`
  const { retail, warehouse } = useStores()
  const showBalance = retail.length > 1 && !storeId
  const isWarehouse = Boolean(storeId) && warehouse?.id === storeId
  return (
    <OverviewBlock title={isWarehouse ? 'Sức khỏe kho tổng' : 'Sức khỏe tồn kho'} sources={sources} empty={out.data && total === 0 ? 'Cửa hàng này chưa có hàng trong kho.' : null} skeletonRows={2}>
      {s && (
        <>
          <StatRow min={190}>
            <TheSoLieu title="Hết hoặc sắp thiếu" value={num(s.hetHang + s.sapThieu)} note={<><Link to={link('#sap-thieu')}>Xem danh sách</Link> · {share(s.hetHang + s.sapThieu)}</>} />
            <TheSoLieu title="Dư nhiều" value={num(s.thua)} note={showBalance ? <><Link to={link('#noi-thua')}>Xem nơi thừa, nơi thiếu</Link> · {share(s.thua)}</> : share(s.thua)} />
            <TheSoLieu title="Lô cần xử lý gấp" value={dead.data ? num(dead.data.summary.urgentBatches) : '…'} note={<><Link to={link('#sap-het-han')}>Xem lô</Link> · trong {num(dead.data?.summary.nearExpiryBatches)} lô còn dưới 90 ngày hạn</>} />
            {isWarehouse ? <TheSoLieu title="Không xuất trong 28 ngày" value={num(s.khongBan)} note="Còn tồn mà không chuyển đi, không có đơn online" /> : <TheSoLieu title="Mã lâu không bán" value={dead.data ? num(dead.data.summary.deadCount) : '…'} note={<><Link to={link('#nam-lau')}>Xem mã</Link> · còn từ 4 cái mà 30 ngày không bán</>} />}
          </StatRow>
          {showBalance && <Text type="secondary" style={{ fontSize: 'var(--ant-font-size-sm)' }}>Mỗi mã được đếm riêng ở từng cửa hàng và kho tổng.</Text>}
        </>
      )}
    </OverviewBlock>
  )
}

// Mặt hàng hoặc danh mục được mang từ trang khác sang
function FocusBlock() {
  const { variantId, sku, name, categoryName, storeId } = useOverviewParams()
  const links = useItemLinks()
  const { retail } = useStores()
  const targets = storeId ? retail.filter((s) => s.id === storeId) : retail
  const scope = variantId ? retail : targets
  const cover = useOverviewList<CoverageReport>(scope.map((s) => ({ url: COVERAGE, params: { storeId: s.id, limit: 500 } })), 0)
  const onHand = useOverviewData<{ data: InventoryItem[] }>(variantId && sku && can('INVENTORY_VIEW') ? '/admin/inventory' : null, { search: sku, limit: 50 }, 0)
  const items = cover.data.flatMap((r) => r?.items ?? [])

  if (variantId) {
    const known = new Map(items.filter((i) => i.productVariantId === variantId).map((i) => [i.storeId, i]))
    const rows = (onHand.data?.data ?? [])
      .filter((r) => r.variant.id === variantId)
      .map((r) => ({ storeId: r.store.id, storeName: r.store.name, quantity: r.quantity, cover: known.get(r.store.id) }))
    const listed = rows.length > 0 ? rows : [...known.values()].map((c) => ({ storeId: c.storeId, storeName: c.storeName, quantity: c.onHand, cover: c as CoverageItem | undefined }))
    const item = { productVariantId: variantId, sku: sku ?? '', productName: name ?? sku ?? 'Mặt hàng' }
    const warehouse = listed.find((r) => !r.cover && !retail.some((s) => s.id === r.storeId))
    const needy = listed.filter((r) => r.cover && (r.cover.status === 'HET_HANG' || r.cover.status === 'SAP_THIEU'))
    const target = needy.find((r) => r.storeId === storeId) ?? needy[0]
    const known2 = target?.cover?.warehouseOnHand ?? warehouse?.quantity
    return (
      <OverviewBlock
        title="Mặt hàng đang xem"
        hint={item.productName}
        sources={[{ ...cover, data: cover.loading ? undefined : cover.data }]}
        empty={listed.length === 0 && !onHand.loading ? 'Không tìm thấy mặt hàng này trong kho thuộc phạm vi của bạn.' : null}
        conclusion={
          target
            ? known2 === undefined || known2 === null
              ? suggest(`Cân nhắc gửi yêu cầu chuyển kho cho ${storeShort(target.storeName)}; tài khoản này chưa xem được tồn kho tổng.`)
              : known2 > 0
                ? suggest(`Kho tổng còn ${num(known2)}, cân nhắc chuyển cho ${storeShort(target.storeName)}.`)
                : suggest('Kho tổng cũng đã hết, cân nhắc đặt nhà cung cấp.')
            : watch('các cửa hàng còn đủ hàng trong thời gian chờ nhập.')
        }
        actions={[
          { label: 'Lập phiếu chuyển kho', to: links.transfer(item, target?.storeId ?? storeId, warehouse?.storeId) },
          { label: 'Xem đặt nhà cung cấp', to: links.supplier(item) },
          { label: 'Mở bảng tồn kho', to: links.stockTable(item) },
        ]}
      >
        <Table
          noIndex
          size="small"
          rowKey="storeId"
          pagination={false}
          dataSource={listed}
          columns={[
            { title: 'Nơi', render: (_, r) => (r.storeId === storeId ? <Text strong>{storeShort(r.storeName)}</Text> : storeShort(r.storeName)) },
            { title: 'Tồn', align: 'right', render: (_, r) => num(r.quantity) },
            { title: 'Bán mỗi ngày', align: 'right', render: (_, r) => num(r.cover?.dailyRate, 2) },
            { title: 'Đủ bán', align: 'right', render: (_, r) => (r.cover?.daysOfCover === null || !r.cover ? '—' : `${num(r.cover.daysOfCover)} ngày`) },
            { title: 'Chờ hàng về', align: 'right', render: (_, r) => (r.cover ? `${num(r.cover.leadTimeDays)} ngày` : '—') },
            { title: 'Tình trạng', render: (_, r) => (r.cover ? <StatusFlag status={r.cover.status} /> : '—') },
          ]}
        />
      </OverviewBlock>
    )
  }

  const inCategory = items.filter((i) => i.categoryName === categoryName)
  const count = (rows: CoverageItem[], ...status: StockStatus[]) => rows.filter((i) => status.includes(i.status)).length
  return (
    <OverviewBlock
      title={`Tồn của danh mục ${categoryName ?? ''}`}
      sources={[{ ...cover, data: cover.loading ? undefined : cover.data }]}
      empty={inCategory.length === 0 ? 'Danh mục này chưa có hàng ở cửa hàng nào.' : null}
      insight="Danh sách mã thiếu và nơi thừa bên dưới đang lọc theo danh mục này."
    >
      <Table
        noIndex
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={targets.map((s) => ({ ...s, rows: inCategory.filter((i) => i.storeId === s.id) })).filter((s) => s.rows.length > 0)}
        columns={[
          { title: 'Cửa hàng', render: (_, s) => storeShort(s.name) },
          { title: 'Số mã', align: 'right', render: (_, s) => num(s.rows.length) },
          { title: 'Hết hoặc sắp thiếu', align: 'right', render: (_, s) => num(count(s.rows, 'HET_HANG', 'SAP_THIEU')) },
          { title: 'Dư nhiều', align: 'right', render: (_, s) => num(count(s.rows, 'THUA')) },
          { title: 'Bán chậm hoặc không bán', align: 'right', render: (_, s) => num(count(s.rows, 'BAN_CHAM', 'KHONG_BAN')) },
        ]}
      />
    </OverviewBlock>
  )
}

function ShortageBlock() {
  const { link } = useOverviewParams()
  const links = useItemLinks()
  const { warehouse } = useStores()
  const { rows, sources, out } = useShortage()
  const reorder = useOverviewData<ReorderReport>(warehouse ? '/admin/reports/reorder-points' : null, { storeId: warehouse?.id, limit: 500 }, 4)
  const need = new Map<string, number>()
  rows.filter((r) => r.storeType !== 'WAREHOUSE').forEach((r) => need.set(r.productVariantId, (need.get(r.productVariantId) ?? 0) + r.shortageQty))
  const points = new Map((reorder.data?.items ?? []).map((i) => [i.productVariantId, i.reorderPoint]))
  const planned = rows.map((r) => ({ ...r, plan: planFor(r, need.get(r.productVariantId) ?? 0, points.get(r.productVariantId)) })).sort((a, b) => Number(b.plan.suggested) - Number(a.plan.suggested))
  const suggested = planned.filter((r) => r.plan.suggested)
  const coming = planned.filter((r) => (r.incomingQty ?? 0) > 0 && (r.incomingQty ?? 0) >= r.shortageQty).length
  const top = planned[0]
  const knowsIncoming = rows.some((r) => r.incomingQty !== undefined && r.incomingQty !== null)
  return (
    <OverviewBlock
      id="sap-thieu"
      title="Sắp thiếu và lấy hàng ở đâu"
      hint={planned.length > 10 ? `10 trong ${num(planned.length)} mã` : undefined}
      sources={sources}
      empty={out.data && rows.length === 0 ? 'Không có mã nào thiếu hàng trong phạm vi đang xem.' : null}
      detail={link('/admin/reports/stock-coverage')}
      skeletonRows={8}
      insight={
        top &&
        `${top.productName} ở ${storeShort(top.storeName)} ${top.basis === 'transfers_out' ? 'xuất' : 'bán'} ${num(top.dailyRate, 2)} mỗi ngày, ${top.onHand === 0 ? 'đã hết hàng' : top.daysOfCover === null ? `còn ${num(top.onHand)}` : `còn ${num(top.onHand)} đủ ${num(top.daysOfCover)} ngày`}, hàng về sau ${num(top.leadTimeDays)} ngày.`
      }
      conclusion={
        suggested.length > 0
          ? suggest(`Cân nhắc bổ sung ${suggested.length} mã, theo hướng ghi ở từng dòng.`)
          : watch(
              coming > 0
                ? `${coming} mã đã có hàng đang về; các mã còn lại bán dưới ${RULES.shortageMinUnits} sản phẩm trong 28 ngày, chưa đủ để đề xuất.`
                : `các mã thiếu đều bán dưới ${RULES.shortageMinUnits} sản phẩm trong 28 ngày, chưa đủ để đề xuất.`,
            )
      }
      notes={[
        'Đủ bán = tồn ÷ số bán trung bình mỗi ngày trong 28 ngày.',
        'Cửa hàng được bù mỗi tuần một chuyến: giữ 4 tuần bán, ít nhất 3, 4 hoặc 6 cái tùy số bán 90 ngày; báo khi không đủ tới sau chuyến kế tiếp.',
        'Kho tổng tính theo số xuất chuyển cho cửa hàng cộng đơn online; thiếu = số ngày hụt so với thời gian chờ hàng × số xuất mỗi ngày.',
        knowsIncoming ? 'Đã tính hàng đang trên đường về và phiếu đang mở.' : 'Chưa trừ hàng đang trên đường về: xem đơn mua và phiếu chuyển đang mở trước khi đặt.',
      ]}
    >
      <Table
        size="small"
        rowKey={(r) => `${r.storeId}-${r.productVariantId}`}
        pagination={false}
        scroll={{ x: 860 }}
        dataSource={planned.slice(0, 10)}
        columns={[
          { title: 'Mặt hàng', render: (_, r) => <Link to={links.stock(r, r.storeId)}><ItemName name={r.productName} sku={r.sku} width={250} /></Link> },
          { title: 'Nơi thiếu', width: 130, render: (_, r) => storeShort(r.storeName) },
          { title: 'Còn', align: 'right', width: 70, render: (_, r) => num(r.onHand) },
          { title: 'Đủ bán', align: 'right', width: 90, render: (_, r) => (r.onHand <= 0 ? 'Đã hết' : r.daysOfCover === null ? '—' : `${num(r.daysOfCover)} ngày`) },
          { title: 'Hàng về sau', align: 'right', width: 110, render: (_, r) => r.leadTimeDays < 1 ? 'Trong ngày' : `${num(r.leadTimeDays)} ngày` },
          {
            title: 'Hướng xử lý',
            width: 300,
            render: (_, r) => (
              <div>
                <Text type={r.plan.suggested ? undefined : 'secondary'}>{r.plan.text}</Text>
                <div>
                  <Space size={12}>
                    {r.plan.transfer && <RowLink to={links.transfer(r, r.storeId, warehouse?.id)}>Chuyển kho</RowLink>}
                    {r.plan.order && <RowLink to={links.supplier(r)}>Đặt nhà cung cấp</RowLink>}
                  </Space>
                </div>
              </div>
            ),
          },
        ]}
      />
    </OverviewBlock>
  )
}

function BatchesBlock() {
  const { variantId, link } = useOverviewParams()
  const links = useItemLinks()
  const q = useDead()
  const showCapital = can('REPORT_REVENUE')
  const all = (q.data?.batches ?? []).filter((b) => b.urgency !== 'CHU_Y' && (!variantId || b.productVariantId === variantId)).sort((a, b) => a.daysToExpiry - b.daysToExpiry)
  const expired = all.filter((b) => b.status === 'HET_HAN')
  const top = all[0]
  let conclusion: Conclusion = watch('chưa có lô nào phải xử lý gấp.')
  if (expired.length > 0) conclusion = { kind: 'rule', text: `Phải ngừng bán ${expired.length} lô đã hết hạn.` }
  else if (all.length > 0) conclusion = suggest('Cân nhắc thanh lý tại quầy: hàng còn dưới 3 tháng hạn không được bán online.')
  return (
    <OverviewBlock
      id="sap-het-han"
      title="Lô sắp hết hạn"
      hint={all.length > 8 ? `8 trong ${num(all.length)} lô gấp` : undefined}
      sources={[q]}
      empty={q.data && all.length === 0 ? 'Không có lô nào phải xử lý gấp.' : null}
      detail={link('/admin/reports/dead-stock')}
      insight={
        top &&
        (top.daysToExpiry < 0
          ? `${top.productName} ở ${storeShort(top.storeName)} đã hết hạn, còn ${num(top.quantity)} sản phẩm.`
          : `Gấp nhất: ${top.productName} ở ${storeShort(top.storeName)} còn ${top.daysToExpiry} ngày hạn, ${top.daysToSellOut === null ? '28 ngày qua không bán được' : `bán hết cần khoảng ${num(top.daysToSellOut, 0)} ngày`}.`)
      }
      conclusion={conclusion}
      actions={[top && { label: 'Xem đợt thanh lý', to: links.promotionOverview(top, top.storeId) }]}
    >
      <Table
        noIndex
        size="small"
        rowKey={(b) => `${b.batchId}-${b.storeId}`}
        pagination={false}
        dataSource={all.slice(0, 8)}
        columns={[
          { title: 'Mặt hàng', render: (_, b) => <Link to={links.batches(b, b.storeId)}><ItemName name={b.productName} sku={storeShort(b.storeName)} width={190} /></Link> },
          { title: 'Còn', align: 'right', width: 55, render: (_, b) => num(b.quantity) },
          { title: 'Hạn dùng', align: 'right', width: 105, render: (_, b) => <span title={`Còn ${b.daysToExpiry} ngày`}>{fmtDate(b.expiryDay)}</span> },
          { title: 'Bán hết cần', align: 'right', width: 105, render: (_, b) => (b.daysToSellOut === null ? 'Không bán' : `${num(b.daysToSellOut, 0)} ngày`) },
          ...(showCapital ? [{ title: 'Vốn', align: 'right' as const, width: 85, render: (_: unknown, b: { tiedCapital?: number }) => shortMoney(b.tiedCapital) }] : []),
        ]}
      />
    </OverviewBlock>
  )
}

function DeadBlock() {
  const { variantId, link } = useOverviewParams()
  const links = useItemLinks()
  const q = useDead()
  const showCapital = can('REPORT_REVENUE')
  const all = (q.data?.deadStock ?? [])
    .filter((d) => !variantId || d.productVariantId === variantId)
    .sort((a, b) => Number(a.daysSinceSale === null) - Number(b.daysSinceSale === null) || (b.tiedCapital ?? b.onHand) - (a.tiedCapital ?? a.onHand))
  const long = all.filter((d) => (d.daysSinceSale ?? 0) >= RULES.deadUrgentDays)
  const never = all.filter((d) => d.daysSinceSale === null).length
  const top = long[0] ?? all[0]
  const act = long.length > 0 && inMonthlyReview()
  return (
    <OverviewBlock
      id="nam-lau"
      title="Hàng nằm lâu không bán"
      hint={all.length > 8 ? `8 trong ${num(all.length)} mã` : undefined}
      sources={[q]}
      empty={q.data && all.length === 0 ? 'Mã nào còn từ 4 cái cũng có bán trong 30 ngày qua.' : null}
      detail={link('/admin/reports/dead-stock')}
      insight={
        top &&
        `${num(long.length)} mã quá ${RULES.deadUrgentDays} ngày không bán${showCapital && q.data?.summary.tiedCapitalDeadStock ? `; cả nhóm đang giữ ${shortMoney(q.data.summary.tiedCapitalDeadStock)} tiền vốn` : ''}.${never > 0 ? ` ${num(never)} mã chưa từng bán, có thể mới nhập.` : ''}`
      }
      conclusion={
        act
          ? suggest(`Cân nhắc đưa ${long.length} mã quá ${RULES.deadUrgentDays} ngày vào đợt thanh lý cuối tháng.`)
          : watch(long.length > 0 ? 'để dành xét ở kỳ tổng kết tháng (ngày 26 đến mùng 5).' : 'chưa mã nào quá 90 ngày không bán.')
      }
      actions={[top && { label: 'Xem đợt thanh lý', to: links.promotionOverview(top, top.storeId) }]}
    >
      <Table
        noIndex
        size="small"
        rowKey={(d) => `${d.storeId}-${d.productVariantId}`}
        pagination={false}
        dataSource={all.slice(0, 8)}
        columns={[
          { title: 'Mặt hàng', render: (_, d) => <Link to={links.stock(d, d.storeId)}><ItemName name={d.productName} sku={storeShort(d.storeName)} width={190} /></Link> },
          { title: 'Tồn', align: 'right', width: 55, render: (_, d) => num(d.onHand) },
          { title: 'Bán lần cuối', align: 'right', width: 105, render: (_, d) => (d.lastSoldDay ? fmtDate(d.lastSoldDay) : 'Chưa từng') },
          { title: 'Không bán', align: 'right', width: 95, render: (_, d) => (d.daysSinceSale === null ? '—' : `${num(d.daysSinceSale)} ngày`) },
          ...(showCapital ? [{ title: 'Vốn', align: 'right' as const, width: 85, render: (_: unknown, d: { tiedCapital?: number }) => shortMoney(d.tiedCapital) }] : []),
        ]}
      />
    </OverviewBlock>
  )
}

function BalanceBlock() {
  const { variantId, categoryName } = useOverviewParams()
  const links = useItemLinks()
  const surplus = useOverviewData<CoverageReport>(COVERAGE, { storeId: undefined, status: 'THUA', limit: 500 }, 3)
  const { rows: short, sources } = useShortage()
  const { warehouse } = useStores()
  const extra = (surplus.data?.items ?? []).filter((i) => i.storeType !== 'WAREHOUSE' && (!variantId || i.productVariantId === variantId) && (!categoryName || i.categoryName === categoryName))
  const need = new Map<string, number>()
  short.forEach((s) => s.storeType !== 'WAREHOUSE' && need.set(s.productVariantId, (need.get(s.productVariantId) ?? 0) + s.shortageQty))
  const pairs = short
    .filter((s) => s.storeType !== 'WAREHOUSE')
    .flatMap((s) => {
      const from = extra.filter((e) => e.productVariantId === s.productVariantId && e.storeId !== s.storeId).sort((a, b) => (b.daysOfCover ?? 0) - (a.daysOfCover ?? 0))[0]
      return from ? [{ from, to: s, covered: (s.warehouseOnHand ?? 0) >= (need.get(s.productVariantId) ?? 0) }] : []
    })
  const act = pairs.filter((p) => !p.covered)
  const top = act[0] ?? pairs[0]
  return (
    <OverviewBlock
      id="noi-thua"
      title="Nơi thừa, nơi thiếu"
      sources={[surplus, ...sources]}
      empty={surplus.data && pairs.length === 0 ? 'Không có mã nào vừa dư ở cửa hàng này vừa thiếu ở cửa hàng khác.' : null}
      insight={top && `${top.to.productName}: ${storeShort(top.from.storeName)} đủ bán ${num(top.from.daysOfCover, 0)} ngày, ${storeShort(top.to.storeName)} ${top.to.onHand === 0 ? 'đã hết' : `chỉ ${num(top.to.daysOfCover)} ngày`}.`}
      conclusion={
        act.length > 0
          ? suggest(`Cân nhắc điều hàng giữa hai cửa hàng cho ${act.length} mã, vì kho tổng không đủ.`)
          : watch('kho tổng còn đủ, ưu tiên chuyển từ kho tổng.')
      }
      notes={act.length > 0 ? ['Phiếu chuyển kho hiện chỉ lập được từ kho tổng; hàng giữa hai cửa hàng cần hai quản lý trao đổi trực tiếp.'] : undefined}
    >
      <Table
        noIndex
        size="small"
        rowKey={(p) => `${p.from.storeId}-${p.to.storeId}-${p.to.productVariantId}`}
        pagination={false}
        dataSource={pairs.slice(0, 6)}
        columns={[
          { title: 'Mặt hàng', render: (_, p) => <ItemName name={p.to.productName} width={170} /> },
          { title: 'Đang dư', width: 120, render: (_, p) => `${storeShort(p.from.storeName)} (${num(p.from.onHand)})` },
          { title: 'Đang thiếu', width: 120, render: (_, p) => `${storeShort(p.to.storeName)} (${num(p.to.onHand)})` },
          { title: '', width: 95, render: (_, p) => (p.covered ? <RowLink to={links.transfer(p.to, p.to.storeId, warehouse?.id)}>Chuyển kho</RowLink> : <Text type="secondary">Kho tổng thiếu</Text>) },
        ]}
      />
    </OverviewBlock>
  )
}

interface Capital {
  stores: { storeId: string; name: string; capitalInStock: number; capitalDays: number | null }[]
  total: { capitalInStock: number; capitalDays: number | null }
  warehouse?: { capitalInStock?: number | null } | null
}

function CapitalBlock() {
  const { storeId, link } = useOverviewParams()
  const q = useOverviewData<Capital>('/admin/reports/inventory-capital', { storeId }, 4)
  const d = q.data
  const central = d?.warehouse?.capitalInStock
  const known = (d?.stores ?? []).filter((s) => s.capitalDays !== null).sort((a, b) => b.capitalDays! - a.capitalDays!)
  const slow = known[0]
  const act = slow && slow.capitalDays! > RULES.capitalMaxDays
  return (
    <OverviewBlock
      title="Tiền vốn đang nằm trong kho"
      hint="30 ngày gần nhất"
      sources={[q]}
      empty={d && d.total.capitalInStock === 0 ? 'Chưa có hàng tồn.' : null}
      detail={link('/admin/reports/inventory-capital')}
      insight={slow && `${storeShort(slow.name)} giữ ${shortMoney(slow.capitalInStock)}, bằng ${num(slow.capitalDays, 0)} ngày bán hàng${storeId ? '' : `; toàn chuỗi ${num(d?.total.capitalDays, 0)} ngày`}.`}
      conclusion={
        act
          ? suggest(`Cân nhắc giảm nhập các mã đang dư ở ${storeShort(slow.name)}.`)
          : slow
            ? watch(`vốn ở các cửa hàng quay vòng dưới ${RULES.capitalMaxDays} ngày.`)
            : watch('chưa bán được gì nên chưa tính được số ngày.')
      }
      notes={['Số ngày = tiền vốn trong tồn ÷ giá vốn hàng bán trung bình mỗi ngày.', storeId || central === undefined || central === null ? 'Chưa gồm kho tổng.' : 'Số ngày chỉ tính ở cửa hàng, vì kho tổng không bán trực tiếp.']}
    >
      {d && (
        <>
          <StatRow>
            <TheSoLieu title="Ở cửa hàng" value={shortMoney(d.total.capitalInStock)} />
            {!storeId && central !== undefined && central !== null && <TheSoLieu title="Ở kho tổng" value={shortMoney(central)} />}
          </StatRow>
          {known.length > 0 && <BarRows labelWidth={120} format={(v) => `${num(v, 0)} ngày`} data={known.map((s) => ({ name: storeShort(s.name), value: s.capitalDays! }))} />}
        </>
      )}
    </OverviewBlock>
  )
}

function Body() {
  const { token } = theme.useToken()
  const { variantId, categoryId, storeId } = useOverviewParams()
  const { retail, warehouse } = useStores()
  const isWarehouse = Boolean(storeId) && warehouse?.id === storeId
  const balance = retail.length > 1 && !storeId
  const capital = can('REPORT_REVENUE')
  const duty = useDuty().data?.duty
  return (
    <Row gutter={[token.margin, token.margin]}>
      {(variantId || categoryId) && <Col span={24}><FocusBlock /></Col>}
      {duty === 'WAREHOUSE' && <Col span={24}><DutyBlock /></Col>}
      {duty === 'WAREHOUSE' && <Col span={24}><PromotionPlanBlock /></Col>}
      <Col span={24}><HealthBlock /></Col>
      <Col span={24}><ShortageBlock /></Col>
      <Col xs={24} xl={isWarehouse ? 24 : 12}><BatchesBlock /></Col>
      {!isWarehouse && <Col xs={24} xl={12}><DeadBlock /></Col>}
      {balance && <Col xs={24} xl={capital ? 12 : 24}><BalanceBlock /></Col>}
      {capital && <Col xs={24} xl={balance ? 12 : 24}><CapitalBlock /></Col>}
    </Row>
  )
}

export default function InventoryOverviewPage() {
  return (
    <OverviewFrame subTitle="Món nào sắp hết và lấy hàng ở đâu, hàng nào nằm lâu hoặc sắp hết hạn, bao nhiêu vốn đang nằm trong kho." showPeriod={false} periodNote="Tồn tính tới hôm qua, tốc độ bán theo 28 ngày gần nhất.">
      <Body />
    </OverviewFrame>
  )
}
