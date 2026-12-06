import { useLayoutEffect, useRef, useState } from 'react'
import { sessionDate, signedPct, moneyWhole, money as dollars } from '../format'

/**
 * Research charts: each draws exactly the numbers an analyst cited (or, for price, Alpha Engine's
 * closes around the publication). One series in the analyst's hue, neutral context in gray, a
 * plain-language caption, an accessible summary, and the numbers in a table for anyone who wants
 * them. Sized to their container so text stays legible on a phone.
 */
const pct = (v, d = 1) => signedPct(v * 100, d)
const pctPlain = (v, d = 1) => `${(v * 100).toFixed(d)}%`
// Chart labels drop cents from four-figure prices.
const money = v => (v >= 1000 ? moneyWhole(v) : dollars(v))
const HORIZON = Object.freeze({ 1: 'Next session', 5: 'Next week', 21: 'Next month', 63: 'Next quarter', 126: 'Six months', 252: 'Next year' })
const sentence = s => { const t = String(s).replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1) }
const monthYear = s => new Date(`${s}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }).replace(' ', " '")

function useWidth(initial = 640) {
  const ref = useRef(null)
  const [w, setW] = useState(initial)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => { const next = Math.round(el.getBoundingClientRect().width); if (next > 0) setW(next) }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

const linear = (d0, d1, r0, r1) => v => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0))
function niceTicks(lo, hi, count = 4) {
  const span = hi - lo || Math.abs(hi) || 1
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10))
  return out
}

function Figure({ title, caption, label, children, table, source = null, className = '' }) {
  return (
    <figure className={`rk-chart ${className}`}>
      <figcaption className="rk-chart__head">
        <span className="rk-chart__title">{title}</span>
        {caption ? <span className="rk-chart__caption">{caption}</span> : null}
      </figcaption>
      <div role="img" aria-label={label}>{children}</div>
      {source ? <p className="rk-chart__source">Source: {source}</p> : null}
      {table ? (
        <details className="rk-chart__table">
          <summary>Show the numbers</summary>
          {table}
        </details>
      ) : null}
    </figure>
  )
}

function Table({ head, rows }) {
  return (
    <table>
      <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j} className="rk-num">{c}</td>))}</tr>)}</tbody>
    </table>
  )
}

/**
 * A daily-close line with an optional marker (e.g. the publication date) and an optional range band
 * drawn ahead of a session (an 80% range, with its 50% core when known). Hover reads the close.
 */
function PriceLine({ closes, marker = null, band = null }) {
  const [ref, w] = useWidth()
  const [hover, setHover] = useState(null)
  const start = band ? band.start : 0
  const n = Math.max(closes.length - 1, band ? start + band.sessions : 0)
  const values = [...closes.map(c => c.close), ...(band ? [band.lower80, band.upper80].filter(Number.isFinite) : [])]
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const pad = (hi - lo) * 0.06 || hi * 0.02
  const H = 220
  const M = { top: 22, right: 64, bottom: 26, left: 8 }
  const x = linear(0, n, M.left, w - M.right)
  const y = linear(lo - pad, hi + pad, H - M.bottom, M.top)
  const ticks = niceTicks(lo - pad, hi + pad, 4)
  const path = closes.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(c.close).toFixed(1)}`).join('')
  const last = closes.at(-1)
  const long = (new Date(last.session) - new Date(closes[0].session)) / 864e5 > 300
  const edge = d => sessionDate(d, long ? { year: true } : undefined)
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - M.left) / (w - M.left - M.right)) * n)
    setHover(i >= 0 && i < closes.length ? i : null)
  }
  return (
    <div ref={ref}>
      <svg width={w} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map(t => (
          <g key={t}>
            <line className="rk-chart__grid" x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} />
            <text className="rk-chart__tick" x={M.left} y={y(t) - 4}>{money(t)}</text>
          </g>
        ))}
        {band ? (
          <g>
            <rect className="rk-chart__band" x={x(start)} width={x(start + band.sessions) - x(start)} y={y(band.upper80)} height={Math.max(1, y(band.lower80) - y(band.upper80))} />
            {Number.isFinite(band.lower50) && Number.isFinite(band.upper50)
              ? <rect className="rk-chart__band rk-chart__band--inner" x={x(start)} width={x(start + band.sessions) - x(start)} y={y(band.upper50)} height={Math.max(1, y(band.lower50) - y(band.upper50))} />
              : null}
            {band.label ? <text className="rk-chart__note" x={x(start + band.sessions) - 4} y={y(band.upper80) - 6} textAnchor="end">{band.label}</text> : null}
          </g>
        ) : null}
        {marker ? (
          <g>
            <line className="rk-chart__marker" x1={x(marker.index)} x2={x(marker.index)} y1={M.top - 6} y2={H - M.bottom} />
            <text className="rk-chart__note" x={x(marker.index) + 4} y={M.top - 8}>{marker.label}</text>
          </g>
        ) : null}
        <path className="rk-chart__line" d={path} />
        <circle className="rk-chart__dot" cx={x(closes.length - 1)} cy={y(last.close)} r={4} />
        <text className="rk-chart__end" x={x(closes.length - 1) + 8} y={y(last.close) - 8}>{money(last.close)}</text>
        {hover != null ? (
          <g pointerEvents="none">
            <line className="rk-chart__cross" x1={x(hover)} x2={x(hover)} y1={M.top} y2={H - M.bottom} />
            <circle className="rk-chart__dot" cx={x(hover)} cy={y(closes[hover].close)} r={4} />
          </g>
        ) : null}
        <text className="rk-chart__tick" x={M.left} y={H - 6}>{edge(closes[0].session)}</text>
        <text className="rk-chart__tick" x={w - M.right} y={H - 6} textAnchor="end">{edge(last.session)}</text>
      </svg>
      <p className="rk-chart__readout" aria-live="polite">
        {hover != null ? <><span className="rk-num">{money(closes[hover].close)}</span> on {sessionDate(closes[hover].session, { year: true })}</> : '\u00a0'}
      </p>
    </div>
  )
}

