// The Decision Sheet (decision copy spec §4): everything needed to decide on one idea or planned trade, in the
// order a person decides. All words come from the sentence engine; the chart's measured levels feed its "why".
import { sourceLabel } from '../../../server/src/v2/copyTokens.js'
import { useEffect, useRef, useState } from 'react'
import { BRAND } from '../config/brand.js'
import { usePolling } from './api.js'
import { CandleChart } from './CandleChart.jsx'
import { checklist, explainBlock, headsUp, whyLines, money, positionOf, price as px } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'
import { caseAgainst, originOf } from '../../../server/src/v2/brief.js'
import { evidenceSentence, sizeLong } from './sizing.js'
import { ctTime, zoneLabel } from './format.js'
import { stepBackText } from './TopBar.jsx'
import { SkipPicker, useAction } from './actionsUi.jsx'
import { watchWarning } from './budgetCopy.js'
import { TradeSection } from './TradeSection.jsx'
import { phaseOf, nextStep } from './phase.js'
import { Review } from './Review.jsx'
import { verificationBadge } from './brokerSync.js'
import { buildSampleChart } from './sampleDay.js'
import { isoToClockInput, sessionTimeToIso, windowPreset } from './PlanTradeModal.jsx'

const LEVEL_FIELDS = [['entryPrice', 'entry', 'Entry'], ['stopPrice', 'stop', 'Stop'], ['goalPrice', 'goal', 'Target']]
const num = (v) => (v == null || v === '' ? '' : String(Number(v)))
const isPastDay = (day) => day?.session && day?.today && day.session < day.today
const FOCUS_SECTION = { why: 'why', money: 'money', status: 'checklist', window: 'checklist', trade: 'trade', review: 'review' }
const ROW_STATE = { waiting: 'Waiting', met: 'Done', broken: 'Broken', unknown: 'No record' }

/**
 * −$99 at the get-out ──●── +$199 at the goal. The dot is the live price when it is between them. While holding,
 * the dollars come from the real buy and shares, and a get-out at or above the buy shows what is locked in.
 */
export function RiskRewardBar({ entry, stop, goal, riskCents, livePrice, held = null }) {
  if (held) return <HeldBar {...held} stop={stop} goal={goal} livePrice={livePrice} />
  const s = sizeLong({ entry, stop, goal, riskCents })
  if (!s?.ok || s.rewardCents == null) return null
  const e = Number(entry); const lo = Number(stop); const hi = Number(goal)
  const rMultiple = s.riskCents > 0 ? s.rewardCents / s.riskCents : null
  const rLabel = rMultiple != null ? ` · ${rMultiple.toFixed(1)}R` : ''
  const at = (p) => `${Math.min(100, Math.max(0, ((p - lo) / (hi - lo)) * 100))}%`
  return (
    <div className="rr" aria-label={`Lose ${money(s.riskCents)} if it drops to ${px(lo)}; make ${money(s.rewardCents)} at ${px(hi)}${rLabel}`}>
      <div className="rr-labels">
        <span className="down">−{money(s.riskCents)} at {px(lo)}</span>
        <span className="up">+{money(s.rewardCents)} at {px(hi)}</span>
      </div>
      <div className="rr-bar">
        <span className="rr-loss" style={{ width: at(e) }} />
        <span className="rr-gain" style={{ left: at(e) }} />
        <span className="rr-entry" style={{ left: at(e) }} title={`Buy at ${px(e)}`} />
        {livePrice != null && livePrice >= lo && livePrice <= hi && <span className="rr-live" style={{ left: at(livePrice) }} title={`Now ${px(livePrice)}`} />}
      </div>
      <div className="rr-mid muted small" style={{ paddingLeft: `calc(${at(e)} - 30px)` }}>Buy at {px(e)} · {s.qty} shares{rLabel}</div>
    </div>
  )
}


