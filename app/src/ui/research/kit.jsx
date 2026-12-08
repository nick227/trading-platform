import { memo } from 'react'
import { Link } from 'react-router-dom'
import { AnalystPortrait, hasPortrait } from './portraits'
import { sessionDate } from '../format'

/**
 * The research kit: the shared building blocks of every research surface (publications,
 * profiles, Community, calendar, accuracy, stock pages). Styles live in styles/research.css.
 */

export const publicationPath = item => `/research/${encodeURIComponent(item.id)}${item.slug ? `/${item.slug}` : ''}`
export const profilePath = handle => `/u/${encodeURIComponent(handle)}`

export { hasPortrait } from './portraits'

/** A personality's monogram in its own hue. */
export const AnalystMark = memo(function AnalystMark({ handle, name, size = 'md' }) {
  const cls = `rk-mark${size === 'md' ? '' : ` rk-mark--${size}`}`
  // An analyst's mark is their portrait, at every size; other profiles keep a monogram.
  if (hasPortrait(handle)) return <AnalystPortrait handle={handle} size={28} className={`${cls} rk-mark--portrait`} />
  const letter = String(name || handle || '?').trim().charAt(0).toUpperCase()
  return <span className={`rk-mark${size === 'md' ? '' : ` rk-mark--${size}`}`} data-analyst={handle} aria-hidden="true">{letter}</span>
})

/** The analyst's drawn portrait; any other profile gets its colored monogram mark. */
export const AnalystAvatar = memo(function AnalystAvatar({ handle, name, size = 'md' }) {
  if (hasPortrait(handle)) {
    const dim = size === 'lg' ? 56 : size === 'sm' ? 20 : 32
    return <AnalystPortrait handle={handle} size={dim} className={`rk-portrait${size === 'md' ? '' : ` rk-portrait--${size}`}`} />
  }
  return <AnalystMark handle={handle} name={name} size={size} />
})

export function Byline({ author, session = null, children = null, link = true, size = 'md' }) {
  if (!author) return null
  return (
    <div className="rk-byline">
      <AnalystMark handle={author.handle} name={author.name} size={size} />
      <span>
        {link ? <Link to={profilePath(author.handle)}>{author.name}</Link> : <strong>{author.name}</strong>}
        {session ? <> · <span className="rk-num">{sessionDate(session, { year: false })}</span></> : null}
        {children}
      </span>
    </div>
  )
}

export function SectionHead({ title, action = null, id = null }) {
  return (
    <div className="rk-section-head">
      <h2 id={id ?? undefined}>{title}</h2>
      {action}
    </div>
  )
}

/** A publication teaser. `lead` for the front page's main story, `compact` for lists. */
export const Teaser = memo(function Teaser({ item, variant = 'standard', showAuthor = true }) {
  const titleClass = variant === 'lead' ? 'rk-display-l' : variant === 'compact' ? 'rk-display-s' : 'rk-display-m'
  return (
    <Link to={publicationPath(item)} className={`rk-teaser rk-teaser--${variant}`}>
      {item.symbol || item.corrected ? (
        <p className="rk-kicker">
          {item.symbol}{item.symbol && item.corrected ? ' · ' : ''}{item.corrected ? <span className="rk-amended">Corrected</span> : null}
        </p>
      ) : null}
      <h3 className={`${titleClass} rk-teaser__title`}>{item.title}</h3>
      {item.claim ? <p className="rk-teaser__claim">{item.claim}</p> : null}
      {showAuthor && item.author ? <Byline author={item.author} session={item.session} link={false} size="sm" /> : null}
    </Link>
  )
})

/** Corrections, newest last: what was wrong, the corrected text, who corrected it and when. */
export function CorrectionNote({ corrections, showCorrectedText = true }) {
  if (!corrections?.length) return null
  return corrections.map((c, i) => (
    <aside key={i} className="rk-correction" data-testid="rk-correction">
      <p><span className="rk-correction__head">Correction{c.session ? `, ${sessionDate(c.session, { year: true })}` : ''}</span>{c.by ? ` · by ${c.by}` : ''}</p>
      <p>{c.note}</p>
      {showCorrectedText && c.correctedText ? <p><strong>Corrected statement:</strong> {c.correctedText}</p> : null}
    </aside>
  ))
}

const REL = Object.freeze({ supports: 'Supports', contradicts: 'Contradicts', informs: 'Context' })
const CLASS = Object.freeze({ validated: 'validated result', supported: 'supported result', rejected: 'rejected idea', experimental: 'experimental', measured: 'measurement', descriptive: 'description', absent: 'no data' })
const SOURCE = Object.freeze({ engine: 'Alpha Engine', filing: 'SEC filing', macro: 'Macro release', news: 'News', peer: 'Another analyst', market: 'Market data' })
const NON_EQUITY_SYMBOLS = new Set(['MACRO', 'QUANT'])
export const isEquitySymbol = symbol => Boolean(symbol) && !NON_EQUITY_SYMBOLS.has(String(symbol).toUpperCase().trim())

