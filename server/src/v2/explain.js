// The sentence engine (decision copy spec §0–§4). Every user-facing sentence about a block comes from here:
// calendar card lines, the Details headline and status, the "wait for this" checklist, the "why these numbers"
// lines, heads-up notes and alert text. Pure: the same inputs always give the same words, and the app imports
// this file directly (like risk.js), so the card and the panel can never disagree.
//
// Honesty rules: a "why" line only claims a level is measured when it matches the measured value; a moving
// level is never shown as a fixed trigger; nothing says TradeLoom buys or sells while it only sends alerts.
import { sizeLong, effectiveRiskProfile } from './risk.js'
import { positionOf } from './position.js'
import { formatClock, zoneShortLabel } from './displayTime.js'

const SAME = 0.011 // dollars: a level "is" a measured level when within about a cent
const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' })

export { SETUP_NAMES } from './copyTokens.js'
export const MOVING_LEVEL = new Set(['vwap_reclaim'])
const SKIP_LABEL = { news: 'news', chop: 'choppy', late: 'too late', other: 'other' }

const num = (v) => (v == null || v === '' ? null : Number(v))
export const clock = (at) => formatClock(at).replace(/:00(?= [AP]M)/, '')
export const price = (v) => (v == null ? '—' : `$${Number(v).toFixed(2)}`)
export function money(cents, { signed = false } = {}) {
  const abs = Math.abs(Math.round(cents))
  const body = abs % 100 === 0 ? `$${(abs / 100).toLocaleString('en-US')}` : `$${(abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (!signed) return cents < 0 ? `−${body}` : body
  return cents > 0 ? `+${body}` : cents < 0 ? `−${body}` : body
}
function windowText(start, end) {
  const a = clock(start); const b = clock(end)
  const [am, bm] = [a.slice(-2), b.slice(-2)]
  return am === bm ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`
}
const near = (a, b) => a != null && b != null && Math.abs(a - b) <= SAME

/** "Friday's" / "yesterday's" for the previous trading session, as seen from `session`. */
export function previousDayName(session, previousSession, { capital = false } = {}) {
  if (!session || !previousSession) return capital ? 'The previous day’s' : 'the previous day’s'
  const gap = (Date.parse(`${session}T12:00:00Z`) - Date.parse(`${previousSession}T12:00:00Z`)) / 86_400_000
  const name = gap === 1 ? 'yesterday’s' : `${WEEKDAY.format(new Date(`${previousSession}T12:00:00Z`))}’s`
  return capital ? name[0].toUpperCase() + name.slice(1) : name
}

/** The outcome so far, from the checker's alerts (newest decisive one wins). */
export function outcomeOf(alerts = []) {
  const kinds = alerts.map((a) => a.kind)
  const last = (k) => [...alerts].reverse().find((a) => a.kind === k)
  if (kinds.includes('goal')) return { kind: 'goal', price: last('goal').price }
  if (kinds.includes('stop')) return { kind: 'stop', price: last('stop').price }
  if (kinds.includes('trigger')) return { kind: 'trigger', price: last('trigger').price }
  if (kinds.includes('window_close')) return { kind: 'window_close', price: null }
  return null
}

function normalize(b) {
  const entry = num(b.entry)
  const stop = num(b.stop)
  const goal = num(b.goal)
  const now = b.now ? Date.parse(b.now) : Date.now()
  const start = Date.parse(b.windowStartAt)
  const end = Date.parse(b.windowEndAt)
  const riskCents = b.riskCents ?? 10_000
  const sizing = sizeLong({ entry, stop, goal, riskCents })
  const setupId = b.setupId ?? null
  const levelKnown = entry != null && !(setupId === 'orb' && b.kind === 'idea' && now < start)
  return { ...b, entry, stop, goal, now, start, end, riskCents, sizing, setupId, levelKnown,
    moving: MOVING_LEVEL.has(setupId), outcome: outcomeOf(b.alerts), live: b.live ?? null, measured: b.measured ?? {},
    position: positionOf(b.fills, entry, num(b.riskStop) ?? stop) }
}

/** The user's own trade from the fills they reported (average cost; see position.js). */
export { positionOf }

const rText = (r) => (r == null ? '' : ` (${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}R)`)

