import { Alert, Button, DatePicker, Drawer, Input, InputNumber, Spin, Steps, Tooltip, Typography, message, theme } from 'antd'
import type dayjs from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { apiPost, errorText } from '../../api/sprint5Api'
import { fmtDate } from '../../lib/format'
import { num, percent, shortMoney, storeShort } from '../../lib/overviewFormat'
import { reportNow } from '../../lib/reportClock'
import Table from '../common/DataTable'

const { Text } = Typography

export interface PlanItem {
  sku: string
  name: string
  have: number
  need: number
}
interface StorePlan {
  storeId: string
  storeName: string
  perDay: number
  askQty: number
  mode: 'THEM' | 'BU'
  tripDay: string | null
  arriveDay: string | null
  coverSaleDays: number | null
}
interface Group {
  categoryId: string
  name: string
  percent: number
  multiplier: number
  multiplierLow: number
  multiplierHigh: number
  multiplierSource: 'KHONG_GIAM' | 'MODEL' | 'DOT_TRUOC' | 'ADMIN' | 'CHUA_CO'
  past: { name: string; percent: number; startDay: string; days: number; multiplier: number }[]
  occasion: boolean
  learned: number
  errorPercent: number | null
  options: { percent: number; multiplier: number; units: number; profit: number }[]
  marginPercent: number
  breakEvenMultiplier: number | null
  perDay: number
  expectedUnits: number
  normalUnits: number
  profit: number
  normalProfit: number
  onHand: number
  soonExpiry: number
  warehouse: { orderQty: number; orderBy: string | null; canOrder: boolean; onHand: number; shortItems: PlanItem[] }
  accountant: { amount: number; dueDay: string | null }
  stores: StorePlan[]
  overlaps: string[]
}
interface Preview {
  days: number
  groups: Group[]
}
interface Choice {
  percent: number
  multiplier?: number
}
interface Edits {
  orderQty: Record<string, number>
  askQty: Record<string, number>
}

const NO_EDITS: Edits = { orderQty: {}, askQty: {} }

export function ItemList({ items }: { items: PlanItem[] }) {
  return (
    <Table<PlanItem>
      noIndex
      size="small"
      rowKey="sku"
      pagination={false}
      dataSource={items}
      columns={[
        { title: 'Sản phẩm', render: (_, i) => <><div>{i.name}</div><Text type="secondary">{i.sku}</Text></> },
        { title: 'Đang có và đang về', dataIndex: 'have', align: 'right', render: (v: number) => num(v) },
        { title: 'Cần', dataIndex: 'need', align: 'right', render: (v: number) => num(v) },
      ]}
    />
  )
}

function Verdict({ g }: { g: Group }) {
  if (g.percent === 0) return <Text type="secondary">Không giảm</Text>
  if (g.breakEvenMultiplier === null) return <Text type="danger">Giảm mức này là bán bằng hoặc dưới giá vốn</Text>
  const diff = g.profit - g.normalProfit
  return (
    <div>
      <Text type={diff >= 0 ? 'success' : 'danger'}>{diff >= 0 ? 'Lãi hơn' : 'Lãi kém'} {shortMoney(Math.abs(diff))} so với không giảm</Text>
      <div><Text type="secondary">Phải bán gấp {num(g.breakEvenMultiplier)} lần mới giữ được lãi</Text></div>
    </div>
  )
}

function sourceText(g: Group) {
  if (g.multiplierSource === 'CHUA_CO') return 'Chưa có đợt nào để so, hãy tự nhập'
  if (g.multiplierSource === 'ADMIN') return 'Số bạn nhập'
  const range = `${num(g.multiplierLow)}–${num(g.multiplierHigh)} lần`
  return g.multiplierSource === 'MODEL' ? `Thường trong khoảng ${range}` : `Theo ${g.past.length} đợt giống nhất: ${range}`
}