const closesTable = closes => <Table head={['Date', 'Close']} rows={[...closes].reverse().slice(0, 30).map(c => [sessionDate(c.session, { year: true }), money(c.close)])} />

/** Daily closes around a publication, with the publication date marked and any cited range drawn ahead of it. */
export function PriceSince({ data, range = null, authorName = 'The analyst' }) {
  const closes = data?.closes ?? []
  if (closes.length < 5) return null
  const pub = Math.max(0, closes.findIndex(c => c.session >= data.published))
  const cited = range?.horizons?.['21'] ?? range?.horizons?.['5'] ?? null
  const bandSessions = range?.horizons?.['21'] ? 21 : 5
  const last = closes.at(-1)
  const since = data.since
  const label = `${data.symbol} daily closes from ${sessionDate(closes[0].session, { year: true })} to ${sessionDate(last.session, { year: true })}. ` +
    (since ? `Published at ${money(since.close)} on ${sessionDate(since.session, { year: true })}; ${money(last.close)} now, ${pct(since.change)} since.` : '') +
    (cited ? ` ${authorName} cited an 80% range of ${money(cited.lower80)} to ${money(cited.upper80)} for the next ${bandSessions} sessions.` : '')
  return (
    <Figure
      className="rk-chart--price"
      title={`${data.symbol} since publication`}
      caption={!since ? 'Published after the latest close'
        : since.sessions === 0 ? `Published at the latest close, ${money(since.close)}; the three months before it`
          : `${pct(since.change)} over ${since.sessions} ${since.sessions === 1 ? 'session' : 'sessions'} since publication on ${sessionDate(since.session)}`}
      label={label}
      source="Alpha Engine daily closes"
      table={closesTable(closes)}>
      <PriceLine closes={closes} marker={{ index: pub, label: 'Published' }}
        band={cited ? { ...cited, start: pub, sessions: bandSessions, label: 'Cited 80% range' } : null} />
    </Figure>
  )
}

/**
 * A stock's daily closes with Alpha Engine's calibrated one-month range drawn ahead of the latest
 * close. `controls` (e.g. a period switch) sit under the title.
 */
