import { Link } from 'react-router-dom'
import { SOURCE } from './data'
import { useWidth } from './TrackRecordCharts'
import { money } from './rules'

/** A section that hides itself when its data is missing. */
export function Section({ id, title, state, children, aside }) {
  if (state && state.status === 'hidden') return null
  return (
    <section id={id} className="card card-pad-md aep-section" aria-labelledby={`${id}-title`}>
      <header className="aep-section__head">
        <h2 id={`${id}-title`} className="aep-section__title">{title}</h2>
        {aside}
        {SOURCE === 'fixture' ? <span className="aep-sample">Sample data</span> : null}
      </header>
      {state && state.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
      {!state || state.status === 'ready' ? children(state?.data) : null}
    </section>
  )
}

/** In place of a section that needs a portfolio. */
export function SignInPrompt({ id, title, what }) {
  return (
    <section id={id} className="card card-pad-md aep-section aep-signin" aria-label={title}>
      <h2 className="aep-section__title">{title}</h2>
      <p className="aep-signin__line">{what}</p>
      <Link to="/auth" className="tl-btn tl-btn--primary">Sign in</Link>
    </section>
  )
}

export function Chip({ tone, children }) {
  return <span className={`aep-chip aep-chip--${tone}`}>{children}</span>
}

/** The weekly ranges, today's close and a stop, on one price line. */
export function StopBar({ range, stop }) {
  const [box, W] = useWidth(560)
  const H = 64
  const lo = Math.min(stop, range.lower80)
  const hi = range.upper80
  const pad = (hi - lo) * 0.08
  const x = (v) => 12 + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (W - 24)
  const y = 22
  return (
    <div ref={box} className="aep-stopbar">
      <svg width={W} height={H} role="img"
           aria-label={`80% weekly range ${money(range.lower80)} to ${money(range.upper80)}; close ${money(range.close)}; stop ${money(stop)}`}>
        <rect x={x(range.lower80)} y={y} width={x(range.upper80) - x(range.lower80)} height={14} rx={4} className="aep-stopbar__r80" />
        <rect x={x(range.lower50)} y={y} width={x(range.upper50) - x(range.lower50)} height={14} rx={4} className="aep-stopbar__r50" />
        <line x1={x(range.close)} x2={x(range.close)} y1={y - 6} y2={y + 20} className="aep-stopbar__close" />
        <line x1={x(stop)} x2={x(stop)} y1={y - 6} y2={y + 20} className="aep-stopbar__stop" />
        <text x={x(range.close)} y={y - 9} textAnchor="middle" className="aep-stopbar__label">{money(range.close)}</text>
        <text x={Math.max(2, x(stop) - 4)} y={y + 34} textAnchor="start" className="aep-stopbar__label aep-stopbar__label--stop">Stop {money(stop)}</text>
        <text x={x(range.upper80)} y={y + 34} textAnchor="end" className="aep-stopbar__label">{money(range.upper80)}</text>
      </svg>
      <p className="aep-legend">
        <span className="aep-key aep-key--r80" /> 80% of weeks
        <span className="aep-key aep-key--r50" /> 50% of weeks
      </p>
    </div>
  )
}