function HeldBar({ buy, qty, stop, goal, livePrice }) {
  const lo = Math.min(Number(stop), buy); const hi = Number(goal)
  if (!(hi > lo)) return null
  const worst = Math.round((Number(stop) - buy) * qty * 100)
  const best = Math.round((hi - buy) * qty * 100)
  const at = (p) => `${Math.min(100, Math.max(0, ((p - lo) / (hi - lo)) * 100))}%`
  return (
    <div className="rr" aria-label={`${worst < 0 ? `Lose ${money(-worst)}` : `Keep at least ${money(worst)}`} at ${px(stop)}; make ${money(best)} at ${px(hi)}`}>
      <div className="rr-labels">
        <span className={worst < 0 ? 'down' : 'up'}>{worst < 0 ? `−${money(-worst)} at ${px(stop)}` : `+${money(worst)} locked in at ${px(stop)}`}</span>
        <span className="up">+{money(best)} at {px(hi)}</span>
      </div>
      <div className="rr-bar">
        <span className="rr-loss" style={{ width: at(buy) }} />
        <span className="rr-gain" style={{ left: at(buy) }} />
        <span className="rr-entry" style={{ left: at(buy) }} title={`Bought at ${px(buy)}`} />
        {livePrice != null && livePrice >= lo && livePrice <= hi && <span className="rr-live" style={{ left: at(livePrice) }} title={`Now ${px(livePrice)}`} />}
      </div>
      <div className="rr-mid muted small" style={{ paddingLeft: `calc(${at(buy)} - 30px)` }}>Bought at {px(buy)} · {qty} shares</div>
    </div>
  )
}

function NewsSection({ symbol, news }) {
  const items = news.data?.items ?? []
  return (
    <Section id="news" title={`${symbol} headlines · last 48 hours`}>
      {news.loading && !news.data ? <p className="muted">Checking headlines…</p>
        : news.error && !news.data ? (
          <div className="retry-row">
            <p className="muted">Couldn’t check headlines just now.</p>
            <button type="button" className="btn ghost small" onClick={() => news.reload()}>Retry</button>
          </div>
        )
          : items.length === 0 ? <p className="muted">No {symbol} headlines in the last 48 hours.</p>
            : (
              <ul className="news-list">{items.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <span className="muted tiny">{ctTime(n.publishedAt)} {zoneLabel()}{n.source ? ` · ${n.source}` : ''}</span>
                  {n.url ? <a href={n.url} target="_blank" rel="noreferrer noopener">{n.headline}</a> : <span>{n.headline}</span>}
                </li>
              ))}</ul>
            )}
      <p className="muted tiny">From Alpaca’s news feed. Headlines are listed chronologically without scoring or interpretation.</p>
    </Section>
  )
}

function Section({ id, title, flash, children, className = '' }) {
  return (
    <section id={`sheet-${id}`} className={`card ${className}${flash === id ? ' flash' : ''}`} aria-label={title}>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  )
}

