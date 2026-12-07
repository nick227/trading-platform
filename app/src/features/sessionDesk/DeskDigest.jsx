import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'

/** Research rows, watchlist movers, and one community thread. Renders nothing when the night was quiet. */
export function DigestView({ digest }) {
  if (!digest) return null
  const voices = digest.voices ?? []
  const movers = (digest.movers ?? []).filter(row => row.symbol && row.why && row.change)
  const thread = digest.thread ?? null
  if (!voices.length && !movers.length && !thread) return null
  return (
    <section className="desk-digest" aria-label="Overnight digest">
      <hr className="desk-divider" />
      {voices.map(voice => (
        <div key={voice.id} className="desk-voice">
          <p className="desk-voice-name">{voice.name} <span className="desk-voice-tag">· {voice.tag}</span></p>
          <p className="desk-voice-copy"><strong>{voice.lead}</strong> {voice.detail}</p>
          <Link className="desk-jump" to={voice.href}>{voice.action} →</Link>
        </div>
      ))}
      {movers.map(row => (
        <div key={row.symbol} className="desk-mover">
          <p className="desk-mover-symbol">{row.symbol}<span className="desk-mover-vol">{row.volume}</span></p>
          <p className={`desk-delta is-${row.direction}`}>{row.change}</p>
          <p className="desk-mover-why">{row.why}</p>
          <Link className="desk-jump" to={row.href}>Stock →</Link>
        </div>
      ))}
      {thread && (
        <div className="desk-thread">
          <div>
            <p className="desk-kicker">Community · Top thread</p>
            <p><strong>{thread.title}</strong> {thread.takeaway}</p>
          </div>
          <div className="desk-thread-side">
            {thread.replies != null && <span className="desk-thread-count">{thread.replies} replies</span>}
            <Link className="desk-jump" to={thread.href}>Join thread →</Link>
          </div>
        </div>
      )}
    </section>
  )
}

export default function DeskDigest() {
  const [digest, setDigest] = useState(null)
  useEffect(() => {
    let cancel = false
    get('/dashboard/digest')
      .then(data => { if (!cancel) setDigest(data) })
      .catch(() => { if (!cancel) setDigest(null) })
    return () => { cancel = true }
  }, [])
  return <DigestView digest={digest} />
}
