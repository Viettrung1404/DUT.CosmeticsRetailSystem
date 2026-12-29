import { Button, Collapse, DatePicker, Modal, Popconfirm, Tag, Typography, message, theme } from 'antd'
import dayjs from 'dayjs'
import { useState } from 'react'
import { apiPut, errorText } from '../../api/sprint5Api'
import { fmtDate } from '../../lib/format'
import { useOverviewData } from '../../lib/overviewData'
import { num, percent, storeShort } from '../../lib/overviewFormat'
import { reportNow } from '../../lib/reportClock'
import OverviewBlock from './OverviewBlock'
import PromotionPlanEditor, { ItemList, type PlanItem } from './PromotionPlanEditor'
import { can } from './useStores'

const { Text } = Typography

interface Line {
  key: string
  action: string
  purpose?: string
  reason?: string
  target: number
  progress?: number
  items?: PlanItem[]
}
interface Section {
  role: 'WAREHOUSE' | 'MANAGER' | 'ACCOUNTANT'
  title: string
  storeId?: string
  lines: Line[]
}
interface Brief {
  id: string
  name: string
  startDay: string
  endDay: string
  status: 'SENT' | 'CANCELLED'
  running: boolean
  note: string | null
  changeNote: string | null
  discounts: { name: string; percent: number }[]
  sections: Section[]
  canManage: boolean
}

const progressVerb = { WAREHOUSE: 'Đã lập đơn mua', MANAGER: 'Đã xin', ACCOUNTANT: 'Kho đã lập đơn mua' }

function LineRow({ line, role }: { line: Line; role: Section['role'] }) {
  const { token } = theme.useToken()
  const done = (line.progress ?? 0) >= line.target
  return (
    <div style={{ display: 'grid', gap: token.marginXXS, padding: `${token.paddingXS}px 0`, borderTop: `1px solid ${token.colorBorderSecondary}` }}>
      <Text strong>{line.action}</Text>
      {line.purpose && <Text>Để: {line.purpose}</Text>}
      {line.reason && <Text type="secondary">Vì: {line.reason}</Text>}
      {line.target > 0 && (
        <span>
          <Tag color={done ? 'green' : 'warning'}>{progressVerb[role]} {num(line.progress ?? 0)} / {num(line.target)} cái</Tag>
        </span>
      )}
      {Boolean(line.items?.length) && (
        <Collapse
          ghost
          size="small"
          styles={{ header: { padding: 0 }, body: { paddingInline: 0 } }}
          items={[{ key: 'items', label: role === 'MANAGER' ? 'Xem mã cần xin' : 'Xem mã có thể hết', children: <ItemList items={line.items ?? []} /> }]}
        />
      )}
    </div>
  )
}

