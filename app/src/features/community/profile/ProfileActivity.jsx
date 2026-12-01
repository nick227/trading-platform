import { sessionDate } from '../../../ui/format'

function kindLabel(kind) {
  if (kind === 'order' || kind === 'Trade') return 'Trade'
  if (kind === 'List') return 'List'
  return 'Research'
}

function compact(text) {
  const held = String(text || '').match(/^\[(HOLD|BUY|SELL)\]\s+([A-Z][A-Z0-9.]*)/)
  if (held) return `${held[1] === 'BUY' ? 'Buy' : held[1] === 'SELL' ? 'Sell' : 'Held'} ${held[2]}`
  const sentence = String(text || '').split(/[:.]/)[0].trim()
  return sentence.length > 72 ? `${sentence.slice(0, 69)}…` : sentence
}

/** Research, simulated trades, and published lists in one feed. */
export default function ProfileActivity({ activity = [], research = [], list = null }) {
  const rows = [
    ...activity.map(item => ({ at: item.at, kind: kindLabel(item.kind), text: compact(item.summary) })),
    ...research.map(item => ({ at: item.sessionDate, kind: 'Research', text: item.headline })),
    ...(list ? [{ at: list.publishedAt, kind: 'List', text: list.name }] : [])
  ].filter(row => row.text).sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 8)
  if (!rows.length) return null
  return (
    <section className="tl-studio-card" aria-label="Recent activity">
      <h2>Recent activity</h2>
      <ol className="tl-profile-feed">
        {rows.map(row => (
          <li key={`${row.kind}-${row.at}-${row.text}`}>
            <time>{row.at ? sessionDate(String(row.at).slice(0, 10), { year: true }) : '—'}</time>
            <span className="tl-profile-kind">{row.kind}</span>
            <span>{row.text}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