export function StockPrice({ symbol, closes = [], range = null, title, caption = null, controls = null }) {
  if (closes.length < 5) return null
  const last = closes.at(-1)
  const label = `${symbol} daily closes from ${sessionDate(closes[0].session, { year: true })} to ${sessionDate(last.session, { year: true })}, last ${money(last.close)}.` +
    (range ? ` Alpha Engine's calibrated one-month 80% range is ${money(range.lower80)} to ${money(range.upper80)}.` : '')
  return (
    <Figure className="rk-chart--price" title={title ?? `${symbol} price`} caption={caption} label={label} table={closesTable(closes)}
      source={range ? 'Alpha Engine daily closes and calibrated range' : 'Alpha Engine daily closes'}>
      {controls}
      <PriceLine closes={closes} band={range ? { ...range, start: closes.length - 1, sessions: 21, label: null } : null} />
    </Figure>
  )
}

/** Operating margin by quarter, then the company against its sector peers. */
function FundamentalsChart({ chart }) {
  const [ref, w] = useWidth()
  const q = (chart.quarters ?? []).filter(x => Number.isFinite(x.operatingMargin))
  if (q.length < 3) return null
  const H = 170
  const M = { top: 22, right: 8, bottom: 24, left: 8 }
  const vals = q.map(x => x.operatingMargin)
  const lo = Math.min(0, ...vals)
  const hi = Math.max(...vals) * 1.12
  const y = linear(lo, hi, H - M.bottom, M.top)
  const slot = (w - M.left - M.right) / q.length
  const bw = Math.min(24, slot * 0.6)
  const peers = (chart.peers ?? []).filter(p => Number.isFinite(p.operatingMargin))
  const pLo = Math.min(...peers.map(p => p.operatingMargin), 0)
  const pHi = Math.max(...peers.map(p => p.operatingMargin))
  const px = linear(pLo, pHi, 16, w - 16)
  const me = peers.find(p => p.symbol === chart.symbol)
  const lastQ = q.at(-1)
  return (
    <Figure
      title={`${chart.symbol} operating margin`}
      source="SEC 10-Q and 10-K filings, via Alpha Engine"
      caption={`${q.length} quarters from SEC filings${me && peers.length > 1 ? `, then against ${peers.length - 1} ${chart.sector ?? 'sector'} peers` : ''}`}
      label={`${chart.symbol} operating margin by quarter: ${q.map(x => `${monthYear(x.period)} ${pctPlain(x.operatingMargin)}`).join(', ')}.` +
        (me ? ` Sector median ${chart.sectorMedian?.operatingMargin != null ? pctPlain(chart.sectorMedian.operatingMargin) : 'n/a'}.` : '')}
      table={<Table head={['Quarter ended', 'Revenue', 'Operating margin', 'Revenue y/y']} rows={[...q].reverse().map(x => [sessionDate(x.period, { year: true }),
        Number.isFinite(x.revenue) ? `$${(x.revenue / 1e9).toFixed(1)}B` : '—', pctPlain(x.operatingMargin), Number.isFinite(x.revenueYoy) ? pct(x.revenueYoy) : '—'])} />}>
      <div ref={ref}>
        <svg width={w} height={H}>
          <line className="rk-chart__axis" x1={M.left} x2={w - M.right} y1={y(0)} y2={y(0)} />
          {q.map((x, i) => {
            const cx = M.left + slot * i + slot / 2
            const top = Math.min(y(x.operatingMargin), y(0))
            const h = Math.max(1, Math.abs(y(x.operatingMargin) - y(0)))
            return (
              <g key={x.period}>
                <path className={`rk-chart__bar${i === q.length - 1 ? ' is-last' : ''}`}
                  d={x.operatingMargin >= 0
                    ? `M${cx - bw / 2},${y(0)}V${top + 4}Q${cx - bw / 2},${top} ${cx - bw / 2 + 4},${top}H${cx + bw / 2 - 4}Q${cx + bw / 2},${top} ${cx + bw / 2},${top + 4}V${y(0)}Z`
                    : `M${cx - bw / 2},${y(0)}h${bw}v${h}h${-bw}Z`}>
                  <title>{`${monthYear(x.period)}: ${pctPlain(x.operatingMargin)}`}</title>
                </path>
                {(i === 0 || i === q.length - 1 || (q.length > 6 && i === Math.floor(q.length / 2))) && w > 320
                  ? <text className="rk-chart__tick" x={cx} y={H - 6} textAnchor="middle">{monthYear(x.period)}</text> : null}
              </g>
            )
          })}
          <text className="rk-chart__end" x={M.left + slot * (q.length - 1) + slot / 2} y={y(lastQ.operatingMargin) - 8} textAnchor="middle">{pctPlain(lastQ.operatingMargin)}</text>
        </svg>
        {me && peers.length > 1 ? (
          <svg width={w} height={56} className="rk-chart__strip">
            <line className="rk-chart__axis" x1={16} x2={w - 16} y1={28} y2={28} />
            {chart.sectorMedian?.operatingMargin != null
              ? <g><line className="rk-chart__median" x1={px(chart.sectorMedian.operatingMargin)} x2={px(chart.sectorMedian.operatingMargin)} y1={18} y2={38} />
                <text className="rk-chart__tick" x={px(chart.sectorMedian.operatingMargin)} y={52} textAnchor="middle">sector median</text></g> : null}
            {peers.filter(p => p !== me).map(p => <circle key={p.symbol} className="rk-chart__peer" cx={px(p.operatingMargin)} cy={28} r={4}><title>{`${p.symbol}: ${pctPlain(p.operatingMargin)}`}</title></circle>)}
            <circle className="rk-chart__dot" cx={px(me.operatingMargin)} cy={28} r={5} />
            <text className="rk-chart__end" x={px(me.operatingMargin)} y={14} textAnchor="middle">{chart.symbol}</text>
          </svg>
        ) : null}
      </div>
    </Figure>
  )
}

