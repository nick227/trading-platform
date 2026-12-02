import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { useSection } from './useSection'
import { loadMyStocks } from './data'
import { RULES, dollars, holdingRows, money, pct, portfolioSummary, signedPct } from './rules'
import { Chip, Hero, Section, SignInPrompt, Stats } from './parts'

function Portfolio({ my }) {
  const p = portfolioSummary(my.portfolioRisk)
  if (!p) return null
  const m = p.byMarket
  return (
    <Section id="portfolio" title="Your portfolio this week">
      {() => (
        <>
          <Hero label="Bad week · 1 week in 10 ends worse" value={dollars(p.badWeek)}>
            <span>Good week +{dollars(p.goodWeek)}</span>
            <span className="tl-muted">80% weekly range ±{pct(p.halfWidthPct, 1)} of value</span>
          </Hero>
          <Stats cols={4} items={[
            p.top ? [`Share of risk: ${p.top.ticker}`, pct(p.top.riskShare), `${pct(p.top.valueShare)} of value`] : null,
            p.diversification ? ['Diversification', dollars(p.diversification.saved), `${dollars(p.diversification.standalone)} as separate stocks → ${dollars(p.diversification.combined)} together`] : null,
            p.beta != null ? ['Beta to SPY', p.beta.toFixed(2), `SPY −1% → portfolio about −${p.beta.toFixed(1)}%`] : null,
            p.held != null ? ['Portfolio ranges held in testing', pct(p.held), `target 80%${m ? ` · big-move weeks ${pct(m.bigMoveWeeksInHindsight)} · down weeks ${pct(m.downWeeks)}` : ''}`] : null,
          ]} />
        </>
      )}
    </Section>
  )
}

function Holdings({ my }) {
  const { rows, uncovered } = holdingRows(my)
  return (
    <Section id="holdings" title="Your holdings" aside={my.session ? <span className="tl-section-note">Prices through {my.session}</span> : null}>
      {() => (
        <>
          {rows.length ? (
            <div className="aep-scroll">
              <table className="tl-table aep-holdings">
                <caption className="tl-visually-hidden">Your holdings with stop prices</caption>
                <thead>
                  <tr>
                    <th scope="col">Stock</th>
                    <th scope="col" className="r">Stop price</th>
                    <th scope="col" className="r">Loss if stop hit</th>
                    <th scope="col">Today</th>
                    <th scope="col" className="r">Risk ÷ value</th>
                    <th scope="col" className="r">Shares</th>
                    <th scope="col" className="r tl-hide-sm">Close</th>
                    <th scope="col" className="r tl-hide-sm">80% weekly range</th>
                    <th scope="col" className="r tl-hide-sm">Today's move</th>
                    <th scope="col" className="r tl-hide-sm">Share of value</th>
                    <th scope="col" className="r tl-hide-sm">Share of risk</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.ticker}>
                      <th scope="row" className="aep-sym"><Link to={`/assets/${r.ticker}`}>{r.ticker}</Link></th>
                      <td className="r aep-strong">{money(r.stop)}</td>
                      <td className="r aep-neg">{dollars(-r.lossIfStopHit)}</td>
                      <td>{r.wait ? <Chip tone="warn">Wait</Chip> : <span className="tl-muted">—</span>}</td>
                      <td className={`r${r.ratioFlag ? ' aep-warn aep-strong' : ''}`}>{r.ratio == null ? '—' : `${r.ratio.toFixed(1)}×`}</td>
                      <td className="r">{r.shares.toLocaleString('en-US')}</td>
                      <td className="r tl-hide-sm">{money(r.close)}</td>
                      <td className="r tl-hide-sm aep-nowrap">{money(r.lower80)} – {money(r.upper80)}</td>
                      <td className="r tl-hide-sm aep-nowrap">{r.today ? `${signedPct(r.today.return1d)} (band ${signedPct(r.today.band80[0])} to ${signedPct(r.today.band80[1])})` : '—'}</td>
                      <td className="r tl-hide-sm">{r.valueShare == null ? '—' : pct(r.valueShare)}</td>
                      <td className="r tl-hide-sm">{r.riskShare == null ? '—' : pct(r.riskShare)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {uncovered.length ? <p className="tl-section-note">{uncovered.join(', ')}: no weekly range (ETFs and funds aren't covered). Included in the portfolio numbers above.</p> : null}
          <details className="aep-defs">
            <summary>What the columns mean</summary>
            <dl>
              <div><dt>80% weekly range</dt><dd>The price ends the week inside it 8 weeks in 10.</dd></div>
              <div><dt>Stop price</dt><dd>Just below the 80% weekly range. About 1 week in 10 ends below it.</dd></div>
              <div><dt>Loss if stop hit</dt><dd>Shares × (close − stop). Gaps can fill below the stop, so it isn't a maximum.</dd></div>
              <div><dt>Wait</dt><dd>Today's move is outside the stock's 80% daily band. Let it settle before adding or cutting.</dd></div>
              <div><dt>Risk ÷ value</dt><dd>Share of the portfolio's risk divided by share of its value. Above {RULES.riskRatioFlag}× is marked.</dd></div>
            </dl>
          </details>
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
    return <SignInPrompt id="holdings" title="Your holdings" what="Sign in to see a stop price and a loss if stop hit for every stock you own." />
  }
  if (my.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (my.status !== 'ready') return null
  if (!my.data.holdings.length) {
    return (
      <section className="tl-section aep-section">
        <h2 className="tl-section-title">Your holdings</h2>
        <p className="tl-section-note">0 holdings. Use <Link to="/alpha-engine/lookup">Stock lookup</Link> to size a first position.</p>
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
