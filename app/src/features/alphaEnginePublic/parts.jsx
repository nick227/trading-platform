
/** A TradeLoom section that hides itself when its data is missing. */
export function Section({ id, title, lede, state, children, aside }) {
  if (state && state.status === 'hidden') return null
  return (
    <section id={id} className="tl-section aep-section" aria-labelledby={`${id}-title`}>
      <div className="tl-section-head">
        <h2 id={`${id}-title`} className="tl-section-title">{title}</h2>
        {aside}
      </div>
      {lede ? <p className="tl-section-note aep-lede">{lede}</p> : null}
      {state && state.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
      {!state || state.status === 'ready' ? children(state?.data) : null}
    </section>
  )
}

/** The one number that leads a tab. */
export function Hero({ label, value, tone, children }) {
  return (
    <div className="aep-hero">
      <div className="tl-hero-label">{label}</div>
      <div className={`tl-hero-value${tone ? ` aep-${tone}` : ''}`}>{value}</div>
      {children ? <div className="tl-hero-change">{children}</div> : null}
    </div>
  )
}

/** A strip of supporting numbers: [[label, value, sub?, tone?]]. */
export function Stats({ items, cols = 4 }) {
  const list = items.filter(Boolean)
  if (!list.length) return null
  return (
    <dl className={`tl-stats tl-stats--${Math.min(cols, list.length)} aep-stats-strip`}>
      {list.map(([label, value, sub, tone]) => (
        <div key={label} className="tl-stat">
          <dt>{label}</dt>
          <dd className={tone ? `aep-${tone}` : undefined}>{value}{sub ? <small>{sub}</small> : null}</dd>
        </div>
      ))}
    </dl>
  )
}

/** pos | neg (failures needing action only) | warn | accent | muted */
export function Chip({ tone, children }) {
  return <span className={`aep-chip aep-chip--${tone}`}>{children}</span>
}