/** Copy-ready order for the user's broker: limit a hair above the buy price, with a bracket. */
export function orderTicket(input) {
  const n = normalize(input)
  if (!n.levelKnown || n.moving || !n.sizing.ok) return null
  const buffer = Math.max(0.05, Math.round(n.entry * 0.0005 * 100) / 100)
  const limit = n.entry + buffer
  const limitRounded = Math.round(limit * 100) / 100
  const limitRiskCents = Math.round(n.sizing.qty * (limitRounded - n.stop) * 100)
  return {
    text: `BUY ${n.sizing.qty} ${n.symbol} LIMIT ${price(limitRounded)}\nSTOP ${price(n.stop)} · TARGET ${price(n.goal)} (bracket / OCO)\nMax risk ${money(limitRiskCents)} at limit ${price(limitRounded)} (${money(n.sizing.riskCents)} at ${price(n.entry)})`,
    qty: n.sizing.qty, limit: limitRounded, stop: n.stop, goal: n.goal, limitRiskCents,
  }
}

/** What to watch for, said three ways: full (ideas), short (plans), and as the checklist's trigger row. */
function cue(n) {
  const prev = previousDayName(n.session, n.previousSession)
  if (n.moving) {
    const now = n.measured.vwapNow ?? null // a published snapshot is not "now"
    return { full: `a move back above today’s average price${now != null ? ` (now ${price(now)})` : ''}`, short: 'a move back above today’s average price',
      check: 'A move back above today’s average price' }
  }
  if (!n.levelKnown) {
    return { full: 'a push above the first 5-minute high', short: 'a push above the first 5-minute high',
      check: `A push above the first 5-minute high (set at ${clock(n.start)})` }
  }
  const above = n.triggerMode === 'bar_close' ? `A 1-minute candle closes above ${price(n.entry)}` : `A trade above ${price(n.entry)}`
  if (n.setupId === 'pd_reclaim') {
    return { full: `buyers to push back above ${prev} high, ${price(n.entry)}`, short: `a push back above ${prev} high, ${price(n.entry)}`, check: above }
  }
  if (n.setupId === 'orb') return { full: `a push above the first 5-minute high, ${price(n.entry)}`, short: `a push above ${price(n.entry)}`, check: above }
  return { full: `a push above ${price(n.entry)}`, short: `a push above ${price(n.entry)}`, check: above }
}

function moneyText(n) {
  if (!n.levelKnown && !n.moving) return `Risk ${money(n.riskCents)} · level set at ${clock(n.start)}`
  if (!n.sizing.ok) return null
  return n.sizing.rewardCents != null ? `Risk ${money(n.sizing.riskCents)} to make ${money(n.sizing.rewardCents)}` : `Risk ${money(n.sizing.riskCents)}`
}

/** Live status while watching: time to the window, feed state, or the distance to the buy price. */
function liveStatus(n) {
  if (n.now < n.start) return { text: `Starts ${clock(n.start)}`, tone: 'muted' }
  if (n.now >= n.end) return { text: `Window closed ${clock(n.end)}`, tone: 'muted' }
  if (n.live?.state === 'DELAYED') return { text: '15s delayed poll — alerts paused', tone: 'warn', pill: 'Delayed · 15s' }
  if (n.live?.state === 'STALE') return { text: 'Feed is stale — not watching', tone: 'warn', pill: 'Stale feed' }
  if (!n.live || n.live.state === 'NO_FEED' || n.live.state !== 'LIVE' || n.live.price == null) {
    return { text: 'No live feed — not watching', tone: 'warn', pill: 'No feed' }
  }
  const gap = n.entry - n.live.price
  if (gap > 0) return { text: `${money(Math.round(gap * 100))} away`, tone: 'live' }
  return { text: 'At the buy price', tone: 'live' }
}

