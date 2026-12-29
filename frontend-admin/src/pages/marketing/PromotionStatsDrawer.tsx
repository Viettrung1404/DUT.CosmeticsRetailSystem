import { Alert, Col, Row, Skeleton, Tag } from 'antd'
import { fmtTextDates } from '../../lib/format'
import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { apiGet, errorText, money } from '../../api/sprint5Api'
import { Explain, FormulaNote, KpiCard } from '../../components/analytics/StatBlocks'
import FormDrawer from '../../components/common/FormDrawer'

interface Stats {
  name: string
  period: { from: string; to: string; days: number; baselineFrom: string; baselineTo: string }
  orderCount: number
  unitCount: number
  discountTotal: number
  periodGrossProfit: number
  baselineGrossProfit: number
  incrementalGrossProfit: number
  roi: number | null
  explanation: string
  limitations?: string[]
  meta?: { layer?: string; formulas?: string[]; assumptions?: string[]; comparedTo?: string }
}

const day = (iso: string) => dayjs(iso).format('DD/MM/YYYY')

export default function PromotionStatsDrawer({ promotionId, onClose }: { promotionId: string | null; onClose: () => void }) {
  const [data, setData] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!promotionId) return
    let active = true
    setLoading(true)
    setError('')
    setData(null)
    apiGet<Stats>(`/admin/promotions/${promotionId}/stats`)
      .then((r) => active && setData(r))
      .catch((e) => active && setError(errorText(e)))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [promotionId])

  const profit = data ? data.incrementalGrossProfit >= 0 : false

  return (
    <FormDrawer open={Boolean(promotionId)} title={data ? `Hiệu quả: ${data.name}` : 'Hiệu quả khuyến mãi'} onCancel={onClose} footer={null} width={720}>
      {loading && <Skeleton active />}
      {error && <Alert type="error" showIcon message={error} />}
      {data && (
        <>
          <div style={{ marginBottom: 12 }}>
            <Tag color={profit ? 'success' : 'error'}>{profit ? 'Đợt có lãi' : 'Đợt lỗ'}</Tag>
            <span className="glowup-muted">
              {day(data.period.from)} – {day(data.period.to)} ({data.period.days} ngày), so với {data.period.days} ngày liền trước
            </span>
          </div>
          <Explain>{fmtTextDates(data.explanation)}</Explain>
          <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
            <Col xs={24} sm={12}>
              <KpiCard label="Lãi gộp trong đợt" value={money(data.periodGrossProfit)} note={`${data.orderCount} đơn, ${data.unitCount} sản phẩm`} />
            </Col>
            <Col xs={24} sm={12}>
              <KpiCard label={`Lãi gộp ${data.period.days} ngày trước đó`} value={money(data.baselineGrossProfit)} note="Cùng số ngày, cùng nhóm hàng" />
            </Col>
            <Col xs={24} sm={12}>
              <KpiCard label="Lãi gộp tăng thêm" value={`${data.incrementalGrossProfit >= 0 ? '+' : '−'}${money(Math.abs(data.incrementalGrossProfit))}`} note="Lãi gộp trong đợt trừ lãi gộp kỳ trước" />
            </Col>
            <Col xs={24} sm={12}>
              <KpiCard label="Tiền giảm giá đã chi" value={money(data.discountTotal)} note={data.roi === null ? undefined : `Mỗi 1đ giảm ${data.roi >= 0 ? 'thêm' : 'mất'} ${Math.abs(data.roi).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}đ lãi gộp`} />
            </Col>
          </Row>
          {data.limitations && data.limitations.length > 0 && (
            <Alert type="info" showIcon message="Giới hạn của số liệu" description={<ul style={{ margin: 0, paddingLeft: 18 }}>{data.limitations.map((l) => <li key={l}>{l}</li>)}</ul>} />
          )}
          <FormulaNote meta={data.meta} />
        </>
      )}
    </FormDrawer>
  )
}
