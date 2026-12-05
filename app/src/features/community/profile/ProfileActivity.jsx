import { money, sessionDate, shares } from '../../../ui/format'
import { explainActivity } from '../../platformBots/platformBotsApi'

function decision(text) {
  const match = String(text || '').match(/^\[(HOLD|BUY|SELL)\]\s+([A-Z][A-Z0-9.]*)/)
  return match ? { action: match[1], symbol: match[2] } : null
}

function sentence(text) {
  const first = String(text || '').split(/[:.]/)[0].trim()
  return first.length > 110 ? `${first.slice(0, 107)}…` : first
}

/** Research, trades, and the viewer's own paper copies. A hold is a review, not a position. */
export function buildActivityFeed({ activity = [], research = [], evaluations = [], list = null, copies = [] } = {}) {
  const holds = new Map()
  const rows = []
  const seenChecks = new Set()
  const seenEvalText = new Set()
  for (const item of activity) {
    if (['started', 'paused'].includes(item.kind)) continue
    const parsed = decision(item.summary)
    const plainHold = String(item.summary || '').match(/^([A-Z][A-Z0-9.]*)\s+HOLD\b/)
    if (parsed?.action === 'HOLD' || item.kind === 'signal_hold' || plainHold) {
      const day = String(item.at || '').slice(0, 10)
      const symbols = holds.get(day) || []
      const symbol = parsed?.symbol || plainHold?.[1]
      if (symbol && !symbols.includes(symbol)) symbols.push(symbol)
      holds.set(day, symbols)
      continue
    }
    if (parsed && item.kind !== 'order') {
      const verb = parsed.action === 'BUY' ? 'Considered buying' : 'Considered selling'
      rows.push({ at: item.at, kind: 'Research', text: `${verb} ${parsed.symbol}` })
      continue
    }
    if (['waiting', 'rule', 'held_by_risk', 'error'].includes(item.kind)) {
      const text = explainActivity(item)
      const day = String(item.at || '').slice(0, 10)
      const checkKey = `${day}|${text}`
      if (text && !seenChecks.has(checkKey)) {
        seenChecks.add(checkKey)
        seenEvalText.add(checkKey)
        rows.push({ at: item.at, kind: 'Check', text })
      }
      continue
    }
    const text = sentence(item.summary)
    if (text) seenEvalText.add(`${String(item.at || '').slice(0, 10)}|${text}`)
    rows.push({ at: item.at, kind: item.kind === 'order' ? 'Trade' : 'Research', text })
  }
  for (const ev of evaluations) {
    const text = sentence(ev.humanSummary)
    const at = ev.evaluatedAt || ev.session
    const key = `${String(at || '').slice(0, 10)}|${text}`
    if (!text || seenEvalText.has(key)) continue
    seenEvalText.add(key)
    rows.push({ at, kind: 'Evaluation', text })
  }
  for (const item of research) {
    const plain = String(item.headline || '').match(/^([A-Z][A-Z0-9.]*)\s+HOLD$/)
    if (plain) {
      const day = String(item.sessionDate || '').slice(0, 10)
      const symbols = holds.get(day) || []
      if (!symbols.includes(plain[1])) symbols.push(plain[1])
      holds.set(day, symbols)
      continue
    }
    rows.push({ at: item.sessionDate, kind: 'Research', text: item.headline })
  }
  for (const [day, symbols] of holds) {
    rows.push({
      at: day,
      kind: 'Research',
      text: symbols.length ? `Reviewed ${symbols.join(', ')}. No trade.` : 'Reviewed the book. No trade.'
    })
  }
  if (list) rows.push({ at: list.publishedAt, kind: 'List', text: list.name })
  for (const item of copies) {
    const side = item.side === 'sell' ? 'Sold' : 'Bought'
    rows.push({
      at: item.session || item.filledAt,
      kind: 'Your account',
      text: `${side} ${shares(item.quantity)} ${item.symbol} at ${money(item.price)} on your paper account`
    })
  }
  const sorted = rows.filter(row => row.text).sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 8)
  if (sorted.length > 1 && sorted.every(row => row.kind === 'Check')) return sorted.slice(0, 1)
  return sorted
}

export default function ProfileActivity(props) {
  const rows = buildActivityFeed(props)
  if (!rows.length) return null
  return (
    <section className="tl-card-shell" aria-label="Recent activity">
      <h2 className="tl-section-title">Recent activity</h2>
      <ol className="tl-feed">
        {rows.map(row => (
          <li key={`${row.kind}-${row.at}-${row.text}`}>
            <time>{row.at ? sessionDate(String(row.at).slice(0, 10), { year: true }) : '—'}</time>
            <div>
              <p>{row.text}</p>
              <p className="tl-meta">{row.kind}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
