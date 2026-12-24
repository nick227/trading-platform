import './deskToasts.css'

/**
 * Compact 32px rounded pill tucked beneath TopBar when an urgent/active condition exists
 * (e.g. NVDA has no stop · 3 min, Prices delayed · 14 sec, 1 order not sent).
 * Persists even when the corresponding toast banner is dismissed, until resolved.
 */
export function LiveActivityPill({ items = [], onSelect }) {
  if (!items.length) return null

  return (
    <div className="desk-live-activity-bar" role="region" aria-label="Live activity">
      {items.map((item) => {
        const accent = item.accent === 'danger' || item.accent === 'amber' || item.accent === 'green' || item.accent === 'steel'
          ? item.accent
          : 'danger'
        return (
          <button
            key={item.id}
            type="button"
            className="desk-live-pill desk-accent"
            data-accent={accent}
            data-event-type={item.eventType ?? ''}
            onClick={() => onSelect?.(item)}
          >
            <span
              className="desk-dot"
              data-pulsing={item.pulsing ? 'true' : 'false'}
              aria-hidden="true"
            />
            <span className="desk-live-pill-label">{item.label}</span>
            {item.metric && (
              <>
                <span aria-hidden="true">{' · '}</span>
                <span className="desk-live-pill-metric">{item.metric}</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}