/** The two card lines, the status pill and the sheet's headline/status. */
export function explainBlock(input) {
  const n = normalize(input)
  const sym = n.symbol
  const c = cue(n)
  const win = { key: 'window', text: windowText(n.start, n.end) }
  const cash = moneyText(n) ? { key: 'money', text: moneyText(n) } : null
  let line1
  let parts = [win, cash]
  let pill

  const pos = n.position
  if (pos?.sell != null) {
    line1 = `${sym}: bought ${price(pos.buy)}, sold ${price(pos.sell)}`
    if (pos.pnlCents > 0) {
      parts = [{ key: 'money', text: `made ${money(pos.pnlCents)}${rText(pos.r)}`, tone: 'up' }]
      pill = { label: 'Won', tone: 'up' }
    } else if (pos.pnlCents < 0) {
      parts = [{ key: 'money', text: `lost ${money(Math.abs(pos.pnlCents))}${rText(pos.r)}`, tone: 'down' }]
      pill = { label: 'Lost', tone: 'down' }
    } else {
      parts = [{ key: 'money', text: `broke even (${money(0)})${rText(pos.r)}`, tone: 'plain' }]
      pill = { label: 'Even', tone: 'plain' }
    }
  } else if (pos) {
    line1 = `In ${sym}: ${pos.openQty} shares at ${price(pos.buy)}${pos.soldQty ? ` · sold ${pos.soldQty} (${pos.realizedCents >= 0 ? '+' : '−'}${money(Math.abs(pos.realizedCents))})` : ''}`
    const lp = n.live?.state === 'LIVE' ? n.live.price : null
    const kinds = (n.alerts ?? []).map((a) => a.kind)
    if (kinds.includes('close_out')) {
      parts = [{ key: 'status', text: 'Close-out time — sell now', tone: 'warn' }]
      pill = { label: 'Sell now', tone: 'warn' }
    } else if (kinds.includes('stop') || (lp != null && n.stop != null && lp <= n.stop)) {
      parts = [{ key: 'status', text: `Hit your stop, ${price(n.stop)} — sell now`, tone: 'down' }]
      pill = { label: 'Sell now', tone: 'down' }
    } else {
      const open = lp != null ? { key: 'money', text: `now ${money(Math.round((lp - pos.buy) * pos.openQty * 100), { signed: true })}`, tone: lp >= pos.buy ? 'up' : 'down' } : null
      parts = [{ key: 'status', text: `Stop ${price(n.stop)} · Target ${price(n.goal)}` }, open]
      pill = kinds.includes('goal') ? { label: 'At target', tone: 'up' } : { label: 'In trade', tone: 'live' }
    }
  } else if (n.state === 'skipped') {
    line1 = `${sym} · Skipped${n.skipReason ? ` (${SKIP_LABEL[n.skipReason] ?? n.skipReason})` : ''}`
    parts = [win]
    pill = { label: 'Skipped', tone: 'muted' }
  } else if (n.outcome?.kind === 'goal') {
    line1 = `${sym} reached the target, ${price(n.goal)}`
    parts = [win, n.sizing.ok && n.sizing.rewardCents != null ? { key: 'money', text: `would have made ${money(Math.abs(n.sizing.rewardCents))}` } : null]
    pill = { label: 'Hit target', tone: 'up' }
  } else if (n.outcome?.kind === 'stop') {
    line1 = `${sym} dropped to ${price(n.stop)} — your stop price`
    parts = [win, n.sizing.ok ? { key: 'money', text: `would have lost ${money(Math.abs(n.sizing.riskCents))}` } : null]
    pill = { label: 'Stopped out', tone: 'down' }
  } else if (n.outcome?.kind === 'trigger') {
    line1 = `${sym} hit ${price(n.outcome.price ?? n.entry)} — your entry price`
    parts = [{ key: 'status', text: `Stop ${price(n.stop)} · Target ${price(n.goal)}` }]
    pill = { label: 'Trigger reached', tone: 'live' }
  } else if (n.outcome?.kind === 'window_close') {
    line1 = `${sym} never pushed above ${price(n.entry)}`
    parts = [{ key: 'window', text: `Window closed ${clock(n.end)} · no trade, no loss` }]
    pill = { label: 'Missed', tone: 'muted' }
  } else if (n.state === 'done') {
    line1 = `${sym} · Done`
    pill = { label: 'Done', tone: 'muted' }
  } else if (n.state === 'watching' || n.state === 'in_trade') {
    line1 = `Armed: ${sym} for ${c.short}`
    const st = liveStatus(n)
    parts = [win, { key: 'status', text: st.text, tone: st.tone }, cash]
    pill = st.tone === 'warn' ? { label: st.pill ?? 'Prices delayed', tone: 'warn' } : { label: 'Armed', tone: 'live' }
  } else if (n.state === 'planned') {
    line1 = n.sizing.ok ? `${sym} · Planned: buy ${n.sizing.qty} shares on ${c.short}` : `${sym} · Plan: ${c.short}`
    pill = { label: 'Planned', tone: 'plain' }
  } else {
    line1 = `${sym} · Watch for ${c.full}`
    if (!n.levelKnown && n.setupId === 'orb') line1 = `${sym} · Morning breakout: buy ${c.full}`
    pill = { label: 'Idea', tone: 'idea' }
  }
  parts = parts.filter(Boolean)
  return { line1, line2: parts.map((p) => p.text).join(' · '), parts, pill, headline: line1, status: sheetStatus(n, parts) }
}

