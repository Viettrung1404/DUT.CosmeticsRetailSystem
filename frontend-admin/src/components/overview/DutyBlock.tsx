import { ExclamationCircleFilled, WarningFilled } from '@ant-design/icons'
import { Button, Drawer, Typography, theme } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useOverviewData } from '../../lib/overviewData'
import { num } from '../../lib/overviewFormat'
import { canOpen } from '../../lib/urlParams'
import { useItemLinks } from './itemLinks'
import OverviewBlock, { RowLink } from './OverviewBlock'
import { useStores } from './useStores'

const { Text } = Typography

export type Duty = 'ADMIN' | 'MANAGER' | 'WAREHOUSE' | 'ACCOUNTANT'
interface TaskItem {
  key: string
  title: string
  sub?: string
  lines: string[]
  productId?: string
  productVariantId?: string
  sku?: string
  storeId?: string
  link?: string
  noTransfer?: boolean
}
interface Task {
  code: string
  level: 'GAP' | 'CHU_Y'
  count: number
  label: string
  detail: string
  inProgress?: number
  link?: string
  items?: TaskItem[]
}
export interface DutyReport {
  duty: Duty | null
  tasks: Task[]
  stores: { storeId: string; storeName: string; isWarehouse: boolean; shortage: number; urgentBatches: number; pendingOrders: number | null; displayed: number; expiringSoon: number; lateOrders: number }[]
}

export const useDuty = () => useOverviewData<DutyReport>('/admin/dashboard/tasks', undefined, 0)

function ItemActions({ code, item }: { code: string; item: TaskItem }) {
  const links = useItemLinks()
  const { warehouse } = useStores()
  if (item.link) return <RowLink to={item.link}>Mở</RowLink>
  if (!item.productVariantId) return null
  const target = { productVariantId: item.productVariantId, productId: item.productId, sku: item.sku ?? '', productName: item.title }
  return (
    <>
      <RowLink to={links.stock(target, item.storeId)}>Xem tồn từng nơi</RowLink>
      {code === 'CLEARANCE_DECISION' && <RowLink to={links.promotion(target)}>Tạo khuyến mãi</RowLink>}
      {code === 'STORE_SHORTAGE' && !item.noTransfer && <RowLink to={links.transfer(target, item.storeId, warehouse?.id)}>Lập phiếu xin hàng</RowLink>}
      {(code === 'WAREHOUSE_REORDER' || code === 'NO_SOURCE') && <RowLink to={links.purchase(target, warehouse?.id)}>Lập đơn mua</RowLink>}
    </>
  )
}

function TaskCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { token } = theme.useToken()
  const urgent = task.level === 'GAP'
  const color = urgent ? token.colorError : token.colorWarning
  const Icon = urgent ? ExclamationCircleFilled : WarningFilled
  return (
    <div
      style={{
        background: urgent ? token.colorErrorBg : token.colorWarningBg,
        border: `1px solid ${urgent ? token.colorErrorBorder : token.colorWarningBorder}`,
        borderRadius: token.borderRadiusLG,
        padding: `${token.paddingSM}px ${token.padding}px`,
        display: 'grid',
        gap: token.marginXXS,
        alignContent: 'start',
        justifyItems: 'start',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: token.marginSM, color }}>
        <Icon style={{ fontSize: token.fontSizeXL }} />
        <span style={{ fontSize: token.fontSizeHeading2, fontWeight: token.fontWeightStrong, lineHeight: 1.1 }}>{num(task.count)}</span>
      </div>
      <Text strong>{task.label}</Text>
      <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{task.detail}</Text>
      {Boolean(task.inProgress) && <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>Ngoài ra {num(task.inProgress)} đang xử lý.</Text>}
      {task.items ? (
        <Button type="link" size="small" style={{ padding: 0, fontWeight: 600 }} onClick={onOpen}>Xem danh sách</Button>
      ) : (
        task.link && canOpen(task.link) && <Link to={task.link} style={{ fontWeight: 600 }}>Mở để xử lý</Link>
      )}
    </div>
  )
}

// Việc của vai trò đang đăng nhập; nơi duy nhất trên trang dùng màu cảnh báo
export default function DutyBlock() {
  const { token } = theme.useToken()
  const q = useDuty()
  const [open, setOpen] = useState<Task | null>(null)
  if (!q.data) return <OverviewBlock title="Việc của tôi" sources={[q]} skeletonRows={2} />
  if (!q.data.duty) return null
  const active = q.data.tasks.filter((t) => t.count > 0).sort((a, b) => Number(b.level === 'GAP') - Number(a.level === 'GAP'))
  const waiting = q.data.tasks.filter((t) => t.count === 0 && t.inProgress)
  const title = q.data.duty === 'ADMIN' ? 'Cần bạn quyết' : 'Việc của tôi'
  return (
    <section aria-label={title}>
      <div role="heading" aria-level={2} style={{ marginBottom: token.marginSM, fontSize: token.fontSizeLG + 2, fontWeight: 700 }}>{title}</div>
      {active.length === 0 ? (
        <Text type="secondary">Hiện không có việc nào chờ bạn.</Text>
      ) : (
        <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
          {active.map((t) => <TaskCard key={t.code} task={t} onOpen={() => setOpen(t)} />)}
        </div>
      )}
      {waiting.map((t) => (
        <div key={t.code} style={{ marginTop: token.marginXS }}>
          <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{t.label}: {num(t.inProgress)} đang xử lý, không còn việc mới.</Text>
        </div>
      ))}
      <Drawer title={open ? `${open.label} (${num(open.count)})` : ''} open={Boolean(open)} onClose={() => setOpen(null)} size={560} styles={{ wrapper: { maxWidth: '96vw' } }}>
        {open && <Text type="secondary">{open.detail}</Text>}
        {open?.items?.map((item) => (
          <div key={item.key} style={{ display: 'grid', gap: token.marginXXS, padding: `${token.paddingSM}px 0`, borderBottom: `1px solid ${token.colorBorderSecondary}` }}>
            <Text strong>{item.title}</Text>
            {item.sub && <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{item.sub}</Text>}
            {item.lines.map((line) => <Text key={line}>{line}</Text>)}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.margin }}><ItemActions code={open.code} item={item} /></div>
          </div>
        ))}
      </Drawer>
    </section>
  )
}
