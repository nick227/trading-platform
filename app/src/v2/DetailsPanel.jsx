import { ctMinutes, ctTime, dollars, FEED_SENTENCE, FEED_LABEL, minutesLabel, price, setupName } from './format.js'
import { budgetText } from './TopBar.jsx'
import { evidenceSentence, sizeLong } from './sizing.js'

const NEXT_PHASE = 'Planning, watching and auto-buy arrive in the next build phase.'

function ageText(ms) {
  if (ms == null) return 'never'
  if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min ago`
  return `${Math.round(ms / 3_600_000)} h ago`
}

function TodaySummary({ today }) {
  if (!today) return <div className="panel-empty">Loading…</div>
  const now = Date.parse(today.now)
  const next = today.plan.predictions.find((p) => Date.parse(p.windowStartAt) > now)
  const risk = today.risk
  return (
    <>
      <div className="panel-head"><h2>Today’s Summary</h2></div>
      <div className="details-body">
        <div className="card">
          <h3>Result</h3>
          <p className={risk.realizedPnlCents > 0 ? 'up' : risk.realizedPnlCents < 0 ? 'down' : ''}>
            {risk.tradesTaken === 0 ? 'No trades yet today' : `${dollars(risk.realizedPnlCents, { signed: true })} from ${risk.tradesTaken} trade${risk.tradesTaken === 1 ? '' : 's'}`}
          </p>
        </div>
        <div className="card"><h3>Budget</h3><p>{budgetText(risk)}</p>
          <p className="muted small">Risk {dollars(risk.riskPerTradeCents)} per trade · stop after {dollars(risk.dailyLossLimitCents)} lost or {risk.maxConsecutiveLosses} losses in a row{risk.usingDefaults ? ' (default settings)' : ''}</p>
        </div>
        <div className="card"><h3>Next idea window</h3>
          <p>{next ? `${next.symbol} — ${setupName(next.setupId)} at ${ctTime(next.windowStartAt)}` : today.plan.published ? 'No more idea windows today' : 'No ideas published yet'}</p>
        </div>
        <div className="card"><h3>Live prices</h3>
          <p className="muted small">{today.marketOpen ? FEED_SENTENCE[today.feed.overall] : 'Market closed. Live prices stream 7 AM – 4 PM CT on trading days.'}</p>
          <ul className="feed-list">
            {today.feed.symbols.map((s) => (
              <li key={s.symbol}>
                <span className="sym">{s.symbol}</span>
                <span className="px">{price(s.lastPrice)}</span>
                <span className={`state feed-${s.state}`}>{FEED_LABEL[s.state]}</span>
                <span className="age muted small">{ageText(s.ageMs)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  )
}

function IdeaDetails({ block, day }) {
  const p = block.prediction
  const rules = p.rules ?? {}
  const sizing = sizeLong({ entry: rules.entry, stop: rules.stop, goal: rules.goal, riskCents: day?.risk?.riskPerTradeCents ?? 10_000 })
  return (
    <>
      <div className="panel-head"><h2>{p.symbol} · {setupName(p.setupId)}</h2><span className="badge muted-badge">Idea</span></div>
      <div className="details-body">
        <div className="chart-empty">The chart shows 1-minute candles with Goal, Buy if it hits and Get out lines once live bars are recorded.</div>
        <div className="card"><h3>Window</h3><p>{minutesLabel(ctMinutes(p.windowStartAt))} – {minutesLabel(ctMinutes(p.windowEndAt))}</p></div>
        <div className="card"><h3>Sizing</h3><p>{sizing ? sizing.sentence : 'Levels are set when the window opens'}</p></div>
        <div className="card"><h3>Evidence</h3><p>{evidenceSentence(p.evidence)}</p></div>
        <details className="card"><summary>Details</summary>
          <dl>
            <dt>Setup</dt><dd>{p.setupId}/{p.setupVersion}</dd>
            <dt>Published</dt><dd>{ctTime(p.publishedAt)} CT (frozen {ctTime(p.frozenAt)})</dd>
            <dt>Data</dt><dd>{p.source === 'live' ? 'Live' : 'Practice test (history)'}</dd>
            {sizing && <><dt>Shares</dt><dd>floor({dollars(day?.risk?.riskPerTradeCents ?? 10_000)} ÷ ${sizing.perShare.toFixed(2)}) = {sizing.qty}</dd></>}
          </dl>
        </details>
      </div>
      <div className="details-actions">
        <button type="button" className="btn outline" disabled title={NEXT_PHASE}>Skip this idea</button>
        <button type="button" className="btn primary" disabled title={NEXT_PHASE}>+ Plan this trade</button>
      </div>
      <p className="muted small pad">{NEXT_PHASE}</p>
    </>
  )
}

function RuleDetails({ block }) {
  return (
    <>
      <div className="panel-head"><h2>{block.title}</h2></div>
      <div className="details-body">
        <div className="card"><p>At this time every open practice trade is closed at the market price, so nothing is held overnight.</p>
          {block.subtitle && <p className="muted small">{block.subtitle}.</p>}
          <p className="muted small">A block can opt out with “Hold past 2:55”.</p></div>
      </div>
    </>
  )
}

function ReportDetails({ block, day }) {
  const ideas = day?.plan.predictions.length ?? 0
  const trades = day?.events.filter((e) => e.kind === 'trade').length ?? 0
  const isIdeas = block.id === 'report:ideas'
  return (
    <>
      <div className="panel-head"><h2>{isIdeas ? 'How Ideas Did' : 'My Day Summary'}</h2></div>
      <div className="details-body">
        <div className="card">
          <p>{isIdeas
            ? (ideas ? `${ideas} idea${ideas === 1 ? '' : 's'} published for this day.` : 'No ideas were published for this day.')
            : (trades ? `${trades} trade${trades === 1 ? '' : 's'} planned for this day.` : 'No trades for this day.')}</p>
          <p className="muted small">{isIdeas
            ? 'Results get a Quick check at 3:00 PM CT on live prices, then an Official check about 3:20 PM CT on full-market data.'
            : 'After the close this shows each trade’s result, money risked, and whether the plan was followed.'}</p>
        </div>
      </div>
    </>
  )
}

export function DetailsPanel({ selected, day, today, onClose }) {
  let body
  if (!selected) body = <TodaySummary today={today} />
  else if (selected.kind === 'idea') body = <IdeaDetails block={selected} day={day} />
  else if (selected.kind === 'rule') body = <RuleDetails block={selected} />
  else if (selected.kind === 'report') body = <ReportDetails block={selected} day={day} />
  else body = <div className="details-body"><div className="card"><h3>{selected.title}</h3><p>{selected.subtitle}</p></div></div>
  return (
    <section className="panel details" aria-label="Details">
      {selected && <button type="button" className="close" aria-label="Back to Today’s Summary" onClick={onClose}>×</button>}
      {body}
    </section>
  )
}