function sheetStatus(n, parts) {
  if (n.position || n.outcome || n.state === 'skipped' || n.state === 'done') return parts.map((p) => p.text).join(' · ')
  if (n.state === 'watching') return liveStatus(n).text
  if (n.now < n.start) {
    const mins = Math.round((n.start - n.now) / 60_000)
    return mins <= 180 ? `Window opens in ${mins} min` : `Window opens at ${clock(n.start)}`
  }
  if (n.now < n.end) return `Window open until ${clock(n.end)}`
  return `Window closed at ${clock(n.end)}`
}

/** "Wait for this before you buy": two checks and one walk-away rule, each waiting / met / broken. */
export function checklist(input) {
  const n = normalize(input)
  const triggered = Boolean((n.outcome && n.outcome.kind !== 'window_close') || n.position)
  const closed = n.now >= n.end
  const inWindow = n.now >= n.start && !closed
  const lp = n.live?.state === 'LIVE' ? n.live.price : null
  const brokeFirst = !triggered && inWindow && lp != null && n.stop != null && lp <= n.stop
  // Finished or skipped with no alert record: nothing was watching, so say so instead of guessing.
  const unknown = !n.outcome && !n.position && (n.state === 'done' || n.state === 'skipped' || n.state === 'cancelled')
  if (unknown) {
    return [
      { id: 'window', text: `Inside the window (${windowText(n.start, n.end)})`, state: 'unknown' },
      { id: 'trigger', text: cue(n).check, state: 'unknown' },
      { id: 'walkaway', text: `Walk away if it drops to ${price(n.stop)} first, or ${clock(n.end)} passes without a push`, state: 'unknown' },
    ]
  }
  return [
    { id: 'window', text: `Inside the window (${windowText(n.start, n.end)})`,
      state: n.now < n.start ? 'waiting' : inWindow || triggered ? 'met' : 'broken' },
    { id: 'trigger', text: cue(n).check, state: triggered ? 'met' : closed ? 'broken' : 'waiting' },
    { id: 'walkaway', text: `Walk away if it drops to ${price(n.stop)} first, or ${clock(n.end)} passes without a push`,
      state: brokeFirst || n.outcome?.kind === 'window_close' || (closed && !triggered) ? 'broken' : 'waiting' },
  ]
}

