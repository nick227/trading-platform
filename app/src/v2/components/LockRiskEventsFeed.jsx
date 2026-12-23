import { formatClock, zoneShortLabel } from '../../../../server/src/v2/displayTime.js'
import styles from './LockRiskEventsFeed.module.css'

const LOCK_LABEL = {
  daily_loss: 'daily loss',
  consecutive_losses: 'losses in a row',
  max_trades: 'trade limit',
  manual: 'manual',
}

function line(event) {
  if (event.kind === 'lock') return `Desk locked · ${LOCK_LABEL[event.lockReason] ?? event.lockReason ?? 'locked'}`
  if (event.kind === 'unlock') return 'Desk unlocked'
  if (event.kind === 'mental_stop') return `Mental stop noted${event.symbol ? ` · ${event.symbol}` : ''}`
  if (event.kind === 'unplanned_broker') return `Unplanned broker fill${event.symbol ? ` · ${event.symbol}` : ''}`
  return event.kind
}

/** Compact chronological lock and risk events for the close-out review. */
export function LockRiskEventsFeed({ events }) {
  const rows = Array.isArray(events) ? events : []
  return (
    <section className={styles.feed} aria-label="Lock and risk events today">
      <h3>Lock & risk events today</h3>
      {rows.length === 0
        ? <p className={styles.empty}>No lock or risk events today.</p>
        : (
          <ol className={styles.list}>
            {rows.map((event, i) => (
              <li key={`${event.kind}-${event.at}-${i}`}>
                <time dateTime={event.at}>{formatClock(event.at)} {zoneShortLabel()}</time>
                {' '}{line(event)}
              </li>
            ))}
          </ol>
        )}
    </section>
  )
}