// So lãi của từng mức giảm trong cùng những ngày đã chọn, bấm để dùng
function OptionTable({ g, onPick }: { g: Group; onPick: (percent: number) => void }) {
  const best = Math.max(g.normalProfit, ...g.options.map((o) => o.profit))
  return (
    <Table<Group['options'][number]>
      noIndex
      size="small"
      rowKey="percent"
      pagination={false}
      dataSource={[{ percent: 0, multiplier: 1, units: g.normalUnits, profit: g.normalProfit }, ...g.options]}
      columns={[
        { title: 'Mức giảm', render: (_, o) => (o.percent === 0 ? 'Không giảm' : `Giảm ${num(o.percent)}%`) },
        { title: 'Dự kiến bán gấp', align: 'right', render: (_, o) => `${num(o.multiplier)} lần` },
        { title: 'Số bán cả đợt', align: 'right', render: (_, o) => `${num(o.units)} cái` },
        { title: 'Lãi gộp', align: 'right', render: (_, o) => <Text type={o.profit < 0 ? 'danger' : undefined}>{shortMoney(o.profit)}{o.profit === best ? ' (cao nhất)' : ''}</Text> },
        { title: '', align: 'right', render: (_, o) => <Button size="small" disabled={o.percent === g.percent} onClick={() => onPick(o.percent)}>Chọn mức này</Button> },
      ]}
    />
  )
}

