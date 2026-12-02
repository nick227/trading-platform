import { useState } from 'react'
import { Link } from 'react-router-dom'
import RangeCard, { marketLabel } from './RangeCard'
import { BandChart, MissesTable, WeeklyCoverageChart } from './TrackRecordCharts'
import { SAMPLE_TICKERS, SOURCE, loadEngineHealth, loadMarketWeather, loadRangeContext, loadTrackRecord,
  loadWhatWeTested } from './data'
import { useSection } from './useSection'
import './alphaEnginePublic.css'

/**
 * Public Alpha Engine page: what the engine measures, how honest it has been, and what we tested.
 * One scroll of independent sections; each loads on its own and hides itself if its data is unavailable.
 */
function Section({ id, title, lede, state, children, sample = true }) {
  if (state.status === 'hidden') return null
  return (
    <section className="tl-section aep-section" id={id} aria-labelledby={`${id}-title`} data-testid={`aep-${id}`}>
      <div className="tl-section-head">
        <h2 className="tl-section-title" id={`${id}-title`}>{title}</h2>
        {sample && SOURCE === 'fixture' ? <span className="aep-sample">Sample data</span> : null}
      </div>
      {lede ? <p className="aep-lede">{lede}</p> : null}
      {state.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : children(state.data)}
    </section>
  )
}

function MarketWeather() {
  const state = useSection(loadMarketWeather)
  return (
    <Section id="weather" title="Market weather" state={state}
             lede="How much the overall market usually moves in a week, given how nervous it is today.">
      {(d) => {
        const ctx = d.researchContext ?? {}
        const week = d.portfolioRisk?.page?.normalWeek
        const vix = ctx.marketState?.vixClose
        const mood = marketLabel(vix)
        if (!week || !mood) return null
        return (
          <div className="aep-weather">
            <div className="card card-pad-md aep-weather__main">
              <p className="aep-weather__mood">{mood[0].toUpperCase() + mood.slice(1)}</p>
              <p className="aep-weather__line">
                A normal week for the S&amp;P 500 (SPY) is about <strong className="tl-num">±{(week.halfWidthPct * 100).toFixed(1)}%</strong>,
                {' '}or <strong className="tl-num">±${week.halfWidthDollars.toFixed(2)}</strong> per share.
              </p>
              {d.portfolioRisk?.page?.honestyLine ? <p className="tl-small tl-muted">{d.portfolioRisk.page.honestyLine}</p> : null}
            </div>
            <dl className="aep-weather__stats">
              <div><dt>VIX</dt><dd className="tl-num">{vix.toFixed(1)}</dd></div>
              {typeof ctx.marketState?.vixToVix3m === 'number' ? (
                <div><dt>Near-term vs 3-month</dt><dd className="tl-num">{ctx.marketState.vixToVix3m.toFixed(2)}</dd></div>
              ) : null}
              {typeof ctx.marketState?.spyRealizedVol21 === 'number' ? (
                <div><dt>Last month's actual swings</dt><dd className="tl-num">{(ctx.marketState.spyRealizedVol21 * 100).toFixed(0)}% a year</dd></div>
              ) : null}
              <div><dt>As of</dt><dd>{ctx.asOfSession}</dd></div>
            </dl>
          </div>
        )
      }}
    </Section>
  )
}

