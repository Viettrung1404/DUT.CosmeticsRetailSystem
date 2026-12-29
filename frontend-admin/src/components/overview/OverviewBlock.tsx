import { ProCard } from '@ant-design/pro-components'
import { Alert, Button, Collapse, Empty, Skeleton, Tag, Typography, theme } from 'antd'
import type { PropsWithChildren, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { canOpen } from '../../lib/urlParams'
import type { Loaded } from '../../lib/overviewData'

const { Text } = Typography

export interface BlockAction {
  label: string
  to: string
}
export interface Conclusion {
  kind: 'suggest' | 'watch' | 'rule'
  text: ReactNode
}
export const suggest = (text: ReactNode): Conclusion => ({ kind: 'suggest', text })
export const watch = (text: ReactNode): Conclusion => ({ kind: 'watch', text })

const kindLabel = { suggest: 'Đề xuất', watch: 'Theo dõi thêm', rule: 'Bắt buộc' }
const kindColor = { suggest: 'processing', watch: 'default', rule: 'error' }

export function ConclusionLine({ value }: { value: Conclusion }) {
  const { token } = theme.useToken()
  return (
    <div style={{ display: 'flex', gap: token.marginXS, alignItems: 'baseline' }}>
      <Tag color={kindColor[value.kind]} variant="filled" style={{ marginInlineEnd: 0, flex: 'none' }}>
        {kindLabel[value.kind]}
      </Tag>
      <Text>{value.text}</Text>
    </div>
  )
}

interface Props {
  id?: string
  title: string
  hint?: ReactNode
  sources?: Pick<Loaded<unknown>, 'data' | 'loading' | 'error' | 'forbidden' | 'reload'>[]
  empty?: string | false | null
  insight?: ReactNode
  conclusion?: Conclusion | null
  actions?: (BlockAction | false | null | undefined)[]
  detail?: string
  notes?: ReactNode[]
  skeletonRows?: number
}

// Mẫu chung của một khối: số + mốc so → một câu tri thức → một dòng kết luận → nút sang chỗ xử lý
export default function OverviewBlock({ id, title, hint, sources = [], empty, insight, conclusion, actions = [], detail, notes = [], skeletonRows = 4, children }: PropsWithChildren<Props>) {
  const { token } = theme.useToken()
  const missing = sources.filter((s) => s.data === undefined)
  const firstLoad = missing.some((s) => s.loading)
  const failed = missing.find((s) => s.error)
  const stale = sources.find((s) => s.data !== undefined && s.error)
  const retry = () => sources.forEach((s) => s.error && s.reload())
  const usable = actions.filter((a): a is BlockAction => Boolean(a) && canOpen((a as BlockAction).to))
  const ready = !firstLoad && !failed && !empty

  return (
    <ProCard
      id={id}
      title={title}
      subTitle={hint}
      variant="outlined"
      extra={detail && canOpen(detail) ? <Link to={detail}>Xem chi tiết</Link> : undefined}
      style={{ height: '100%', scrollMarginTop: token.marginLG }}
      styles={{ body: { display: 'flex', flexDirection: 'column', gap: token.margin } }}
    >
      {firstLoad && <Skeleton active paragraph={{ rows: skeletonRows }} title={false} />}
      {!firstLoad && failed && (
        <Alert
          type={failed.forbidden ? 'info' : 'warning'}
          showIcon
          title={failed.forbidden ? 'Tài khoản này chưa được cấp quyền xem số liệu của khối.' : `Không tải được khối này. ${failed.error}`}
          action={failed.forbidden ? undefined : <Button size="small" onClick={retry}>Thử lại</Button>}
        />
      )}
      {!firstLoad && !failed && empty && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} style={{ margin: 0 }} />}
      {ready && (
        <>
          {stale && <Text type="warning">Chưa làm mới được, đang hiện số liệu lần tải trước.</Text>}
          {children}
          {(insight || conclusion || usable.length > 0) && (
            <div style={{ display: 'grid', gap: token.marginXS, marginTop: 'auto' }}>
              {insight && <Text>{insight}</Text>}
              {conclusion && <ConclusionLine value={conclusion} />}
              {usable.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginXS, marginTop: token.marginXXS }}>
                  {usable.map((a) => (
                    <Link key={a.label} to={a.to}>
                      <Button size="small">{a.label}</Button>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
          {notes.filter(Boolean).length > 0 && (
            <Collapse
              ghost
              size="small"
              styles={{ header: { padding: 0 }, body: { paddingInline: 0, paddingBottom: 0 } }}
              items={[
                {
                  key: 'notes',
                  label: <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>Cách tính và giả định</Text>,
                  children: (
                    <div style={{ display: 'grid', gap: token.marginXXS }}>
                      {notes.filter(Boolean).map((n, i) => (
                        <Text key={i} type="secondary" style={{ fontSize: token.fontSizeSM }}>{n}</Text>
                      ))}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </>
      )}
    </ProCard>
  )
}

export function StatRow({ children, min = 150 }: PropsWithChildren<{ min?: number }>) {
  const { token } = theme.useToken()
  return <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` }}>{children}</div>
}

export function ItemName({ name, sku, width = 280 }: { name: string; sku?: string; width?: number }) {
  const { token } = theme.useToken()
  return (
    <div style={{ maxWidth: width }}>
      <Text ellipsis={{ tooltip: name }} style={{ display: 'block' }}>{name}</Text>
      {sku && <Text type="secondary" style={{ fontSize: token.fontSizeSM }}>{sku}</Text>}
    </div>
  )
}

export function RowLink({ to, children }: PropsWithChildren<{ to: string }>) {
  return canOpen(to) ? <Link to={to} style={{ whiteSpace: 'nowrap' }}>{children}</Link> : null
}
