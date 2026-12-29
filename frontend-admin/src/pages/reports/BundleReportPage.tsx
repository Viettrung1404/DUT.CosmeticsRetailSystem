import { ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Col, DatePicker, Row, Skeleton, Space, Typography } from 'antd'
import dayjs from 'dayjs'
import { reportNow } from '../../lib/reportClock'
import { urlParam, urlRange } from '../../lib/urlParams'
import { useCallback, useEffect, useState } from 'react'
import { getBundleReport, type BundleReport, type BundleReportRow } from '../../api/bundlesApi'
import { errorText, money } from '../../api/sprint4Api'
import { Explain, KpiCard, StoreSelect } from '../../components/analytics/StatBlocks'
import Table from '../../components/common/DataTable'
import PageTitle from '../../components/common/PageTitle'
import { fmtTextDates } from '../../lib/format'

const { Text } = Typography

export default function BundleReportPage() {
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs]>(() => urlRange() ?? [reportNow().subtract(29, 'day'), reportNow()])
  const [storeId, setStoreId] = useState(() => urlParam('storeId'))
  const [data, setData] = useState<BundleReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await getBundleReport({ from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD'), storeId }))
    } catch (e) {
      setData(null)
      setError(errorText(e))
    } finally {
      setLoading(false)
    }
  }, [range, storeId])
  useEffect(() => {
    void load()
  }, [load])

  const totals = data?.totals
  const margin = totals && totals.revenue > 0 ? (totals.grossProfit / totals.revenue) * 100 : null

  return (
    <div>
      <div className="glowup-page-header">
        <div>
          <PageTitle />
          <Text className="glowup-page-subtitle">Mỗi combo bán được bao nhiêu lần, thu về bao nhiêu và lãi gộp bao nhiêu.</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
          Làm mới
        </Button>
      </div>
      <div className="glowup-filter-row">
        <Space wrap>
          <DatePicker.RangePicker
            allowClear={false}
            format="DD/MM/YYYY"
            value={range}
            onChange={(v) => v && v[0] && v[1] && setRange([v[0], v[1]])}
          />
          <StoreSelect value={storeId} onChange={setStoreId} />
        </Space>
      </div>
      {error && <Alert showIcon type="error" message={error} style={{ marginBottom: 16 }} />}
      {loading && <Skeleton active paragraph={{ rows: 3 }} />}
      {!loading && data && (
        <>
          <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
            <Col xs={12} xl={6}>
              <KpiCard label="Số combo đã bán" value={(totals?.bundlesSold ?? 0).toLocaleString('vi-VN')} />
            </Col>
            <Col xs={12} xl={6}>
              <KpiCard label="Doanh thu combo" value={money(totals?.revenue)} />
            </Col>
            <Col xs={12} xl={6}>
              <KpiCard label="Giá vốn" value={money(totals?.cost)} />
            </Col>
            <Col xs={12} xl={6}>
              <KpiCard label="Lãi gộp" value={money(totals?.grossProfit)} note={margin === null ? undefined : `Biên ${margin.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`} />
            </Col>
          </Row>
          <Explain>{fmtTextDates(data.explanation)}</Explain>
          <Card className="glowup-table-card">
            <Table<BundleReportRow>
              rowKey="bundleId"
              dataSource={data.bundles}
              pagination={{ pageSize: 15, hideOnSinglePage: true }}
              scroll={{ x: 800 }}
              locale={{ emptyText: 'Chưa bán combo nào trong khoảng này' }}
              columns={[
                { title: 'Mã', dataIndex: 'code', width: 160 },
                { title: 'Combo', dataIndex: 'name' },
                { title: 'Số combo bán', dataIndex: 'bundlesSold', align: 'right', className: 'glowup-money' },
                { title: 'Doanh thu', dataIndex: 'revenue', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                { title: 'Giá vốn', dataIndex: 'cost', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                { title: 'Lãi gộp', dataIndex: 'grossProfit', align: 'right', className: 'glowup-money', render: (v: number) => money(v) },
                {
                  title: 'Biên lãi',
                  dataIndex: 'grossMargin',
                  align: 'right',
                  render: (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`),
                },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  )
}