/** "Why these numbers": one line each, with where the number comes from. */
export function whyLines(input) {
  const n = normalize(input)
  const m = n.measured
  const prevCap = previousDayName(n.session, n.previousSession, { capital: true })
  const out = []
  if (n.entry == null) {
    if (n.setupId === 'orb') out.push({ key: 'entry', label: 'Buy price', source: 'measured', text: `Set at ${clock(n.start)}: the highest price in the first 5 minutes after the open. A push past it means buyers won the opening fight.` })
    return out
  }
  const per = n.entry - (n.stop ?? n.entry)
  if (n.moving) {
    out.push({ key: 'entry', label: `Why ${price(m.vwapNow ?? n.entry)}?`, source: 'measured', text: 'Today’s average price, weighted by volume. Getting back above it means buyers are in control of the day so far. It moves all day, so check it live.' })
  } else if (n.setupId === 'orb' && near(n.entry, m.openingRange?.high)) {
    out.push({ key: 'entry', label: `Why ${price(n.entry)}?`, source: 'measured', text: 'The highest price in the first 5 minutes after the open. A push past it means buyers won the opening fight.' })
  } else if (n.setupId === 'pd_reclaim' && near(n.entry, m.previousHigh)) {
    out.push({ key: 'entry', label: `Why ${price(n.entry)}?`, source: 'measured', text: `${prevCap} highest price. Getting back above it means buyers are beating the sellers who stopped it there.` })
  } else {
    out.push({ key: 'entry', label: `Why ${price(n.entry)}?`, source: n.kind === 'trade' ? 'plan' : 'idea', text: n.kind === 'trade' ? 'The buy price in your plan.' : 'The idea’s buy price.' })
  }
  if (n.stop != null && n.sizing.ok) {
    if (n.setupId === 'orb' && near(n.stop, m.openingRange?.low)) {
      out.push({ key: 'stop', label: `Why ${price(n.stop)}?`, source: 'measured', text: 'The bottom of that same 5-minute range. Falling back through it means the breakout failed.' })
    } else {
      out.push({ key: 'stop', label: `Why ${price(n.stop)}?`, source: 'rule', text: `${price(per)} below the buy price. If it gets there the idea is wrong, and selling keeps the loss to ${money(n.sizing.riskCents)}.` })
    }
  }
  if (n.goal != null && per > 0) {
    const r = (n.goal - n.entry) / per
    const head = Math.abs(r - 2) < 0.05 ? 'Twice what you risk.' : `${r.toFixed(1)}× what you risk.`
    let text = head
    let source = 'rule'
    if (m.typicalRange > 0) {
      const pct = Math.round(((n.goal - n.entry) / m.typicalRange) * 100)
      text += ` It’s a ${price(n.goal - n.entry)} move — about ${pct}% of ${n.symbol}’s typical day (${price(m.typicalRange)} average high-to-low over the last ${m.typicalSessions ?? 20} sessions).`
      if (pct > 80) text += ' A big ask for one day.'
      source = 'rule + measured'
    }
    out.push({ key: 'goal', label: `Why ${price(n.goal)}?`, source, text })
  }
  if (n.sizing.ok) {
    out.push({ key: 'size', label: `Why ${n.sizing.qty} shares?`, source: 'settings',
      text: `${price(per)} from entry to stop × ${n.sizing.qty} shares = ${money(n.sizing.riskCents)}, inside your ${money(n.riskCents)} per trade.${n.sizing.reasons.includes('BUYING_POWER_CAPPED') ? ' Fewer shares because of buying power.' : ''}` })
  }
  return out
}

/** Notes shown only when true. No news or economic calendar until there is a source for it. */
export function headsUp(input) {
  const n = normalize(input)
  const notes = []
  if (n.earlyClose && n.closeAt) notes.push(`Half day — the market closes at ${clock(n.closeAt)} ${zoneShortLabel()}.`)
  if (n.openAt && n.start < Date.parse(n.openAt) + 15 * 60_000) notes.push('Starts in the first 15 minutes after the open, when prices swing the most.')
  if (n.marketOpen && n.live && n.live.state !== 'LIVE') {
    notes.push(
      n.live.state === 'DELAYED'
        ? '15-second delayed poll — alerts won’t fire until prices are live.'
        : n.live.state === 'STALE'
          ? 'Prices are stale right now — alerts won’t fire until they’re live.'
          : 'No live price feed right now — alerts won’t fire until prices are live.'
    )
  }
  if (n.entry && n.stop && (n.entry - n.stop) / n.entry < 0.003) notes.push(`The stop price is very close (${(((n.entry - n.stop) / n.entry) * 100).toFixed(1)}%) — normal wiggles can reach it.`)
  if (n.moving) notes.push('Today’s average price moves all day, so watching isn’t available for this idea yet — check it by hand.')
  return notes
}

/** The 2:55 rule. Alerts-only today: nothing is held by CadenceDesk, so the copy tells you to sell. */
export function explainCloseOut({ at, autoClose = false }) {
  return {
    line1: `${clock(at)} · Close-out time`,
    line2: autoClose ? 'Open practice trades close automatically at market' : 'Sell anything you bought for today’s ideas — we don’t hold overnight',
    pill: { label: 'Safety rule', tone: 'rule' },
  }
}