function PlanCard({ plan, onChanged }: { plan: Brief; onChanged: () => void }) {
  const { token } = theme.useToken()
  const [msg, holder] = message.useMessage()
  const [moving, setMoving] = useState(false)
  const [days, setDays] = useState<[dayjs.Dayjs, dayjs.Dayjs]>([dayjs(plan.startDay), dayjs(plan.endDay)])
  const [busy, setBusy] = useState(false)
  const cancelled = plan.status === 'CANCELLED'
  const waiting = plan.sections.filter((s) => s.role !== 'ACCOUNTANT' && s.lines.some((l) => l.target > (l.progress ?? 0)))
  const run = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await job()
      msg.success(done)
      setMoving(false)
      onChanged()
    } catch (e) {
      msg.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ display: 'grid', gap: token.marginXS }}>
      {holder}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXS, alignItems: 'center' }}>
        <Text strong style={{ fontSize: token.fontSizeLG }}>{plan.name}</Text>
        <Text>{plan.startDay === plan.endDay ? fmtDate(plan.startDay) : `${fmtDate(plan.startDay)} – ${fmtDate(plan.endDay)}`}</Text>
        {cancelled ? <Tag color="error">Đã hủy</Tag> : plan.running && <Tag color="green">Đang chạy</Tag>}
        {!cancelled && plan.discounts.map((d) => <Tag key={d.name}>{d.name} −{percent(d.percent)}</Tag>)}
        {plan.canManage && !cancelled && (
          <span style={{ marginInlineStart: 'auto', display: 'flex', gap: token.marginXS }}>
            {!plan.running && <Button size="small" onClick={() => setMoving(true)}>Đổi ngày</Button>}
            <Popconfirm
              title="Hủy đợt này?"
              description="Mọi chương trình trong đợt sẽ tắt. Đơn mua đã gửi vẫn giữ nguyên."
              okText="Hủy đợt"
              cancelText="Để lại"
              onConfirm={() => run(() => apiPut(`/admin/promotion-plans/${plan.id}/cancel`), 'Đã hủy đợt khuyến mãi')}
            >
              <Button size="small" danger loading={busy}>Hủy đợt</Button>
            </Popconfirm>
          </span>
        )}
      </div>
      {plan.changeNote && <Text type="warning">{plan.changeNote}</Text>}
      {plan.note && !cancelled && <Text>Lời dặn: {plan.note}</Text>}
      {plan.canManage && !cancelled && (
        <Text type={waiting.length ? undefined : 'success'}>
          {waiting.length ? `Chưa chuẩn bị xong: ${waiting.map((s) => storeShort(s.title)).join(', ')}.` : 'Mọi nơi đã chuẩn bị xong.'}
        </Text>
      )}
      {plan.canManage && plan.sections.length > 0 ? (
        <Collapse
          size="small"
          items={plan.sections.map((s) => ({ key: s.title, label: storeShort(s.title), children: s.lines.map((l) => <LineRow key={l.key} line={l} role={s.role} />) }))}
        />
      ) : (
        plan.sections.map((s) => (
          <div key={s.title}>
            {plan.sections.length > 1 && <Text type="secondary">{s.title}</Text>}
            {s.lines.map((l) => <LineRow key={l.key} line={l} role={s.role} />)}
          </div>
        ))
      )}
      <Modal
        open={moving}
        title={`Đổi ngày: ${plan.name}`}
        okText="Đổi ngày"
        cancelText="Đóng"
        confirmLoading={busy}
        onCancel={() => setMoving(false)}
        onOk={() => run(() => apiPut(`/admin/promotion-plans/${plan.id}/dates`, { startDay: days[0].format('YYYY-MM-DD'), endDay: days[1].format('YYYY-MM-DD') }), 'Đã đổi ngày và tính lại phần chuẩn bị')}
      >
        <div style={{ display: 'grid', gap: token.marginSM }}>
          <DatePicker.RangePicker
            value={days}
            format="DD/MM/YYYY"
            allowClear={false}
            disabledDate={(d) => !d.isAfter(reportNow(), 'day')}
            onChange={(v) => v?.[0] && v[1] && setDays([v[0], v[1]])}
          />
          <Text type="secondary">Phần chuẩn bị của từng vai trò được tính lại theo ngày mới; các số đã sửa tay sẽ mất.</Text>
        </div>
      </Modal>
    </div>
  )
}

// Vai trò khác chỉ thấy khối khi có đợt; Admin luôn thấy để lập đợt mới
export default function PromotionPlanBlock() {
  const { token } = theme.useToken()
  const q = useOverviewData<Brief[]>('/admin/promotion-plans/upcoming', undefined, 1)
  const [editing, setEditing] = useState(false)
  const manage = can('MARKETING_PROMO_MANAGE')
  const plans = q.data ?? []
  if (!manage && plans.length === 0) return null
  return (
    <>
      <OverviewBlock
        title="Đợt khuyến mãi sắp tới"
        hint={manage ? 'mỗi vai trò chỉ thấy phần của mình' : 'phần bạn cần chuẩn bị'}
        sources={[q]}
        skeletonRows={2}
        notes={plans.length > 0 ? ['Số cần chuẩn bị tính lúc Admin gửi đợt. Số đã lập là đơn mua hoặc phiếu xin hàng của đúng nhóm hàng, tạo từ sau lúc đó.'] : []}
      >
        {plans.length === 0 && <Text type="secondary">Chưa có đợt nào sắp tới.</Text>}
        {plans.map((p, i) => (
          <div key={p.id} style={i ? { borderTop: `1px solid ${token.colorBorder}`, paddingTop: token.padding } : undefined}>
            <PlanCard plan={p} onChanged={q.reload} />
          </div>
        ))}
        {manage && <div><Button type="primary" onClick={() => setEditing(true)}>Lập đợt khuyến mãi</Button></div>}
      </OverviewBlock>
      {editing && <PromotionPlanEditor onClose={() => setEditing(false)} onSent={() => { setEditing(false); q.reload() }} />}
    </>
  )
}
