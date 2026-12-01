import { money, sessionDate, shares } from '../../../ui/format'

function line(item) {
  const side = item.side === 'sell' ? 'Sold' : 'Bought'
  const when = item.session ? sessionDate(item.session) : ''
  return `${side} ${shares(item.quantity)} ${item.symbol} at ${money(item.price)}${when ? ` · ${when}` : ''}`
}

/** Recorded paper fills. This is what happened, separate from a preview. */
export default function ActivityHistory({ items, empty }) {
  if (!items?.length) return <p className="tl-muted">{empty}</p>
  return (
    <ol className="tl-list" data-testid="activity-history">
      {items.map(item => <li key={item.id || `${item.symbol}-${item.session}`}>{line(item)}</li>)}
    </ol>
  )
}
