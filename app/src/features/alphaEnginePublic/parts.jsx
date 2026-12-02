import { Link } from 'react-router-dom'
import { useWidth } from './TrackRecordCharts'
import { money } from './rules'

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

export function SignInPrompt({ id, title, what }) {
  return (
    <section id={id} className="tl-section aep-section aep-signin" aria-label={title}>
      <h2 className="tl-section-title">{title}</h2>
      <p className="tl-section-note">{what}</p>
      <Link to="/auth" className="tl-btn tl-btn--primary">Sign in</Link>
    </section>
  )
}

/** pos | neg (failures needing action only) | warn | accent | muted */
export function Chip({ tone, children }) {
  return <span className={`aep-chip aep-chip--${tone}`}>{children}</span>
}

/** Weekly ranges, the close and the stop on one price line. */
export function StopBar({ range, stop }) {
  const [box, W] = useWidth(720)
  const H = 82
  const lo = Math.min(stop, range.lower80)
  const hi = range.upper80
  const pad = (hi - lo) * 0.06
  const x = (v) => 14 + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (W - 28)
  const y = 30
  return (
    <div ref={box} className="aep-stopbar">
      <svg width={W} height={H} role="img"
           aria-label={`80% weekly range ${money(range.lower80)} to ${money(range.upper80)}; close ${money(range.close)}; stop ${money(stop)}`}>
        <rect x={x(range.lower80)} y={y} width={x(range.upper80) - x(range.lower80)} height={16} rx={4} className="aep-stopbar__r80" />
        <rect x={x(range.lower50)} y={y} width={x(range.upper50) - x(range.lower50)} height={16} rx={4} className="aep-stopbar__r50" />
        <line x1={x(range.close)} x2={x(range.close)} y1={y - 6} y2={y + 22} className="aep-stopbar__close" />
        <line x1={x(stop)} x2={x(stop)} y1={y - 6} y2={y + 22} className="aep-stopbar__stop" />
        <text x={x(range.close)} y={y - 10} textAnchor="middle" className="aep-stopbar__label">Close {money(range.close)}</text>
        <text x={Math.max(2, x(stop))} y={y - 10} textAnchor="start" className="aep-stopbar__label aep-stopbar__label--stop">Stop {money(stop)}</text>
        <text x={x(range.lower80)} y={y + 36} textAnchor="start" className="aep-stopbar__label">{money(range.lower80)}</text>
        <text x={x(range.lower50)} y={y + 50} textAnchor="middle" className="aep-stopbar__label aep-stopbar__label--muted">{money(range.lower50)}</text>
        <text x={x(range.upper50)} y={y + 50} textAnchor="middle" className="aep-stopbar__label aep-stopbar__label--muted">{money(range.upper50)}</text>
        <text x={x(range.upper80)} y={y + 36} textAnchor="end" className="aep-stopbar__label">{money(range.upper80)}</text>
      </svg>
      <p className="aep-legend">
        <span className="aep-key aep-key--r80" /> 80% weekly range
        <span className="aep-key aep-key--r50" /> 50% weekly range
        <span className="aep-key aep-key--stop" /> Stop price
      </p>
    </div>
  )
}
