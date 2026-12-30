import { Link } from 'react-router-dom'
import { canOpen } from '../../lib/urlParams'
import { ConclusionLine, type BlockAction, type Conclusion } from '../overview/OverviewBlock'

// Dòng "nên làm gì tiếp" dưới hàng thẻ số của trang báo cáo chi tiết
export default function NextStep({ items }: { items: ({ value: Conclusion; actions?: BlockAction[] } | false | null | undefined)[] }) {
  const shown = items.filter((i): i is { value: Conclusion; actions?: BlockAction[] } => Boolean(i))
  if (!shown.length) return null
  return (
    <div className="glowup-next">
      {shown.map((item, i) => (
        <div key={i} className="glowup-next-row">
          <ConclusionLine value={item.value} />
          {(item.actions ?? []).filter((a) => canOpen(a.to)).map((a) => <Link key={a.label} to={a.to}>{a.label}</Link>)}
        </div>
      ))}
    </div>
  )
}
