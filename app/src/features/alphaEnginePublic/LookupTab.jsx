import { useState } from 'react'
import { useSection } from './useSection'
import { EXAMPLE_TICKERS, loadStock } from './data'
import { dollars, money, pct, range, signedPct, sizePosition } from './rules'
import { Chip, Hero, Section, Stats, StopBar } from './parts'

function EngineData({ context }) {
  const w = range(context, '5')
  const m = range(context, '21')
  const rel = (context.rangeReliability?.historicalSimulation ?? []).find((r) => r.horizonSessions === 5)
  const today = context.unusualMove
  const vix = context.marketState?.vixClose
  return (
    <Stats cols={4} items={[
      ['80% weekly range', `${money(w.lower80)} – ${money(w.upper80)}`, `±${pct(w.width80Pct / 2, 1)}`],
      ['50% weekly range', `${money(w.lower50)} – ${money(w.upper50)}`, `±${pct(w.width50Pct / 2, 1)}`],
      m ? ['80% monthly range', `${money(m.lower80)} – ${money(m.upper80)}`, `±${pct(m.width80Pct / 2, 1)}`] : null,
      today?.band80 ? ["Today's move", signedPct(today.return1d), `80% daily band ${signedPct(today.band80[0])} to ${signedPct(today.band80[1])}`] : null,
      rel ? ['Weekly ranges held in testing', pct(rel.coverage80), `target 80% · all covered stocks`] : null,
      typeof vix === 'number' ? ['VIX', vix.toFixed(1), `on ${context.marketState.asOfSession ?? context.asOfSession}`] : null,
      ['Direction forecasts', `${context.directionalSignal?.validatedStrategies ?? 0} validated`, 'Ranges measure size, not direction'],
    ]} />
  )
}

export default function LookupTab() {
  const [query, setQuery] = useState({ ticker: EXAMPLE_TICKERS[0], limit: 500 })
  const [draft, setDraft] = useState({ ticker: EXAMPLE_TICKERS[0], limit: '500' })
  const ctx = useSection(() => loadStock(query.ticker).then((c) => c ?? { missing: true }), [query.ticker])
  const submit = (e) => {
    e.preventDefault()
    const limit = Math.max(0, Number(String(draft.limit).replace(/[$,]/g, '')) || 0)
    setQuery({ ticker: draft.ticker.trim().toUpperCase(), limit })
  }
  return (
    <Section id="lookup" title="Stock lookup" lede="Enter a ticker and your weekly loss limit. You get a share count and a stop price." state={ctx}>
      {(context) => {
        const res = context && !context.missing ? sizePosition(context, query.limit) : null
        return (
          <>
            <form className="aep-check" onSubmit={submit}>
              <label className="aep-field">
                <span className="tl-field-label">Ticker</span>
                <input value={draft.ticker} onChange={(e) => setDraft({ ...draft, ticker: e.target.value })}
                       className="tl-input aep-input--ticker" autoComplete="off" spellCheck="false" />
              </label>
              <label className="aep-field">
                <span className="tl-field-label">Weekly loss limit</span>
                <span className="tl-input-prefix"><span aria-hidden="true">$</span>
                  <input value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })}
                         className="tl-input aep-input--money" inputMode="decimal" aria-label="Weekly loss limit in dollars" />
                </span>
              </label>
              <button type="submit" className="tl-btn tl-btn--primary">Calculate</button>
              <span className="aep-try" role="group" aria-label="Examples">
                {EXAMPLE_TICKERS.map((t) => (
                  <button key={t} type="button" className="aep-try__btn" aria-pressed={query.ticker === t}
                          onClick={() => { setDraft({ ...draft, ticker: t }); setQuery({ ...query, ticker: t }) }}>{t}</button>
                ))}
              </span>
            </form>
            {res ? (
              <>
                <Hero label={`Max shares of ${context.symbol}`} value={res.shares.toLocaleString('en-US')}>
                  <span>{dollars(res.cost)} at {money(res.range.close)}</span>
                  <span>Stop {money(res.stop)}</span>
                  <span className="aep-neg">{dollars(-res.lossIfStopHit)} if stop hit ({money(res.perShare)}/share)</span>
                  {res.today?.flag ? <Chip tone="warn">Wait: today's move is outside its 80% daily band</Chip> : null}
                </Hero>
                <StopBar range={res.range} stop={res.stop} />
                <h3 className="aep-h3">Engine data for {context.symbol} · prices through {context.asOfSession}</h3>
                <EngineData context={context} />
              </>
            ) : context && !context.missing ? (
              <p className="tl-section-note">{context.symbol}: no weekly range (ETFs and funds aren't covered). The engine covers about 140 US stocks.</p>
            ) : (
              <p className="tl-section-note">{query.ticker || 'That ticker'}: no engine data. The engine covers about 140 US stocks.</p>
            )}
          </>
        )
      }}
    </Section>
  )
}