export function DecisionSheet({ day, prediction = null, event = null, actions, focus = null, showChart = true, showReview = true, onOpenLive = null, onDuplicate = null, onOpenSchedule = null, portfolioMode = false, verification = null }) {
  const v = event?.current ?? null
  const p = prediction ?? (event?.predictionId ? day?.plan?.predictions?.find((x) => x.id === event.predictionId) : null)
  const symbol = event?.symbol ?? p?.symbol
  const live = day?.marketOpen && day?.session === day?.today
  const isSample = Boolean(day?.isSample)
  const chart = usePolling(!isSample && symbol && day?.session ? '/v2/chart' : null, { symbol, session: day?.session }, live ? 5_000 : 0)
  const chartData = isSample ? buildSampleChart(symbol, day?.session) : chart.data
  const [form, setForm] = useState(() => Object.fromEntries(LEVEL_FIELDS.map(([k]) => [k, num(v?.[k])])))
  const initWin = { start: isoToClockInput(v?.windowStartAt), end: isoToClockInput(v?.windowEndAt) }
  const [win, setWin] = useState(() => initWin)
  const [highlight, setHighlight] = useState(null)
  const [flash, setFlash] = useState(null)
  const [pathOverride, setPathOverride] = useState(null)
  const [minutes, setMinutes] = useState(null)
  const [skipping, setSkipping] = useState(false)
  const [confirmPause, setConfirmPause] = useState(false)
  const { busy, error, run } = useAction()
  const bodyRef = useRef(null)

  const editable = event?.state === 'planned' && !isPastDay(day)
  const levels = event
    ? { entry: form.entryPrice, stop: form.stopPrice, goal: form.goalPrice }
    : { entry: (p?.resolved ?? p?.rules)?.entry, stop: (p?.resolved ?? p?.rules)?.stop, goal: (p?.resolved ?? p?.rules)?.goal }
  const lv = chartData?.levels ?? {}
  const measured = { openingRange: lv.openingRange, vwapNow: lv.vwapNow, typicalRange: lv.typicalRange, typicalSessions: lv.typicalSessions,
    ...(lv.previousHigh != null ? { previousHigh: lv.previousHigh } : {}) }
  const input = engineInput(day, { prediction: p, event, measured, levels })
  const copy = explainBlock(input)
  const rows = checklist(input)
  const why = whyLines(input)
  // The setup's record has its own Track record section here; the desk brief keeps it in the list for Ask AI.
  const cautions = caseAgainst(day, { prediction: p, event, levels }).filter((c) => c.source !== 'record')
  const importantCautions = cautions.filter((c) => c.level !== 'note')
  // The Case against measures a tight stop against the typical day; the Heads-up % note is the fallback for own plans.
  const notes = headsUp(input).filter((t) => !(cautions.some((c) => c.key === 'tight_stop') && t.startsWith('The stop price is very close')))
  const origin = originOf(day, { prediction: p, event })
  const news = usePolling(!isSample && symbol ? '/v2/news' : null, { symbol }, 5 * 60_000)
  const levelsDirty = Boolean(event && LEVEL_FIELDS.some(([k]) => form[k] !== num(v?.[k])))
  const windowDirty = Boolean(event && (win.start !== initWin.start || win.end !== initWin.end))
  const dirty = levelsDirty || windowDirty
  const winValid = !windowDirty || (Boolean(win.start && win.end) && win.end > win.start)
  const defaultPath = !event || event.state === 'planned'
  const showPath = pathOverride && pathOverride.forDefault === defaultPath ? pathOverride.value : defaultPath
  const feed = day?.feed?.symbols?.find((s) => s.symbol === symbol)
  const livePrice = live && feed?.state === 'LIVE' ? feed.lastPrice : null
  const nearTrigger = livePrice != null && input.entry != null && (
    livePrice >= input.entry ||
    (input.entry - livePrice) <= Math.max(input.entry * 0.005, input.stop != null ? Math.abs(input.entry - input.stop) * 0.25 : 0)
  )
  const sizingCheck = editable ? sizeLong({ ...levels, riskCents: input.riskCents }) : null
  const saveDisabledReason = editable && dirty
    ? (!winValid ? 'End time must be after start time.'
      : levelsDirty && !sizingCheck ? 'Enter valid entry and stop prices.'
        : levelsDirty && !sizingCheck.ok ? sizingCheck.sentence : null)
    : null
  const moving = p?.setupId === 'vwap_reclaim'
  const windowOpenLeft = Date.parse(day?.now ?? Date.now()) < Date.parse(input.windowEndAt)
  const stepBack = stepBackText(day?.risk, day?.now)
  // One card, four phases: Planned → Watching → In trade → Closed. Later phases fold the planning detail away.
  const phase = phaseOf(event)
  const hideClosedPortfolioNoise = Boolean(portfolioMode && phase === 'closed')
  const verifyBadge = portfolioMode && verification ? verificationBadge({ verification }) : null
  const next = hideClosedPortfolioNoise ? null : nextStep({ phase, event, input, idea: !event, windowOpen: windowOpenLeft, pastDay: isPastDay(day), moving, stepBack })

  // Arriving from a card: scroll to the section that matches what was clicked and flash it.
  useEffect(() => {
    const held = (event?.fills ?? []).some((f) => f.side === 'buy')
    const target = held && (focus === 'status' || focus === 'money') ? 'trade' : FOCUS_SECTION[focus]
    if (!target) return undefined
    const el = bodyRef.current?.querySelector(`#sheet-${target}`)
    const folded = el?.closest?.('details.more-plan')
    if (folded) folded.open = true
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    el?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
    const t1 = setTimeout(() => { setFlash(target); if (target === 'why') setHighlight('entry') }, 0)
    const t2 = setTimeout(() => { setFlash(null); setHighlight(null) }, 1600)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [focus]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="panel-head stacked sheet-head">
        <div className="sheet-title-row">
          <h2>{copy.headline}</h2>
          <span className="source-cell">
            {verifyBadge && <span className={`verify-pill verify-${verifyBadge.key}`}>{verifyBadge.text}</span>}
            <span className={`badge pill-${copy.pill.tone}`}>{copy.pill.label}</span>
          </span>
        </div>
        {!hideClosedPortfolioNoise && (
          <span className={`muted small status-line tone-${copy.pill.tone}`}>{copy.status}</span>
        )}
        {onOpenSchedule && event?.session && event.hasCalendarEvent !== false && (
          <button type="button" className="btn ghost small sheet-open-schedule" onClick={() => onOpenSchedule(event.session, event.id)}>
            View on Schedule →
          </button>
        )}
      </div>
      <div className="details-body" ref={bodyRef}>
        {showReview && phase === 'closed' && <Review event={event} day={day} bars={chartData?.bars ?? null} feed={chartData?.feed ?? null} actions={actions} />}

        {phase !== 'closed' && (phase === 'watching' || phase === 'in_trade') && (
          <TradeSection event={event} input={input} day={day} actions={actions} flash={flash} cautions={importantCautions} />
        )}

        {phase !== 'closed' && <Section id="money" flash={flash}>
          <RiskRewardBar {...levels} riskCents={input.riskCents} livePrice={livePrice}
            held={(() => { const pos = phase === 'in_trade' ? positionOf(event?.fills ?? []) : null; return pos && pos.openQty > 0 ? { buy: pos.buy, qty: pos.openQty } : null })()} />
          {editable && (
            <div className="levels levels-grid">
              {LEVEL_FIELDS.map(([k, key, label]) => (
                <label key={k} className="level" onMouseEnter={() => setHighlight(key)} onMouseLeave={() => setHighlight(null)} onFocus={() => setHighlight(key)} onBlur={() => setHighlight(null)}>
                  <span>{label}</span>
                  <input inputMode="decimal" value={form[k]} aria-label={label} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value.replace(/[^0-9.]/g, '') }))} />
                </label>
              ))}
              <div className="window-edit-row">
                <label>
                  <span>From</span>
                  <input type="time" step={300} aria-label="Window start" value={win.start} onChange={(e) => setWin((w) => ({ ...w, start: e.target.value }))} />
                </label>
                <label>
                  <span>To</span>
                  <input type="time" step={300} aria-label="Window end" value={win.end} onChange={(e) => setWin((w) => ({ ...w, end: e.target.value }))} />
                </label>
                <div className="preset-row window-edit-presets" role="group" aria-label="Window presets">
                  <button type="button" className="preset-chip" onClick={() => setWin(windowPreset(event.session, day, 515, 570))}>Open</button>
                  <button type="button" className="preset-chip" onClick={() => setWin(windowPreset(event.session, day, 540, 660))}>Morning</button>
                  <button type="button" className="preset-chip" onClick={() => setWin(windowPreset(event.session, day, 515, 895))}>Session</button>
                </div>
              </div>
              {dirty && (
                <div className="details-actions inline levels-grid-actions">
                  <button type="button" className="btn ghost small" disabled={busy} onClick={() => {
                    setForm(Object.fromEntries(LEVEL_FIELDS.map(([f]) => [f, num(v?.[f])])))
                    setWin(initWin)
                  }}>Undo</button>
                  <button type="button" className="btn outline small" disabled={busy || !winValid || (levelsDirty && !sizingCheck?.ok)}
                    aria-describedby={saveDisabledReason ? 'sheet-levels-error' : undefined}
                    onClick={() => run(() => {
                      const payload = { ...form }
                      if (windowDirty) {
                        payload.windowStartAt = sessionTimeToIso(event.session, win.start, day)
                        payload.windowEndAt = sessionTimeToIso(event.session, win.end, day)
                      }
                      return actions.edit(event.id, payload)
                    })}>Save changes</button>
                  {saveDisabledReason && <p id="sheet-levels-error" className="error small" role="status">{saveDisabledReason}</p>}
                </div>
              )}
            </div>
          )}
          {event?.state === 'watching' && <p className="muted small">Pause watching to change the prices.</p>}
        </Section>}

        {/* Primary action zone sits right above the fold */}
        {!event && p && (Date.parse(day?.now ?? Date.now()) >= Date.parse(p.windowEndAt) || isPastDay(day)
          ? <p className="muted small pad-x">This idea’s window has closed.</p>
          : skipping
            ? <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(() => actions.skipIdea(p.id, reason))} />
            : (
              <div className="details-actions primary-action-row">
                <button type="button" className="btn primary" disabled={busy} onClick={() => run(() => actions.plan(p.id))}>+ Schedule</button>
                <button type="button" className="btn outline" disabled={busy} onClick={() => setSkipping(true)}>Skip</button>
              </div>
            ))}
        {event && (skipping
          ? <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(() => actions.setState(event.id, 'skipped', reason))} />
          : (
            <div className="details-actions primary-action-row">
              {event.state === 'planned' && windowOpenLeft && !isPastDay(day) && moving && (
                <p className="muted small">Today’s average price moves all day, so watching isn’t available for this idea yet — check it by hand.</p>
              )}
              {event.state === 'planned' && windowOpenLeft && !isPastDay(day) && !moving && stepBack && (
                <p className="muted small">{stepBack}</p>
              )}
              {event.state === 'planned' && windowOpenLeft && !isPastDay(day) && !moving && !stepBack && watchWarning(day, event) && (
                <p className="budget-warn small" role="note">{watchWarning(day, event)}</p>
              )}
              {event.state === 'planned' && windowOpenLeft && !isPastDay(day) && !moving && !stepBack && (
                <button type="button" className="btn go" disabled={busy || dirty || !v.sizedQty} title={dirty ? 'Save your changes first' : undefined}
                  onClick={() => run(() => actions.setState(event.id, 'watching'))}>Watch</button>
              )}
              {event.state === 'watching' && (confirmPause ? (
                <div className="inline-confirm" role="group" aria-label="Confirm pause watching">
                  <span className="small">{symbol} is near your entry ({px(livePrice)}). Pause watching?</span>
                  <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmPause(false)}>Keep watching</button>
                  <button type="button" className="btn outline small" disabled={busy} onClick={() => run(async () => { await actions.setState(event.id, 'planned'); setConfirmPause(false) })}>Pause</button>
                </div>
              ) : (
                <button type="button" className="btn outline" disabled={busy} onClick={() => (nearTrigger ? setConfirmPause(true) : run(() => actions.setState(event.id, 'planned')))}>Pause</button>
              ))}
              {['planned', 'watching'].includes(event.state) && !isPastDay(day) && (
                <button type="button" className="btn ghost small" disabled={busy} onClick={() => setSkipping(true)}>Skip</button>
              )}
              {event.state === 'planned' && !isPastDay(day) && actions.toTray && (
                <button type="button" className="btn ghost small" disabled={busy} title="Move back to Ideas. The plan is kept; it won’t watch or alert until you schedule it again."
                  onClick={() => run(() => actions.toTray(event.id))}>Move to Ideas</button>
              )}
              {onDuplicate && !hideClosedPortfolioNoise && event.kind === 'trade' && v?.entryPrice != null && (
                <button type="button" className="btn ghost small" disabled={busy} onClick={() => onDuplicate(event)}>Duplicate to tomorrow</button>
              )}
            </div>
          ))}
        {onOpenLive && symbol && (
          <button type="button" className="btn outline small sheet-open-live" onClick={() => onOpenLive(symbol)}>Open {symbol} in Live</button>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
        {next && <p className="next-line sheet-next"><span>Next:</span> {next}</p>}

        {phase !== 'closed' && phase !== 'watching' && phase !== 'in_trade' && (
          <TradeSection event={event} input={input} day={day} actions={actions} flash={flash} cautions={importantCautions} />
        )}

        <details className="more-plan">
          <summary>Details, chart &amp; rules</summary>
          <div className="more-plan-body">
            {showChart && (<Section id="chart" className="chart-card">
              <div className="chart-controls">
                <label className="path-toggle">
                  <input type="checkbox" checked={showPath} onChange={(e) => setPathOverride({ forDefault: defaultPath, value: e.target.checked })} />
                  Show illustrative path
                </label>
                <div className="seg small" role="group" aria-label="Candle size">
                  {[[null, 'Auto'], [1, '1m'], [5, '5m']].map(([v, label]) => (
                    <button key={label} type="button" aria-pressed={minutes === v} className={minutes === v ? 'on' : ''} onClick={() => setMinutes(v)}>{label}</button>
                  ))}
                </div>
              </div>
              <CandleChart chart={chartData} showPath={showPath} highlight={highlight} minutes={minutes} nowMs={live ? Date.parse(day.now) : null}
                loading={!isSample && chart.loading} error={!isSample && chart.error}
                plan={{ setupId: p?.setupId, ...levels, windowStartAt: input.windowStartAt, windowEndAt: input.windowEndAt }} />
              <div className="chart-legend">
                <span><i className="sw candle-sw" /> Recorded price</span>
                <span><i className="sw box-sw" /> Where and when the idea is valid</span>
                {showPath && <span><i className="sw path-sw" /> Illustrative path</span>}
                {showPath && <span><i className="sw fail-sw" /> If it fails</span>}
              </div>
              {showPath && <p className="muted small">Dashed path is an illustrative shape, not a forecast.</p>}
            </Section>)}

            {!(event?.fills ?? []).length && <Section id="checklist" title="Wait for this before you buy" flash={flash}>
              <ul className="checklist">
                {rows.map((r) => (
                  <li key={r.id} className={`check-${r.state} row-${r.id}`}>
                    <span className="mark" aria-hidden>{r.state === 'met' ? '✓' : r.state === 'broken' ? '✗' : r.state === 'unknown' ? '–' : '○'}</span>
                    <span>{r.text}</span>
                    <span className="check-state">{r.id === 'walkaway' && r.state === 'broken' ? 'Walk away' : ROW_STATE[r.state]}</span>
                  </li>
                ))}
              </ul>
            </Section>}

            {why.length > 0 && (
              <Section id="why" title="Why these numbers" flash={flash}>
                <dl className="why">
                  {why.map((w) => (
                    <div key={w.key} className={`why-row${highlight === w.key ? ' hl' : ''}`} tabIndex={0} onMouseEnter={() => setHighlight(w.key)} onMouseLeave={() => setHighlight(null)} onFocus={() => setHighlight(w.key)} onBlur={() => setHighlight(null)}>
                      <dt>{w.label}<span className="why-source">{sourceLabel(w.source)}</span></dt>
                      <dd>{w.text}</dd>
                    </div>
                  ))}
                </dl>
              </Section>
            )}

            <Section id="case" title="Case against this trade" className="case-against">
              {cautions.length ? (
                <ul>{cautions.map((c) => (
                  <li key={c.key} className={`caution caution-${c.level}`}>
                    <span className="caution-source">{sourceLabel(c.source)}</span>
                    <span>{c.text}</span>
                  </li>
                ))}</ul>
              ) : <p className="muted">Nothing measured stands against it today.</p>}
              <p className="muted tiny">Fixed checks against measured prices, dates and your own record.</p>
            </Section>

            <Section id="origin" title="Where this comes from">
              <p>{origin.text}</p>
              {event?.title && <p className="small"><strong>{event.title}</strong></p>}
              {event?.thesis && <p className="small muted">{event.thesis}</p>}
              {origin.rule && (
                <details className="exact-rule"><summary>The exact rule</summary>
                  <ol>{origin.rule.map((t) => <li key={t}>{t}</li>)}</ol>
                </details>
              )}
            </Section>

            {symbol && <NewsSection symbol={symbol} news={news} />}

            {p && (
              <Section id="evidence" title="Track record">
                <p>{evidenceSentence(p.evidence)}</p>
              </Section>
            )}

            {notes.length > 0 && (
              <Section id="headsup" title="Heads-up" className="headsup">
                <ul>{notes.map((t) => <li key={t}>{t}</li>)}</ul>
              </Section>
            )}

            <details className="card"><summary>Technical details</summary>
              <dl>
                {p && <><dt>Setup</dt><dd>{p.setupId}/{p.setupVersion} · {p.source === 'live' ? 'live' : 'practice test (history)'}</dd></>}
                {p?.publishedAt && <><dt>Published</dt><dd>{ctTime(p.publishedAt)} {zoneLabel()} (frozen {ctTime(p.frozenAt)})</dd></>}
                {(() => { const s = sizeLong({ ...levels, riskCents: input.riskCents }); return s?.ok ? <><dt>Size</dt><dd>{s.qty} shares · {money(s.notionalCents)} of stock · reward {(s.rewardCents / s.riskCents).toFixed(2)}× risk</dd></> : null })()}
                {v && <><dt>Version</dt><dd>{v.version} · by {v.author}</dd></>}
                <dt>Trigger</dt><dd>{(v?.triggerMode ?? 'cross') === 'bar_close' ? 'a 1-minute candle closes above the entry price' : 'a trade at or above the entry price'}</dd>
                <dt>Mode</dt><dd>Reminders and tracking only — {BRAND.name} does not place or route brokerage orders during beta.</dd>
              </dl>
            </details>
          </div>
        </details>
      </div>
    </>
  )
}