/** Each similar past state as a dot at the return that followed; the analog median against all periods. */
function AnalogsChart({ chart }) {
  const [ref, w] = useWidth()
  const pts = (chart.analogs ?? []).filter(a => Number.isFinite(a.forwardReturn))
  const d = chart.distribution ?? {}
  if (pts.length < 3) return null
  const H = 120
  const vals = pts.map(a => a.forwardReturn)
  const lo = Math.min(...vals, 0, d.p10 ?? 0)
  const hi = Math.max(...vals, 0, d.p90 ?? 0)
  const padv = (hi - lo) * 0.08
  const x = linear(lo - padv, hi + padv, 16, w - 16)
  // Stack dots that would overlap, so every past state stays visible.
  const placed = []
  const dots = [...pts].sort((a, b) => a.forwardReturn - b.forwardReturn).map(a => {
    const cx = x(a.forwardReturn)
    let level = 0
    while (placed.some(p => p.level === level && Math.abs(p.cx - cx) < 10)) level += 1
    placed.push({ cx, level })
    return { ...a, cx, cy: 64 - level * 10 }
  })
  const horizon = HORIZON[chart.horizon] ?? `${chart.horizon} sessions`
  return (
    <Figure
      source="Alpha Engine historical study, as cited"
      title={`What followed similar past states: ${chart.mode === 'macro' ? 'the market' : chart.symbol}`}
      caption={`${horizon.toLowerCase()} return after each of the ${pts.length} closest historical matches`}
      label={`${pts.length} historical analogs for ${chart.symbol}. Median return afterwards ${pct(d.median)}, positive ${Math.round((d.pctPositive ?? 0) * 100)}% of the time` +
        `${chart.unconditional?.median != null ? `, against ${pct(chart.unconditional.median)} across all periods` : ''}.`}
      table={<Table head={['Past session', `Return, ${horizon.toLowerCase()}`]} rows={pts.map(a => [sessionDate(a.session, { year: true }), pct(a.forwardReturn)])} />}>
      <div ref={ref}>
        <svg width={w} height={H}>
          {Number.isFinite(d.p10) && Number.isFinite(d.p90) ? <rect className="rk-chart__band" x={x(d.p10)} width={x(d.p90) - x(d.p10)} y={20} height={52} /> : null}
          <line className="rk-chart__axis" x1={16} x2={w - 16} y1={76} y2={76} />
          <line className="rk-chart__zero" x1={x(0)} x2={x(0)} y1={16} y2={80} />
          {dots.map(a => <circle key={a.session} className="rk-chart__dot rk-chart__dot--soft" cx={a.cx} cy={a.cy} r={4}><title>{`${sessionDate(a.session, { year: true })}: ${pct(a.forwardReturn)}`}</title></circle>)}
          {Number.isFinite(d.median) ? <g><line className="rk-chart__median rk-chart__median--hue" x1={x(d.median)} x2={x(d.median)} y1={14} y2={80} />
            <text className="rk-chart__end" x={x(d.median)} y={10} textAnchor="middle">median {pct(d.median)}</text></g> : null}
          {chart.unconditional?.median != null ? <g><line className="rk-chart__median" x1={x(chart.unconditional.median)} x2={x(chart.unconditional.median)} y1={70} y2={90} />
            <text className="rk-chart__tick" x={x(chart.unconditional.median)} y={104} textAnchor="middle">all periods {pct(chart.unconditional.median)}</text></g> : null}
          <text className="rk-chart__tick" x={16} y={H - 2}>{pct(lo - padv, 0)}</text>
          <text className="rk-chart__tick" x={w - 16} y={H - 2} textAnchor="end">{pct(hi + padv, 0)}</text>
        </svg>
      </div>
    </Figure>
  )
}