// Hai bước: chọn mức giảm từng nhóm hàng, rồi xem và sửa phần việc của từng vai trò trước khi gửi
export default function PromotionPlanEditor({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { token } = theme.useToken()
  const [msg, holder] = message.useMessage()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [days, setDays] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [edits, setEdits] = useState<Edits>(NO_EDITS)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const latest = useRef(0)

  const range = days ? { startDay: days[0].format('YYYY-MM-DD'), endDay: days[1].format('YYYY-MM-DD') } : null
  const startDay = range?.startDay
  const endDay = range?.endDay

  // Đổi ngày, mức giảm hay hệ số thì tính lại; chỉ nhận kết quả của lần gọi cuối
  useEffect(() => {
    if (!startDay || !endDay) return
    const call = ++latest.current
    setLoading(true)
    const timer = window.setTimeout(() => {
      apiPost<Preview>('/admin/promotion-plans/preview', { startDay, endDay, groups: Object.entries(choices).map(([categoryId, c]) => ({ categoryId, ...c })) })
        .then((r) => { if (call === latest.current) { setPreview(r); setError(null); setEdits(NO_EDITS) } })
        .catch((e) => { if (call === latest.current) setError(errorText(e)) })
        .finally(() => { if (call === latest.current) setLoading(false) })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [startDay, endDay, choices])

  const choose = (id: string, change: Partial<Choice>) => setChoices((all) => ({ ...all, [id]: { ...(all[id] ?? { percent: 0 }), ...change } }))
  const groups = preview?.groups ?? []
  const discounted = groups.filter((g) => g.percent > 0)
  const busyGroup = discounted.find((g) => g.overlaps.length > 0)
  const ready = Boolean(range && preview && !loading && !error && discounted.length > 0 && !busyGroup && name.trim().length >= 2)

  const send = async () => {
    if (!range) return
    setSending(true)
    try {
      await apiPost('/admin/promotion-plans', {
        name: name.trim(),
        note: note.trim() || undefined,
        ...range,
        groups: discounted.map((g) => ({
          categoryId: g.categoryId,
          percent: g.percent,
          multiplier: choices[g.categoryId]?.multiplier,
          orderQty: edits.orderQty[g.categoryId],
          stores: g.stores.flatMap((s) => {
            const askQty = edits.askQty[`${g.categoryId}|${s.storeId}`]
            return askQty === undefined ? [] : [{ storeId: s.storeId, askQty }]
          }),
        })),
      })
      msg.success('Đã gửi đợt khuyến mãi')
      onSent()
    } catch (e) {
      msg.error(errorText(e))
    } finally {
      setSending(false)
    }
  }

  const stores = discounted[0]?.stores ?? []
  const tripText = (s: StorePlan) => (s.arriveDay ? `chuyến ${fmtDate(s.tripDay)}, tới sáng ${fmtDate(s.arriveDay)}` : 'không còn chuyến nào tới kịp')

  return (
    <Drawer
      open
      title="Lập đợt khuyến mãi"
      onClose={onClose}
      size={980}
      styles={{ wrapper: { maxWidth: '96vw' } }}
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: token.marginXS }}>
          {step === 1 && <Button onClick={() => setStep(0)}>Quay lại</Button>}
          {step === 0 ? (
            <Button type="primary" disabled={!ready} onClick={() => setStep(1)}>Xem phần của từng vai trò</Button>
          ) : (
            <Button type="primary" loading={sending} disabled={!ready} onClick={() => void send()}>Gửi cho các vai trò</Button>
          )}
        </div>
      }
    >
      {holder}
      <div style={{ display: 'grid', gap: token.margin }}>
        <Steps size="small" current={step} items={[{ title: 'Chọn mức giảm' }, { title: 'Phần của từng vai trò' }]} />
        {error && <Alert type="warning" showIcon title={error} />}
        {step === 0 && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.margin }}>
              <label style={{ display: 'grid', gap: token.marginXXS, flex: '1 1 280px' }}>
                <Text>Tên đợt</Text>
                <Input maxLength={150} value={name} placeholder="Ví dụ: Khuyến mãi cuối năm" onChange={(e) => setName(e.target.value)} />
              </label>
              <label style={{ display: 'grid', gap: token.marginXXS }}>
                <Text>Từ ngày – đến hết ngày</Text>
                <DatePicker.RangePicker
                  value={days}
                  format="DD/MM/YYYY"
                  defaultPickerValue={[reportNow(), reportNow()]}
                  disabledDate={(d) => !d.isAfter(reportNow(), 'day')}
                  onChange={(v) => setDays(v?.[0] && v[1] ? [v[0], v[1]] : null)}
                />
              </label>
            </div>
            {!range && <Text type="secondary">Chọn ngày để hệ thống tính số bán, lãi và hàng cần chuẩn bị.</Text>}
            {range && (
              <Spin spinning={loading}>
                <Table<Group>
                  noIndex
                  size="small"
                  rowKey="categoryId"
                  pagination={false}
                  scroll={{ x: 860 }}
                  dataSource={groups}
                  expandable={{
                    rowExpandable: (g) => g.options.length > 0,
                    expandedRowRender: (g) => <OptionTable g={g} onPick={(p) => choose(g.categoryId, { percent: p, multiplier: undefined })} />,
                  }}
                  columns={[
                    {
                      title: 'Nhóm hàng',
                      render: (_, g) => (
                        <div>
                          <Text strong>{g.name}</Text>
                          <div><Text type="secondary">Lãi {percent(g.marginPercent, 0)} giá bán</Text></div>
                          <div><Text type="secondary">Tồn {num(g.onHand)} cái, {num(g.soonExpiry)} cái còn dưới 6 tháng hạn</Text></div>
                        </div>
                      ),
                    },
                    {
                      title: 'Giảm',
                      width: 110,
                      render: (_, g) => (
                        <InputNumber min={0} max={90} precision={0} suffix="%" style={{ width: 90 }} value={choices[g.categoryId]?.percent ?? 0} onChange={(v) => choose(g.categoryId, { percent: v ?? 0, multiplier: undefined })} />
                      ),
                    },
                    {
                      title: 'Dự kiến bán gấp',
                      width: 220,
                      render: (_, g) =>
                        g.percent === 0 ? '–' : (
                          <div>
                            <InputNumber min={1} max={20} step={0.1} decimalSeparator="," suffix="lần" style={{ width: 110 }} value={choices[g.categoryId]?.multiplier ?? g.multiplier} onChange={(v) => choose(g.categoryId, { multiplier: v ?? undefined })} />
                            <div>
                              <Tooltip title={g.past.map((p) => <div key={p.name}>{p.name}: giảm {num(p.percent)}%, {p.days} ngày, gấp {num(p.multiplier, 2)} lần</div>)}>
                                <Text type="secondary">
                                  {sourceText(g)}
                                </Text>
                              </Tooltip>
                            </div>
                          </div>
                        ),
                    },
                    {
                      title: 'Số bán cả đợt',
                      align: 'right',
                      width: 130,
                      render: (_, g) => <div>{num(g.expectedUnits)} cái<div><Text type="secondary">thường {num(g.perDay * (preview?.days ?? 1), 0)}</Text></div></div>,
                    },
                    { title: 'Lãi gộp', width: 230, render: (_, g) => <Verdict g={g} /> },
                  ]}
                />
              </Spin>
            )}
            {groups[0]?.occasion && <Alert type="info" showIcon title="Những ngày này là dịp lễ: không giảm giá khách cũng mua nhiều hơn ngày thường. Phần lãi hơn so với không giảm vì vậy có thể thấp hơn số đang hiện." />}
            {busyGroup && <Alert type="warning" showIcon title={`Nhóm ${busyGroup.name} đang có chương trình "${busyGroup.overlaps[0]}" trùng ngày. Tắt chương trình đó hoặc chọn ngày khác.`} />}
            {groups.length > 0 && (
              <Text type="secondary">
                Bấm dấu cộng ở đầu dòng để so lãi của từng mức giảm.
                {groups[0].learned > 0 && ` Số lần bán do hệ thống học từ ${num(groups[0].learned)} lần giảm giá trước của các nhóm hàng, đợt mới xong là tự học thêm.`}
                {groups[0].errorPercent !== null && ` Thử lại trên các đợt gần đây, số đoán lệch trung bình ${num(groups[0].errorPercent)}%.`}
                {' '}Hệ thống chỉ gợi ý, bạn quyết mức giảm.
              </Text>
            )}
          </>
        )}
        {step === 1 && (
          <>
            <Text>Các số dưới đây do hệ thống tính. Sửa số nào cần sửa, thêm lời dặn rồi gửi; mỗi vai trò chỉ thấy phần của mình.</Text>
            <Table<Group>
              noIndex
              size="small"
              rowKey="categoryId"
              pagination={false}
              dataSource={discounted}
              columns={[
                { title: 'Kho tổng', render: (_, g) => <Text strong>{g.name}</Text> },
                {
                  title: 'Đặt thêm',
                  render: (_, g) =>
                    g.warehouse.canOrder ? (
                      <InputNumber min={0} precision={0} suffix="cái" style={{ width: 130 }} value={edits.orderQty[g.categoryId] ?? g.warehouse.orderQty} onChange={(v) => setEdits((e) => ({ ...e, orderQty: { ...e.orderQty, [g.categoryId]: v ?? 0 } }))} />
                    ) : 'Không kịp đặt, dùng hàng có sẵn',
                },
                { title: 'Hạn đặt', render: (_, g) => (g.warehouse.canOrder ? fmtDate(g.warehouse.orderBy) : '–') },
                { title: 'Kho đang còn', align: 'right', render: (_, g) => `${num(g.warehouse.onHand)} cái` },
                { title: 'Mã có thể hết', align: 'right', render: (_, g) => num(g.warehouse.shortItems.length) },
              ]}
            />
            <Table<StorePlan>
              noIndex
              size="small"
              rowKey="storeId"
              pagination={false}
              dataSource={stores}
              columns={[
                { title: 'Cửa hàng', render: (_, s) => <div><Text strong>{storeShort(s.storeName)}</Text><div><Text type="secondary">{tripText(s)}</Text></div></div> },
                ...discounted.map((g) => ({
                  title: `Xin thêm ${g.name}`,
                  key: g.categoryId,
                  render: (_: unknown, row: StorePlan) => {
                    const s = g.stores.find((x) => x.storeId === row.storeId)
                    const key = `${g.categoryId}|${row.storeId}`
                    return s?.tripDay ? (
                      <InputNumber min={0} precision={0} suffix="cái" style={{ width: 120 }} value={edits.askQty[key] ?? s.askQty} onChange={(v) => setEdits((e) => ({ ...e, askQty: { ...e.askQty, [key]: v ?? 0 } }))} />
                    ) : s?.coverSaleDays != null ? `Đang có đủ khoảng ${num(s.coverSaleDays)} ngày bán` : '–'
                  },
                })),
              ]}
            />
            <Text>
              <Text strong>Kế toán: </Text>
              {discounted.some((g) => (edits.orderQty[g.categoryId] ?? g.warehouse.orderQty) > 0) ? 'tiền đơn mua tăng thêm và hạn trả được tính theo số kho đặt thêm ở trên.' : 'đợt này không có đơn mua mới.'}
            </Text>
            <label style={{ display: 'grid', gap: token.marginXXS }}>
              <Text>Lời dặn (không bắt buộc)</Text>
              <Input.TextArea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: ưu tiên bán lô sắp hết hạn trước" />
            </label>
          </>
        )}
      </div>
    </Drawer>
  )
}
