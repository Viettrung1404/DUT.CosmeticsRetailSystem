import { ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Col, DatePicker, Progress, Row, Typography } from 'antd'
import Table from '../../components/common/DataTable'
import dayjs from 'dayjs'
import { reportNow } from '../../lib/reportClock'
import { urlParam } from '../../lib/urlParams'
import { useCallback, useEffect, useState } from 'react'
import { apiGet, errorText, money } from '../../api/sprint5Api'
import { Details, Explain, FormulaNote, KpiCard, StoreSelect, million } from '../../components/analytics/StatBlocks'
import NextStep from '../../components/analytics/NextStep'
import { suggest, watch } from '../../components/overview/OverviewBlock'
import PageTitle from '../../components/common/PageTitle'

interface StoreRow {
  storeId?: string
  code?: string
  name?: string
  netRevenue: number
  grossMargin: number
  fixedCost: number
  breakEvenRevenue: number | null
  achievedPercent: number | null
  remainingToBreakEven: number | null
  requiredPerRemainingDay: number | null
  projectedRevenue: number
  projectedPercentOfBreakEven: number | null
  target: number | null
  targetAchievedPercent: number | null
  explanation?: string
}
interface BreakEven {
  month: string
  asOf: string
  daysInMonth: number
  daysElapsed: number
  daysRemaining: number
  config: { fixedCostPerStoreMonthly: number; fixedCostSource: string; commissionRate: number; commissionSource: string }
  stores: StoreRow[]
  total: StoreRow & { storeCount?: number }
  meta?: { layer?: string; formulas?: string[]; assumptions?: string[] }
}