/** Shared row layout for distributions: 10–90% thin, 25–75% thick, median dot. */
function DistributionRows({ rows, w, x }) {
  return rows.map((r, i) => {
    const cy = 22 + i * 30
    return (
      <g key={r.key}>
        <text className="rk-chart__rowlabel" x={0} y={cy + 4}>{r.label}</text>
        <line className="rk-chart__range" x1={x(r.p10)} x2={x(r.p90)} y1={cy} y2={cy} />
        {Number.isFinite(r.p25) && Number.isFinite(r.p75) ? <line className="rk-chart__range rk-chart__range--iqr" x1={x(r.p25)} x2={x(r.p75)} y1={cy} y2={cy} /> : null}
        <circle className="rk-chart__dot" cx={x(r.median)} cy={cy} r={4}><title>{`${r.label}: median ${pct(r.median)}, 80% between ${pct(r.p10)} and ${pct(r.p90)}`}</title></circle>
        <text className="rk-chart__value" x={w} y={cy + 4} textAnchor="end">{pct(r.median)}</text>
      </g>
    )
  })
}

function HorizonsChart({ chart }) {
  const [ref, w] = useWidth()
  const rows = (chart.rows ?? []).filter(r => [r.p10, r.p90, r.median].every(Number.isFinite))
    .map(r => ({ ...r, key: r.horizon, label: HORIZON[r.horizon] ?? `${r.horizon} sessions` }))
  if (rows.length < 2) return null
  const lo = Math.min(...rows.map(r => r.p10), 0)
  const hi = Math.max(...rows.map(r => r.p90), 0)
  const LBL = w < 420 ? 92 : 116
  const x = linear(lo, hi, LBL, w - 56)
  const H = rows.length * 30 + 26
  return (
    <Figure
      source="Alpha Engine historical study, as cited"
      title={`${chart.symbol} returns by holding period`}
      caption="Median, middle half and 80% of historical outcomes"
      label={rows.map(r => `${r.label}: median ${pct(r.median)}, 80% between ${pct(r.p10)} and ${pct(r.p90)}`).join('; ')}
      table={<Table head={['Holding period', 'Median', '10th pct', '90th pct', 'Up']} rows={rows.map(r => [r.label, pct(r.median), pct(r.p10), pct(r.p90), Number.isFinite(r.pctPositive) ? pctPlain(r.pctPositive, 0) : '—'])} />}>
      <div ref={ref}>
        <svg width={w} height={H}>
          <line className="rk-chart__zero" x1={x(0)} x2={x(0)} y1={6} y2={H - 18} />
          <DistributionRows rows={rows} w={w} x={x} />
          <text className="rk-chart__tick" x={x(lo)} y={H - 4} textAnchor="middle">{pct(lo, 0)}</text>
          <text className="rk-chart__tick" x={x(0)} y={H - 4} textAnchor="middle">0</text>
          <text className="rk-chart__tick" x={x(hi)} y={H - 4} textAnchor="middle">{pct(hi, 0)}</text>
        </svg>
      </div>
    </Figure>
  )
}

