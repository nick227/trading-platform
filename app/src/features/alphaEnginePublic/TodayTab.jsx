import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { SAMPLE_TICKERS, loadRangeContext, loadToday } from './data'
import { checkStock, money, portfolioRisk, todaysMoves } from './rules'
import { Chip, Section, SignInPrompt, StopBar } from './parts'

const ACTION_TONE = { Wait: 'warn', Stop: 'neg', Trim: 'neg', Size: 'accent', Hold: 'muted' }
const dollars = (x) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`

function Moves({ today }) {
  return (
    <Section id="moves" title="Your moves today" state={today}>
      {(data) => {
        const watch = new Set(data.watchlist)
        return (
          <table className="aep-table aep-moves">
            <thead><tr><th>Stock</th><th>Action</th><th className="tl-num">Number</th><th>Why</th></tr></thead>
            <tbody>
              {todaysMoves(data).map((r) => (
                <tr key={r.ticker}>
                  <td className="aep-table__sym">{r.ticker}{watch.has(r.ticker) ? <span className="aep-watch" title="Watchlist"> ☆</span> : null}</td>
                  <td><Chip tone={ACTION_TONE[r.action]}>{r.action}</Chip></td>
                  <td className="tl-num aep-moves__n">{r.number}</td>
                  <td className="tl-muted">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      }}
    </Section>
  )
}

function Risk({ today }) {
  return (
    <Section id="risk" title="Portfolio risk" state={today}>
      {(data) => {
        const r = portfolioRisk(data.portfolioRisk)
        if (!r) return null
        return (
          <div className="aep-stats">
            <div className="aep-stat">
              <span className="aep-stat__n aep-neg">{dollars(r.badWeek)}</span>
              <span className="aep-stat__l">A bad week. 1 week in 10 is worse.</span>
            </div>
            {r.driver ? (
              <div className="aep-stat">
                <span className="aep-stat__n">{Math.round(r.driver.riskShare * 100)}%</span>
                <span className="aep-stat__l">of that risk is {r.driver.ticker}</span>
              </div>
            ) : null}
          </div>
        )
      }}
    </Section>
  )
}

function CheckStock() {
  const [query, setQuery] = useState({ ticker: SAMPLE_TICKERS[0], budget: 500 })
  const [draft, setDraft] = useState({ ticker: SAMPLE_TICKERS[0], budget: '500' })
  const ctx = useSection(() => loadRangeContext(query.ticker).then((c) => c ?? { missing: true }), [query.ticker])
  const submit = (e) => {
    e.preventDefault()
    const budget = Math.max(0, Number(String(draft.budget).replace(/[$,]/g, '')) || 0)
    setQuery({ ticker: draft.ticker.trim().toUpperCase(), budget })
  }
  return (
    <Section id="check" title="Check a stock" state={ctx}>
      {(context) => {
        const res = context && !context.missing ? checkStock(context, query.budget) : null
        return (
          <>
            <form className="aep-check" onSubmit={submit}>
              <label className="aep-field">
                <span>Ticker</span>
                <input value={draft.ticker} onChange={(e) => setDraft({ ...draft, ticker: e.target.value })}
                       className="aep-input aep-input--ticker" autoComplete="off" spellCheck="false" />
              </label>
              <label className="aep-field">
                <span>Weekly loss budget</span>
                <span className="aep-input-wrap"><span aria-hidden="true">$</span>
                  <input value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })}
                         className="aep-input" inputMode="decimal" />
                </span>
              </label>
              <button type="submit" className="tl-btn tl-btn--primary">Check</button>
              <span className="aep-try">
                {SAMPLE_TICKERS.map((t) => (
                  <button key={t} type="button" className="aep-try__btn"
                          onClick={() => { setDraft({ ...draft, ticker: t }); setQuery({ ...query, ticker: t }) }}>{t}</button>
                ))}
              </span>
            </form>
            {res ? (
              <>
                <div className="aep-stats aep-stats--3">
                  <div className="aep-stat"><span className="aep-stat__n">{res.shares}</span><span className="aep-stat__l">max shares</span></div>
                  <div className="aep-stat"><span className="aep-stat__n">{money(res.stop)}</span><span className="aep-stat__l">stop, below the 80% weekly range</span></div>
                  <div className="aep-stat">
                    <span className={`aep-stat__n${res.unusual ? ' aep-warn' : ''}`}>{res.moveX != null ? `${res.moveX.toFixed(1)}×` : '—'}</span>
                    <span className="aep-stat__l">today's move vs usual · {res.unusual ? 'unusual' : 'normal'}</span>
                  </div>
                </div>
                <StopBar range={res.range} stop={res.stop} />
              </>
            ) : (
              <p className="tl-muted aep-empty">No range for {query.ticker || 'that ticker'}.</p>
            )}
          </>
        )
      }}
    </Section>
  )
}

export default function TodayTab() {
  const { user } = useAuth() ?? {}
  const today = useSection(() => (user ? loadToday() : Promise.resolve(null)), [user?.id])
  return (
    <>
      {user ? <Moves today={today} /> : <SignInPrompt id="moves" title="Your moves today" what="One action for each stock you own or watch." />}
      <CheckStock />
      {user ? <Risk today={today} /> : <SignInPrompt id="risk" title="Portfolio risk" what="What a bad week costs your portfolio, in dollars." />}
    </>
  )
}
