import { useState } from 'react'
import { useSection } from './useSection'
import { EXAMPLE_TICKERS, loadStock } from './data'
import { dollars, money, moveSigned, pct, range, sizePosition } from './rules'
import { Section, StopBar } from './parts'

const signedPct = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`

function EngineData({ context }) {
  const w = range(context, '5')
  const m = range(context, '21')
  const move = moveSigned(context)
  const base = context.baseRates?.views?.[0]?.horizons?.['5']
  const rel = (context.rangeReliability?.historicalSimulation ?? []).find((r) => r.horizonSessions === 5)
  const facts = [
    ['Close', `${money(w.close)}`, `session ${context.asOfSession}`],
    ['Weekly range (80%)', `${money(w.lower80)} – ${money(w.upper80)}`, `±${pct(w.width80Pct / 2, 1)}`],
    ['Weekly range (50%)', `${money(w.lower50)} – ${money(w.upper50)}`, `±${pct(w.width50Pct / 2, 1)}`],
    m ? ['Monthly range (80%)', `${money(m.lower80)} – ${money(m.upper80)}`, `±${pct(m.width80Pct / 2, 1)}`] : null,
    move != null ? ['Today\'s move', `${move > 0 ? '+' : move < 0 ? '−' : ''}${Math.abs(move).toFixed(1)}× average`, 'vs. its average daily move'] : null,
    base ? ['After days like today', `up in ${pct(base.pct_up)} of weeks`, `median ${signedPct(base.median)}${base.episodes ? ` · ${base.episodes} past episodes` : ''}`] : null,
    base ? ['Typical week after', `${signedPct(base.p10)} to ${signedPct(base.p90)}`, '10th to 90th percentile'] : null,
    typeof context.marketState?.vixClose === 'number' ? ['Market volatility (VIX)', context.marketState.vixClose.toFixed(1), `session ${context.marketState.asOfSession ?? context.asOfSession}`] : null,
    rel ? ['Weekly ranges held in testing', pct(rel.coverage80), `${rel.n.toLocaleString('en-US')} ranges, all stocks`] : null,
    context.directionalSignal ? ['Direction signal', context.directionalSignal.validatedStrategies ? `${context.directionalSignal.validatedStrategies} validated` : 'None validated', 'The engine measures size of moves, not direction'] : null,
  ].filter(Boolean)
  return (
    <dl className="aep-facts">
      {facts.map(([k, v, sub]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd>{sub ? <dd className="aep-facts__sub">{sub}</dd> : null}</div>
      ))}
    </dl>
  )
}

export default function LookupTab() {
  const [query, setQuery] = useState({ ticker: EXAMPLE_TICKERS[0], budget: 500 })
  const [draft, setDraft] = useState({ ticker: EXAMPLE_TICKERS[0], budget: '500' })
  const ctx = useSection(() => loadStock(query.ticker).then((c) => c ?? { missing: true }), [query.ticker])
  const submit = (e) => {
    e.preventDefault()
    const budget = Math.max(0, Number(String(draft.budget).replace(/[$,]/g, '')) || 0)
    setQuery({ ticker: draft.ticker.trim().toUpperCase(), budget })
  }
  return (
    <Section id="lookup" title="Stock lookup" lede="Enter a stock and the most you're willing to lose in a week. You get a share count and a stop price." state={ctx}>
      {(context) => {
        const res = context && !context.missing ? sizePosition(context, query.budget) : null
        return (
          <>
            <form className="aep-check" onSubmit={submit}>
              <label className="aep-field">
                <span>Ticker</span>
                <input value={draft.ticker} onChange={(e) => setDraft({ ...draft, ticker: e.target.value })}
                       className="aep-input aep-input--ticker" autoComplete="off" spellCheck="false" />
              </label>
              <label className="aep-field">
                <span>Max loss per week</span>
                <span className="aep-input-wrap"><span aria-hidden="true">$</span>
                  <input value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })}
                         className="aep-input" inputMode="decimal" aria-label="Max loss per week in dollars" />
                </span>
              </label>
              <button type="submit" className="tl-btn tl-btn--primary">Calculate</button>
              <span className="aep-try">
                {EXAMPLE_TICKERS.map((t) => (
                  <button key={t} type="button" className="aep-try__btn"
                          onClick={() => { setDraft({ ...draft, ticker: t }); setQuery({ ...query, ticker: t }) }}>{t}</button>
                ))}
              </span>
            </form>
            {res ? (
              <>
                <div className="aep-stats aep-stats--grid">
                  <div className="aep-stat"><span className="aep-stat__n">{res.shares.toLocaleString('en-US')}</span><span className="aep-stat__l">Max shares</span></div>
                  <div className="aep-stat"><span className="aep-stat__n">{dollars(res.cost)}</span><span className="aep-stat__l">Cost at {money(res.range.close)}</span></div>
                  <div className="aep-stat"><span className="aep-stat__n">{money(res.stop)}</span><span className="aep-stat__l">Stop price</span></div>
                  <div className="aep-stat"><span className="aep-stat__n aep-neg">{dollars(-res.lossAtStop)}</span><span className="aep-stat__l">Loss if the stop is hit</span></div>
                  <div className="aep-stat">
                    <span className={`aep-stat__n${res.unusual ? ' aep-warn' : ''}`}>{res.moveX != null ? `${res.moveX.toFixed(1)}×` : '—'}</span>
                    <span className="aep-stat__l">Today's move vs. average{res.unusual ? ' · wait' : ''}</span>
                  </div>
                </div>
                <StopBar range={res.range} stop={res.stop} />
                <h3 className="aep-h3 aep-h3--gap">Engine data for {context.symbol}</h3>
                <EngineData context={context} />
              </>
            ) : (
              <p className="tl-muted aep-empty">No engine data for {query.ticker || 'that ticker'}. The engine covers about 140 US stocks with weekly ranges.</p>
            )}
          </>
        )
      }}
    </Section>
  )
}
