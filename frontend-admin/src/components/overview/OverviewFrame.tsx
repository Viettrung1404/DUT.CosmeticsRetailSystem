import { ReloadOutlined } from '@ant-design/icons'
import { Button, Segmented, Select, Space, Tag, Typography, theme } from 'antd'
import { useEffect, type PropsWithChildren, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { fmtDate } from '../../lib/format'
import { OverviewDataProvider, useReloadAll } from '../../lib/overviewData'
import { storeShort } from '../../lib/overviewFormat'
import { periodOf, useOverviewParams, type PeriodKey } from '../../lib/urlParams'
import { TrangKhung } from '../khung'
import { useStores } from './useStores'

const { Text } = Typography

interface Props {
  subTitle: string
  showPeriod?: boolean
  showStore?: boolean
  periodNote?: string
  // Chỗ dành sẵn cho nút trợ lý ở góc phải đầu trang
  assistant?: ReactNode
}

function Filters({ showPeriod, showStore }: { showPeriod: boolean; showStore: boolean }) {
  const { period, periodKey, storeId, patch } = useOverviewParams()
  const { stores: all } = useStores()
  const { pathname } = useLocation()
  // Kho tổng không bán lẻ nên chỉ xuất hiện ở trang Kho
  const stores = pathname.includes('/inventory/') ? all : all.filter((s) => s.type !== 'WAREHOUSE')
  const options: { value: string; label: string }[] = [
    { value: '7', label: '7 ngày' },
    { value: '28', label: '28 ngày' },
    { value: 'month', label: 'Tháng trước' },
  ]
  if (!periodKey) options.push({ value: 'custom', label: 'Tự chọn' })
  return (
    <Space wrap size={[12, 8]}>
      {showPeriod && (
        <>
          <Segmented
            value={periodKey ?? 'custom'}
            options={options}
            onChange={(v) => v !== 'custom' && patch({ ...periodOf(v as PeriodKey) })}
          />
          <Text type="secondary">{fmtDate(period.from)} – {fmtDate(period.to)}</Text>
        </>
      )}
      {showStore && stores.length > 1 && (
        <Select
          allowClear
          style={{ width: 210 }}
          placeholder="Tất cả cửa hàng"
          value={storeId}
          onChange={(v) => patch({ storeId: v })}
          options={stores.map((s) => ({ value: s.id, label: s.name }))}
        />
      )}
    </Space>
  )
}

function ActiveItem() {
  const { variantId, sku, name, categoryId, categoryName, storeId, patch } = useOverviewParams()
  const { stores } = useStores()
  const { token } = theme.useToken()
  const store = stores.find((s) => s.id === storeId)
  if (!variantId && !categoryId) return null
  return (
    <div style={{ marginBottom: token.margin }}>
      <Text type="secondary">Đang xem: </Text>
      {variantId && (
        <Tag closable color="processing" onClose={() => patch({ variantId: undefined, sku: undefined, name: undefined })}>
          {name ?? sku ?? 'một mặt hàng'}{store ? ` · ${storeShort(store.name)}` : ''}
        </Tag>
      )}
      {categoryId && (
        <Tag closable color="processing" onClose={() => patch({ categoryId: undefined, categoryName: undefined })}>
          Danh mục {categoryName ?? 'đã chọn'}
        </Tag>
      )}
    </div>
  )
}

function Frame({ subTitle, showPeriod = true, showStore = true, periodNote, assistant, children }: PropsWithChildren<Props>) {
  const { token } = theme.useToken()
  const reload = useReloadAll()
  const { hash } = useLocation()

  // Khối tải dần nên cuộn lại một lần nữa sau khi các khối phía trên đã có chiều cao thật
  useEffect(() => {
    if (!hash) return
    const go = () => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
    const timers = [100, 1500, 3500].map((ms) => window.setTimeout(go, ms))
    const stop = () => timers.forEach((t) => window.clearTimeout(t))
    window.addEventListener('wheel', stop, { once: true })
    return () => {
      stop()
      window.removeEventListener('wheel', stop)
    }
  }, [hash])

  return (
    <TrangKhung
      subTitle={subTitle}
      extra={
        <Space>
          <Button icon={<ReloadOutlined />} onClick={reload}>Làm mới</Button>
          {assistant}
        </Space>
      }
    >
      <div style={{ marginBottom: token.margin, display: 'flex', flexWrap: 'wrap', gap: token.marginSM, alignItems: 'center' }}>
        <Filters showPeriod={showPeriod} showStore={showStore} />
        {periodNote && <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{periodNote}</Text>}
      </div>
      <ActiveItem />
      {children}
    </TrangKhung>
  )
}

export default function OverviewFrame(props: PropsWithChildren<Props>) {
  return (
    <OverviewDataProvider>
      <Frame {...props} />
    </OverviewDataProvider>
  )
}
