import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { loadMyStocks } from './data'
import { RULES, dollars, holdingRows, money, pct, portfolioSummary } from './rules'
import { Chip, Section, SignInPrompt } from './parts'

const ACTION_TONE = { Wait: 'warn', Trim: 'neg', Hold: 'muted' }
const signedX = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}×`)

function Portfolio({ my }) {
  const p = portfolioSummary(my.portfolioRisk)
  if (!p) return null
  return (
    <Section id="portfolio" title="Your portfolio this week">
      {() => (
        <div className="aep-stats">
          <div className="aep-stat"><span className="aep-stat__n aep-neg">{dollars(p.badWeek)}</span><span className="aep-stat__l">Bad week (1 week in 10 is worse)</span></div>
          <div className="aep-stat"><span className="aep-stat__n aep-pos">+{dollars(p.goodWeek)}</span><span className="aep-stat__l">Good week (1 week in 10 is better)</span></div>
          <div className="aep-stat"><span className="aep-stat__n">±{pct(p.halfWidthPct, 1)}</span><span className="aep-stat__l">Normal weekly swing</span></div>
          {p.top ? (
            <div className="aep-stat"><span className="aep-stat__n">{p.top.ticker} {pct(p.top.riskShare)}</span>
              <span className="aep-stat__l">Largest share of risk ({pct(p.top.valueShare)} of value)</span></div>
          ) : null}
          {p.coverage != null ? <div className="aep-stat"><span className="aep-stat__n">{pct(p.coverage)}</span><span className="aep-stat__l">of weeks stayed in this range in testing</span></div> : null}
        </div>
      )}
    </Section>
  )
}

function Holdings({ my }) {
  const { rows, uncovered } = holdingRows(my)
  return (
    <Section id="holdings" title="Your holdings" aside={my.session ? <span className="aep-aside">Engine session {my.session}</span> : null}>
      {() => (
        <>
          {rows.length ? (
            <div className="aep-scroll">
              <table className="aep-table aep-holdings">
                <thead>
                  <tr>
                    <th>Stock</th><th className="tl-num">Shares</th><th className="tl-num">Close</th>
                    <th className="tl-num">Weekly range (80%)</th><th className="tl-num">Stop price</th><th className="tl-num">Loss at stop</th>
                    <th className="tl-num">Today</th><th className="tl-num">% of value</th><th className="tl-num">% of risk</th><th>Action</th><th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.ticker}>
                      <td className="aep-table__sym"><Link to={`/assets/${r.ticker}`}>{r.ticker}</Link></td>
                      <td className="tl-num">{r.shares.toLocaleString('en-US')}</td>
                      <td className="tl-num">{money(r.close)}</td>
                      <td className="tl-num aep-nowrap">{money(r.lower80)} – {money(r.upper80)}</td>
                      <td className="tl-num aep-strong">{money(r.stop)}</td>
                      <td className="tl-num aep-neg">{dollars(-r.lossAtStop)}</td>
                      <td className="tl-num">{signedX(r.move)}</td>
                      <td className="tl-num">{r.valueShare == null ? '—' : pct(r.valueShare)}</td>
                      <td className="tl-num">{r.riskShare == null ? '—' : pct(r.riskShare)}</td>
                      <td><Chip tone={ACTION_TONE[r.action]}>{r.action}</Chip></td>
                      <td className="tl-muted aep-nowrap">{r.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {uncovered.length ? <p className="tl-small tl-muted">No weekly range for {uncovered.join(', ')}: ranges cover single stocks only. {uncovered.length > 1 ? 'They are' : 'It is'} still counted in the portfolio numbers above.</p> : null}
          <dl className="aep-defs">
            <div><dt>Weekly range (80%)</dt><dd>The price stays inside it in 8 of 10 weeks.</dd></div>
            <div><dt>Stop price</dt><dd>Just below the weekly range, so normal moves don't trigger it.</dd></div>
            <div><dt>Today</dt><dd>Today's move divided by the stock's average daily move.</dd></div>
            <div><dt>Wait</dt><dd>Today moved {RULES.waitAtMoveX}× average or more. Let it settle before acting.</dd></div>
            <div><dt>Trim</dt><dd>Its share of risk is over {RULES.trimAtRiskRatio}× its share of value.</dd></div>
          </dl>
        </>
      )}
    </Section>
  )
}

export default function MyStocksTab() {
  const { user, sessionLoading } = useAuth() ?? {}
  const my = useSection(() => (user ? loadMyStocks() : Promise.resolve(null)), [user?.id])
  if (sessionLoading) return <div className="aep-skeleton" aria-hidden="true" />
  if (!user) {
    return <SignInPrompt id="holdings" title="Your holdings" what="Sign in to see a stop price, a loss at stop and an action for every stock you own." />
  }
  if (my.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (my.status !== 'ready') return null
  if (!my.data.holdings.length) {
    return (
      <section className="card card-pad-md aep-section">
        <h2 className="aep-section__title">Your holdings</h2>
        <p className="tl-muted">No holdings yet. Use <Link to="/alpha-engine/lookup">Stock lookup</Link> to size a first position.</p>
      </section>
    )
  }
  return (
    <>
      <Portfolio my={my.data} />
      <Holdings my={my.data} />
    </>
  )
}