/** Alert text (toasts and notifications). */
export function alertSentence(kind, { symbol, price: px, entry, stop, goal, title = null, direction = 'above' }) {
  switch (kind) {
    case 'reminder': return title ? `Reminder: ${title}` : 'Reminder'
    case 'price_alert': return `${symbol} is ${direction === 'below' ? 'at or below' : 'at or above'} ${price(entry)}`
    case 'alert_expired': return `${symbol} didn’t ${direction === 'below' ? 'fall to' : 'reach'} ${price(entry)} today`
    case 'trigger': return `${symbol} hit ${price(px ?? entry)} — your entry price`
    case 'stop': return `${symbol} dropped to ${price(px ?? stop)} — your stop`
    case 'goal': return `${symbol} reached your target ${price(px ?? goal)}`
    case 'window_open': return `${symbol} idea window is open — watching`
    case 'window_close': return `${symbol} window closed without hitting the buy price`
    case 'stale_feed': return `${symbol} prices are delayed — not watching`
    case 'armed': return `Started watching ${symbol}`
    case 'paused': return `Paused watching ${symbol}`
    case 'skipped': return `Skipped ${symbol}`
    case 'close_out_warning': return `Close-out in 10 min — ${symbol} is still open`
    case 'close_out': return `Close-out time — sell your ${symbol} shares`
    case 'cooldown_ended': return `Step-back over — you can start watching again`
    case 'no_stop': return `${symbol}: no full stop order at your broker`
    case 'stop_removed': return `${symbol}: your stop order is gone — the position is unprotected`
    case 'no_stop_reminder': return `Reminder: ${symbol} still has no full stop at your broker`
    case 'mental_stop': return `${symbol}: mental stop noted — no stop order at your broker`
    case 'filled_buy': return `Recorded: bought ${symbol} at ${price(px)}`
    case 'filled_sell': return `Recorded: sold ${symbol} at ${price(px)}`
    default: return `${symbol}: ${kind}`
  }
}

/** End-of-day line for the Game Plan and My Day Summary. Praises following the plan, not inactivity. */
export function dayVerdict({ events = [], risk = null, sessionOver = false }) {
  const trades = events.filter((e) => e.fills?.some((f) => f.side === 'buy'))
  const closed = trades.map((e) => positionOf(e.fills)).filter((p) => p?.sell != null)
  const missedSignals = events.filter((e) => !e.fills?.length && (e.alerts ?? []).some((a) => a.kind === 'trigger'))
  const notFollowed = events.filter((e) => e.checkIn && e.checkIn !== 'followed')
  const pnl = closed.reduce((a, p) => a + p.pnlCents, 0)
  const limit = effectiveRiskProfile(risk).dailyLossLimitCents // the day's risk view, or the defaults before one exists
  if (!trades.length) {
    if (!sessionOver) return null
    if (missedSignals.length) {
      const s = missedSignals.map((e) => e.symbol).join(', ')
      return { tone: 'muted', text: `No trades. ${s} hit its trigger price and no buy was recorded — if you passed on purpose, that’s fine; if you missed it, turn on notifications.` }
    }
    return { tone: 'up', text: `0 trades — nothing met its rules, so you kept all ${money(limit)} of today’s loss budget. That’s following the plan.` }
  }
  const head = `${trades.length} trade${trades.length > 1 ? 's' : ''} · ${money(pnl, { signed: true })}`
  if (notFollowed.length) return { tone: 'warn', text: `${head}. ${notFollowed.length} didn’t follow the plan — worth a look before tomorrow.` }
  if (closed.length === trades.length && closed.every((_, i) => trades[i].checkIn === 'followed')) {
    return { tone: pnl >= 0 ? 'up' : 'plain', text: `${head}. Every trade followed the plan${pnl < 0 ? ' — losses inside the rules are part of the job' : ''}.` }
  }
  return { tone: 'plain', text: `${head}.` }
}

/** The idea's record in one honest line (dayplan/v1 evidence: backtest and live kept apart). */
export function evidenceLine(evidence) {
  if (!evidence) return 'No track record yet'
  if (!evidence.backtest) return null // older shape: the caller words it
  const bt = evidence.backtest
  const fwd = evidence.forward ?? { n: 0 }
  if (evidence.verdict === 'passed_forward_rule') {
    return `Passed the live test · ${fwd.n} live trades · won ${Math.round(fwd.hit_rate * 100)}% (break-even is ${Math.round(fwd.baseline * 100)}%)`
  }
  const r = bt.avg_r
  const past = bt.n ? (Math.abs(r) < 0.05 ? `about break-even (${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}R a trade)` : `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}R a trade`) : 'no trades'
  return `Practice · no proven edge · past year: ${past} over ${bt.n} tries · live: ${fwd.n} so far`
}