const sourceLabel = (s: string) => (s === 'settings' ? 'theo cấu hình hệ thống' : 'giả định mặc định (chưa cấu hình)')
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`)
const moneyOr = (v: number | null) => (v === null ? 'Chưa tính được' : money(v))

export default function BreakEvenPage() {
  const [month, setMonth] = useState(reportNow())
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [data, setData] = useState<BreakEven | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await apiGet<BreakEven>('/admin/reports/break-even', { month: month.format('YYYY-MM'), storeId }))
    } catch (e) {
      setData(null)
      setError(errorText(e))
    } finally {
      setLoading(false)
    }
  }, [month, storeId])
  useEffect(() => {
    void load()
  }, [load])

  const total = data?.total
  const finished = data ? data.daysRemaining === 0 : false
  const notOpen = data?.stores.filter((s) => s.breakEvenRevenue === null) ?? []
  const weak = (data?.stores ?? []).filter((s) => s.projectedPercentOfBreakEven !== null && s.projectedPercentOfBreakEven < 100).sort((a, b) => a.projectedPercentOfBreakEven! - b.projectedPercentOfBreakEven!)
  const known = total && total.breakEvenRevenue !== null && total.achievedPercent !== null
  const achieved = total?.achievedPercent ?? 0
  const missing = total?.remainingToBreakEven ?? 0
  const sentence = total && data && known
    ? `Tháng ${data.month.split("-").reverse().join("/")}: đã bán ${million(total.netRevenue)} trên mốc hòa vốn ${million(total.breakEvenRevenue ?? 0)} (${pct(total.achievedPercent)}) sau ${data.daysElapsed}/${data.daysInMonth} ngày. ` +
      (finished
        ? achieved >= 100 ? 'Cả tháng đã vượt hòa vốn.' : `Cả tháng chưa đạt hòa vốn, còn thiếu ${million(missing)}.`
        : achieved >= 100
          ? `Đã vượt hòa vốn; giữ tốc độ này cuối tháng đạt ${pct(total.projectedPercentOfBreakEven)}.`
          : `Cần bán thêm ${million(missing)}, tức ${million(total.requiredPerRemainingDay ?? 0)} mỗi ngày trong ${data.daysRemaining} ngày còn lại.`)
    : ''

  return (
    <div>
      <div className="glowup-page-header">
        <div>
          <PageTitle />
          <Typography.Text className="glowup-page-subtitle">Mỗi cửa hàng cần bán bao nhiêu trong tháng để bù chi phí cố định, và đang đạt tới đâu.</Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
          Làm mới
        </Button>
      </div>

      <div className="glowup-filter-row">
        <DatePicker picker="month" allowClear={false} value={month} format="MM/YYYY" disabledDate={(d) => d.isAfter(reportNow(), 'month')} onChange={(v) => v && setMonth(v)} />
        <StoreSelect value={storeId} onChange={setStoreId} kind="retail" />
      </div>

      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}

      {total && data && (
        <>
          <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard label="Doanh thu thuần từ đầu tháng" value={money(total.netRevenue)} note={`Sau ${data.daysElapsed}/${data.daysInMonth} ngày`} />
            </Col>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard label="Mốc hòa vốn" value={moneyOr(total.breakEvenRevenue)} note={`Chi phí cố định ${money(total.fixedCost)}`} />
            </Col>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard label="Đã đạt so với hòa vốn" value={pct(total.achievedPercent)} note={!known ? undefined : achieved >= 100 ? 'Đã vượt hòa vốn' : `Còn thiếu ${million(missing)}`} />
            </Col>
            <Col xs={24} sm={12} xl={6}>
              <KpiCard
                label={finished ? 'Kết quả cả tháng' : 'Dự kiến cuối tháng'}
                value={pct(total.projectedPercentOfBreakEven)}
                note={finished ? 'Tháng đã kết thúc' : 'Nếu giữ tốc độ bán như từ đầu tháng'}
              />
            </Col>
          </Row>

          <Explain>
            {sentence || 'Chưa có doanh thu để tính mốc hòa vốn của tháng này.'}
            {notOpen.length > 0 && known && ` Không tính ${notOpen.map((s) => s.name ?? s.code).join(', ')} vì chưa có doanh thu tới tháng này.`}
          </Explain>
          <NextStep
            items={[
              weak.length > 0
                ? {
                    value: finished
                      ? watch(`${weak.map((s) => s.name).join(', ')} lỗ tháng này. Nếu lỗ nhiều tháng liền, xem lại chi phí hoặc cách vận hành của cửa hàng.`)
                      : suggest(`Cân nhắc xem vì sao ${weak[0].name} thấp: giữ tốc độ này cuối tháng chỉ đạt ${pct(weak[0].projectedPercentOfBreakEven)} hòa vốn.`),
                    actions: [
                      { label: `Xem bán hàng ${weak[0].name}`, to: `/admin/sales/overview?storeId=${weak[0].storeId}` },
                      { label: 'Xem khuyến mãi', to: `/admin/marketing/overview?storeId=${weak[0].storeId}` },
                    ],
                  }
                : known && { value: watch('các cửa hàng đều đã hoặc sẽ vượt hòa vốn, chưa cần hành động.') },
            ]}
          />

          <Details
            defaultOpen={['stores']}
            items={[
              {
                key: 'stores',
                title: 'Từng cửa hàng',
                hint: `${data.stores.length} cửa hàng`,
                content: (
                  <Table<StoreRow>
                    rowKey={(r) => r.storeId ?? r.code ?? r.name ?? ''}
                    dataSource={data.stores}
                    pagination={false}
                    scroll={{ x: 900 }}
                    expandable={{ expandedRowRender: (r) => r.explanation, rowExpandable: (r) => Boolean(r.explanation) }}
                    columns={[
                      { title: 'Cửa hàng', render: (_, r) => r.name ?? r.code },
                      { title: 'Doanh thu thuần', align: 'right', className: 'glowup-money', render: (_, r) => money(r.netRevenue) },
                      { title: 'Mốc hòa vốn', align: 'right', className: 'glowup-money', render: (_, r) => moneyOr(r.breakEvenRevenue) },
                      {
                        title: 'Đạt hòa vốn',
                        width: 190,
                        render: (_, r) => (r.achievedPercent === null ? <span className="glowup-calm">Chưa có doanh thu</span> : <Progress percent={Math.min(100, Math.round(r.achievedPercent))} format={() => pct(r.achievedPercent)} status={r.achievedPercent >= 100 ? 'success' : 'active'} size="small" />),
                      },
                      {
                        title: finished ? 'Còn thiếu' : 'Cần bán mỗi ngày còn lại',
                        align: 'right',
                        className: 'glowup-money',
                        render: (_, r) => (r.remainingToBreakEven === null ? '—' : finished ? (r.remainingToBreakEven > 0 ? money(r.remainingToBreakEven) : 'Đã đạt') : r.requiredPerRemainingDay ? money(r.requiredPerRemainingDay) : 'Đã đạt'),
                      },
                      { title: finished ? 'Kết quả cả tháng' : 'Dự kiến cuối tháng', align: 'right', className: 'glowup-money', render: (_, r) => pct(r.projectedPercentOfBreakEven) },
                      { title: 'Chỉ tiêu', align: 'right', className: 'glowup-money', render: (_, r) => (r.target ? `${money(r.target)} (${pct(r.targetAchievedPercent ?? 0)})` : 'Chưa đặt') },
                    ]}
                  />
                ),
              },
            ]}
          />
          <FormulaNote
            meta={data.meta}
            extra={
              <span>
                Chi phí cố định mỗi cửa hàng: {money(data.config.fixedCostPerStoreMonthly)} ({sourceLabel(data.config.fixedCostSource)}); hoa hồng {pct(data.config.commissionRate * 100)} ({sourceLabel(data.config.commissionSource)}). Hòa vốn = chi phí cố định ÷ (biên gộp − hoa hồng).
              </span>
            }
          />
        </>
      )}
    </div>
  )
}