const REGIME = Object.freeze({ monetary_policy: 'Fed policy', yield_curve: 'Yield curve', inflation_real_rates: 'Real rates', credit_and_labor: 'Credit and labor', credit_spread: 'Credit spreads' })
function RegimesChart({ chart }) {
  const [ref, w] = useWidth()
  const tables = (chart.tables ?? []).map(t => ({
    name: REGIME[t.regime] ?? String(t.regime).replace(/_/g, ' '),
    rows: (t.buckets ?? []).filter(b => [b.p10, b.p90, b.median].every(Number.isFinite))
      .map(b => ({ ...b, p25: null, p75: null, key: b.name, label: sentence(b.name) }))
  })).filter(t => t.rows.length)
  if (!tables.length) return null
  const all = tables.flatMap(t => t.rows)
  const lo = Math.min(...all.map(r => r.p10), 0)
  const hi = Math.max(...all.map(r => r.p90), 0)
  const LBL = w < 420 ? 110 : 140
  const x = linear(lo, hi, LBL, w - 56)
  return (
    <Figure
      source="Alpha Engine historical study, as cited"
      title={`${chart.asset} ${(HORIZON[chart.horizon] ?? `${chart.horizon}-session`).toLowerCase()} returns by macro regime`}
      caption="Median and 80% of outcomes in each regime"
      label={tables.map(t => `${t.name}: ${t.rows.map(r => `${r.label} median ${pct(r.median)}`).join(', ')}`).join('. ')}
      table={<Table head={['Regime', 'Median', '10th pct', '90th pct', 'Periods']} rows={tables.flatMap(t => t.rows.map(r => [`${t.name}: ${r.label}`, pct(r.median), pct(r.p10), pct(r.p90), r.n ?? '—']))} />}>
      <div ref={ref} className="rk-chart__multiples">
        {tables.map(t => (
          <div key={t.name}>
            <p className="rk-chart__group">{t.name}</p>
            <svg width={w} height={t.rows.length * 30 + 4}>
              <line className="rk-chart__zero" x1={x(0)} x2={x(0)} y1={4} y2={t.rows.length * 30 + 4} />
              <DistributionRows rows={t.rows} w={w} x={x} />
            </svg>
          </div>
        ))}
      </div>
    </Figure>
  )
}

const CONTRA_STATUS = Object.freeze({ regime_explained: 'Explained by conditions', sample_limited: 'Limited by sample size', unresolved: 'Unresolved' })
/** Two of Alpha Engine's own results that disagree, side by side, with what may explain the difference. */
function ContradictionChart({ chart }) {
  if (!chart.sideA?.claim || !chart.sideB?.claim) return null
  return (
    <Figure source="Alpha Engine evidence record, as cited" title={`Where the evidence disagrees: ${chart.title}`} caption={CONTRA_STATUS[chart.status] ?? null}
      label={`One result: ${chart.sideA.claim} The other: ${chart.sideB.claim}${chart.condition ? ` What may explain it: ${chart.condition}` : ''}`}>
      <div className="rk-contra">
        {[['One result', chart.sideA], ['The other', chart.sideB]].map(([label, side]) => (
          <div key={label} className="rk-contra__side">
            <p className="rk-label">{label}</p>
            {side.metric ? <p className="rk-contra__metric rk-num">{side.metric}</p> : null}
            <p className="rk-meta">{side.claim}</p>
          </div>
        ))}
      </div>
      {chart.condition ? <p className="rk-contra__why"><strong>What may explain it.</strong> {chart.condition}</p> : null}
    </Figure>
  )
}

const CHARTS = Object.freeze({ fundamentals: FundamentalsChart, analogs: AnalogsChart, horizons: HorizonsChart, regimes: RegimesChart, contradiction: ContradictionChart })
/** The chart for one citation's stored series, or nothing when the series has no chart of its own. */
export function EvidenceChart({ chart }) {
  const C = CHARTS[chart?.type]
  return C ? <C chart={chart} /> : null
}
export const hasEvidenceChart = chart => Boolean(CHARTS[chart?.type])