function CheckStock() {
  const [input, setInput] = useState(SAMPLE_TICKERS[0] ?? 'AAPL')
  const [ticker, setTicker] = useState(SAMPLE_TICKERS[0] ?? 'AAPL')
  const card = useSection(() => loadRangeContext(ticker), [ticker])
  return (
    <section className="tl-section aep-section" id="check" aria-labelledby="check-title" data-testid="aep-check">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="check-title">Check any stock</h2>
        {SOURCE === 'fixture' ? <span className="aep-sample">Sample data</span> : null}
      </div>
      <p className="aep-lede">See how far a stock usually moves in a week, and how today compares.</p>
      <form className="aep-search" role="search" onSubmit={(e) => { e.preventDefault(); setTicker(input.trim().toUpperCase()) }}>
        <label className="tl-visually-hidden" htmlFor="aep-ticker">Ticker</label>
        <input id="aep-ticker" className="aep-search__input" value={input} placeholder="Ticker, e.g. AAPL"
               onChange={(e) => setInput(e.target.value)} autoComplete="off" spellCheck="false" />
        <button className="btn btn-primary" type="submit">Show range</button>
        {SOURCE === 'fixture' ? (
          <span className="tl-small tl-muted">Try {SAMPLE_TICKERS.join(', ')}</span>
        ) : null}
      </form>
      {card.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
      {card.status === 'ready' ? <RangeCard context={card.data} showBadge={false} /> : null}
      {card.status === 'hidden' ? (
        <p className="tl-muted aep-empty">No range for {ticker} yet. We cover about 140 actively traded US stocks.</p>
      ) : null}
    </section>
  )
}

function TrackRecord() {
  const state = useSection(loadTrackRecord)
  return (
    <Section id="track-record" title="Track record" state={state}
             lede="Every range comes with a promise: the stock lands inside it 4 weeks out of 5. Here is how that promise has held up.">
      {(d) => (
        <div className="aep-track">
          <div className="card card-pad-md">
            <h3 className="aep-h3">Promised vs actual, week by week</h3>
            <WeeklyCoverageChart weekly={d.weekly} />
          </div>
          <div className="aep-track__row">
            <div className="card card-pad-md">
              <h3 className="aep-h3">By how much the stock moved that day</h3>
              <BandChart byBand={d.byBand} promised={d.weekly?.[0]?.promised ?? 0.8} />
            </div>
            <div className="card card-pad-md">
              <h3 className="aep-h3">Recent misses</h3>
              <p className="tl-small tl-muted">Weeks where a stock finished outside its range. They should happen about 1 week in 5.</p>
              <MissesTable misses={d.misses} />
            </div>
          </div>
        </div>
      )}
    </Section>
  )
}

const VERDICT = { shipped: 'Shipped', did_not_help: "Didn't help", testing: 'Still testing' }

function WhatWeTested() {
  const state = useSection(loadWhatWeTested)
  return (
    <Section id="tested" title="What we tested" state={state} sample={false}
             lede="Ideas we tried, how we tested them, and what happened, including the ones that didn't work.">
      {(d) => (
        <div className="aep-ideas">
          {(d.ideas ?? []).map((idea) => (
            <article key={idea.name} className="card card-pad-md aep-idea">
              <header className="aep-idea__head">
                <h3 className="aep-h3">{idea.name}</h3>
                <span className={`aep-verdict aep-verdict--${idea.verdict}`}>{VERDICT[idea.verdict] ?? idea.verdict}</span>
              </header>
              <p><span className="aep-idea__k">Idea</span>{idea.claim}</p>
              <p><span className="aep-idea__k">Test</span>{idea.test}</p>
              {idea.result ? <p><span className="aep-idea__k">Result</span>{idea.result}</p> : null}
            </article>
          ))}
        </div>
      )}
    </Section>
  )
}

const POWERS = [
  { to: '/assets/AAPL', title: 'Stock pages', text: 'Every covered stock shows its normal week and how today compares.' },
  { to: '/portfolio', title: 'Your portfolio', text: 'A typical bad week for your holdings, and where your risk is concentrated.' },
  { to: '/strategies', title: 'Paper bots', text: 'Bots that size trades by how much the market is moving, tracked against fixed-size bots.' },
  { to: '/research-partners', title: 'Research assistant', text: 'Answers about risk and movement grounded in these numbers, never a price prediction.' },
]

function Powers() {
  return (
    <section className="tl-section aep-section" id="powers" aria-labelledby="powers-title">
      <div className="tl-section-head"><h2 className="tl-section-title" id="powers-title">Where it powers TradeLoom</h2></div>
      <div className="aep-powers">
        {POWERS.map((p) => (
          <Link key={p.to} to={p.to} className="card card-pad-md card-outline aep-power">
            <span className="aep-h3">{p.title}</span>
            <span className="tl-small tl-muted">{p.text}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function Health() {
  const state = useSection(loadEngineHealth)
  if (state.status !== 'ready') return null
  const h = state.data
  const run = h.lastRun ? new Date(h.lastRun).toUTCString().replace(' GMT', ' UTC') : null
  return (
    <footer className="aep-health tl-small tl-muted" data-testid="aep-health">
      <span className={`aep-health__dot aep-health__dot--${h.status === 'healthy' ? 'ok' : 'warn'}`} aria-hidden="true" />
      <span>Engine {h.status === 'healthy' ? 'healthy' : 'degraded'}</span>
      <span>Data as of {h.asOfSession}</span>
      {run ? <span>Last update {run}</span> : null}
      {h.stocksCovered ? <span>{h.stocksCovered} stocks covered</span> : null}
      {SOURCE === 'fixture' ? <span className="aep-sample">Sample data</span> : null}
    </footer>
  )
}

export default function AlphaEnginePublicPage() {
  return (
    <main className="tl-page aep-page" data-testid="alpha-engine-public">
      <header className="aep-hero">
        <p className="aep-eyebrow">Alpha Engine</p>
        <h1 className="tl-title">How much things move, and how often we're right about it</h1>
        <p className="tl-lede">
          Alpha Engine measures how far stocks and portfolios usually move in a week, and publishes how often those
          ranges held. It doesn't pick stocks: no idea we've tested for predicting direction has passed yet, and
          we'll tell you here when one does.
        </p>
      </header>
      <MarketWeather />
      <CheckStock />
      <TrackRecord />
      <WhatWeTested />
      <Powers />
      <Health />
    </main>
  )
}