/** Numbered citations: what each piece of evidence is, what it says, and how it bears on the claim. */
export function Citations({ items }) {
  if (!items?.length) return <p className="rk-empty">This publication cites no evidence.</p>
  return (
    <ol className="rk-citations" data-testid="rk-citations">
      {items.map((c, i) => {
        const cleanSummary = c.summary ? tidyNumbers(c.summary).replace(/\s+/g, ' ').trim() : ''
        const isLong = cleanSummary.length > 320
        const preview = isLong ? `${cleanSummary.slice(0, 320).replace(/\s+\S*$/, '')}…` : cleanSummary
        return (
          <li key={i}>
            <div>
              <p className="rk-cite__title">
                {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.title}</a>
                  : c.link?.startsWith('/alpha-engine/') ? <Link to={c.link}>{c.title}</Link> : c.title}
              </p>
              {preview ? <p className="rk-cite__summary">{preview}</p> : null}
              {isLong ? (
                <details className="rk-cite__more">
                  <summary className="rk-meta">Read full excerpt</summary>
                  <p className="rk-cite__summary">{cleanSummary}</p>
                </details>
              ) : null}
              <p className="rk-meta">
                <span className={`rk-rel rk-rel--${c.relation}`}>{REL[c.relation] ?? c.relation}</span>
                {' · '}{SOURCE[c.sourceKind] ?? c.sourceKind}{c.evidenceClass && CLASS[c.evidenceClass] ? `, ${CLASS[c.evidenceClass]}` : ''}
                {c.session ? ` · ${sessionDate(c.session, { year: true })}` : ''}
                {c.note ? ` · ${c.note}` : ''}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Source summaries can carry raw floats ("21.670000076293945"): show them at reading precision. */
export const tidyNumbers = text => String(text ?? '').replace(/\d+\.\d{4,}/g, m => Number(m).toFixed(Math.abs(Number(m)) >= 100 ? 1 : 2))


/**
 * The range band: an 80% range drawn on a price scale, with the price when the expectation was
 * set (hollow) and the observed close (solid, green inside the range, red outside). Pending
 * expectations draw the range dashed.
 */
export function RangeBand({ lower, upper, anchor = null, observed = null, result = null, label = null, caption = null }) {
  const lo = Number(lower)
  const hi = Number(upper)
  if (!(lo > 0 && hi > lo)) return null
  const points = [lo, hi, Number(anchor), Number(observed)].filter(v => Number.isFinite(v) && v > 0)
  // One precision for the whole band, from its largest value.
  const top = Math.max(...points)
  const fmt = v => v.toFixed(top < 100 ? 2 : top < 1000 ? 1 : 0)
  const span = Math.max(...points) - Math.min(...points)
  const pad = span * 0.18 || hi * 0.02
  const min = Math.min(...points) - pad
  const max = Math.max(...points) + pad
  const W = 400
  const x = v => ((v - min) / (max - min)) * W
  const pending = !Number.isFinite(Number(observed)) || observed === null
  const outcome = result === 'pass' || result === 'fail' ? result : null
  const desc = `80% range ${fmt(lo)} to ${fmt(hi)}${anchor ? `, price when set ${fmt(Number(anchor))}` : ''}${pending ? ', awaiting the close' : `, closed at ${fmt(Number(observed))}${outcome ? ` (${outcome === 'pass' ? 'inside' : 'outside'})` : ''}`}`
  return (
    <figure className="rk-band" data-testid="rk-band">
      <svg viewBox={`0 -14 ${W} 46`} role="img" aria-label={label ? `${label}: ${desc}` : desc}>
        <line className="rk-band__track" x1="0" x2={W} y1="12" y2="12" />
        <rect className={`rk-band__range${pending ? ' rk-band__range--pending' : ''}`} x={x(lo)} y="4" width={Math.max(2, x(hi) - x(lo))} height="16" rx="3" />
        <text className="rk-band__edge" x={x(lo)} y="31" textAnchor="middle">{fmt(lo)}</text>
        <text className="rk-band__edge" x={x(hi)} y="31" textAnchor="middle">{fmt(hi)}</text>
        {Number(anchor) > 0 ? <circle className="rk-band__anchor" cx={x(Number(anchor))} cy="12" r="4" /> : null}
        {!pending ? (
          <g className={`rk-band__close rk-band__close--${outcome ?? (Number(observed) >= lo && Number(observed) <= hi ? 'pass' : 'fail')}`}>
            <line x1={x(Number(observed))} x2={x(Number(observed))} y1="-2" y2="26" />
            <text className="rk-band__edge" x={x(Number(observed))} y="-6" textAnchor="middle">{fmt(Number(observed))}</text>
          </g>
        ) : null}
      </svg>
      {caption ? <figcaption className="rk-band__caption">{caption}</figcaption> : null}
    </figure>
  )
}

/** One turn-by-turn debate thread: the challenge, then each reply. */
export function Thread({ thread }) {
  if (!thread) return null
  const name = h => thread.names?.[h] ?? (h ? h.charAt(0).toUpperCase() + h.slice(1) : '')
  return (
    <div className="rk-thread" data-testid="rk-thread">
      <div className="rk-thread__turn">
        <Byline author={{ handle: thread.challenger, name: thread.challengerName ?? name(thread.challenger) }} session={thread.session} size="sm">
          {' '}challenged “{thread.target?.title}”
        </Byline>
        <p>{thread.argument ?? thread.title}</p>
      </div>
      {(thread.replies ?? []).map((r, i) => (
        <div className="rk-thread__turn" key={i}>
          <Byline author={{ handle: r.by, name: r.byName ?? name(r.by) }} session={r.session} size="sm">
            {' '}{r.stance === 'accept' ? 'accepted' : r.stance === 'partially_accept' ? 'partly accepted' : r.stance === 'rebut' ? 'rebutted' : 'replied'}
          </Byline>
          <p>{r.response}</p>
        </div>
      ))}
      {thread.status === 'open' && !(thread.replies ?? []).length ? <p className="rk-meta">Awaiting a reply.</p> : null}
    </div>
  )
}
