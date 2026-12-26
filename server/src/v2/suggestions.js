// Today's suggested trades (cockpit lift 2026-12-25). Pure; imported by the web app.
//
// Alpha Engine publishes setups that are conditional by nature: "if the price does X during this window, buy".
// The desk used to print them as fixed prices ("Buy NVDA @ $141.72"). Everything here keeps the "if":
//   pickSuggestions  which published setups go on the schedule (the user's "trades suggested per day")
//   planSteps        the plan as if / then lines, with real numbers only when they are known
//   lineage          where the trade came from and how this setup has done, in dollars
import { setupName } from './copyTokens.js'
import { formatClock, zoneShortLabel, displayZone } from './displayTime.js'
import { sizeLong } from './risk.js'
import { previousSession } from './chart.js'
import { previousDayName } from './explain.js'

export const MOVING_LEVEL = new Set(['vwap_reclaim'])
const num = (v) => (v == null || v === '' ? null : Number(v))
const usd = (v) => `$${Number(v).toFixed(2)}`
const clock = (at) => formatClock(at).replace(/:00(?= [AP]M)/, '')
// Whole dollars, except under $10 where rounding would hide the amount (a $10 risk × 0.02 R is $0.20, not $0).
const whole = (cents) => (Math.abs(cents) < 1000
  ? `$${(Math.abs(cents) / 100).toFixed(2)}`
  : `$${Math.round(Math.abs(cents) / 100).toLocaleString('en-US')}`)
const signedWhole = (cents) => `${cents < 0 ? '−' : '+'}${whole(cents)}`

/** The levels a setup has right now: published numbers, or the 8:35 levels measured for a Morning Breakout. */
export function levelsOf(p) {
  const r = p?.resolved ?? p?.rules ?? {}
  return { entry: num(r.entry), stop: num(r.stop), goal: num(r.goal) }
}

/**
 * Which published setups to suggest. Setups the user already scheduled or skipped are left out. Setups we can
 * alert on come first, then one per stock, then the best past average; ties keep the publish order.
 * Returns { picks, more } where picks has at most `count` minus the trades already scheduled.
 */
/** Minutes after the open each 'hours you trade' choice covers (MP5). Half days shorten with the open, not the clock. */
export const TRADING_HOURS = Object.freeze({ all: null, morning: 150, first_hour: 60 })

/** Is this setup's window inside the user's trading hours? Pure. */
export function inTradingHours(p, day, hours = 'all') {
  const mins = TRADING_HOURS[hours] ?? null
  if (mins == null || !day?.calendar?.openAt) return true
  return Date.parse(p.windowStartAt) < Date.parse(day.calendar.openAt) + mins * 60_000
}

export function pickSuggestions(day, { count = 3, now = null, hours = day?.hours ?? 'all' } = {}) {
  const preds = day?.plan?.predictions ?? []
  const taken = new Set((day?.events ?? []).map((e) => e.predictionId).filter(Boolean))
  const t = Date.parse(now ?? day?.now ?? Date.now())
  const live = preds.filter((p) => !taken.has(p.id) && Date.parse(p.windowEndAt) > t)
  // Outside the user's hours: never suggested, still listed under the other setups.
  const open = live.filter((p) => inTradingHours(p, day, hours))
  const outside = live.filter((p) => !open.includes(p))
  // Time order. No setup has a proven edge, so past test results never decide what is suggested (owner decision
  // 2026-12-26). Setups we can alert on (a fixed price) come before ones whose level moves during the day.
  const ranked = open.map((p, i) => ({ p, i })).sort((a, b) => (
    Number(MOVING_LEVEL.has(a.p.setupId)) - Number(MOVING_LEVEL.has(b.p.setupId))
    || Date.parse(a.p.windowStartAt) - Date.parse(b.p.windowStartAt)
    || a.i - b.i
  )).map((x) => x.p)
  // "n trades a day" counts trades already on the schedule: suggestions fill the rest, never more. The user can
  // still add anything from the remaining setups; this only decides what is suggested.
  const scheduled = (day?.events ?? []).filter((e) => e.kind === 'trade' && !['skipped', 'cancelled'].includes(e.state)).length
  const room = Math.max(0, count - scheduled)
  const picks = []; const seen = new Set()
  for (const p of ranked) { if (picks.length < room && !seen.has(p.symbol)) { picks.push(p); seen.add(p.symbol) } }
  for (const p of ranked) { if (picks.length < room && !picks.includes(p)) picks.push(p) }
  return { picks, more: [...ranked.filter((p) => !picks.includes(p)), ...outside] }
}

/** The close-out time: the bell less the user's close-out minutes. */
export function sellByAt(day) {
  if (!day?.calendar?.closeAt) return null
  return new Date(Date.parse(day.calendar.closeAt) - (day.risk?.closeOutMinutesBeforeClose ?? 5) * 60_000).toISOString()
}

/** One-line card text for the schedule: "If it trades above $740.48" / "If it breaks the first 5-minute high". */
export function conditionShort(p) {
  const lv = levelsOf(p)
  if (MOVING_LEVEL.has(p.setupId)) return 'If it moves back above today’s average price'
  if (p.setupId === 'orb' && lv.entry == null) return 'If it breaks above the first 5-minute high'
  if (lv.entry != null) return `If it trades above ${usd(lv.entry)}`
  return `If ${setupName(p.setupId).toLowerCase()}`
}

/** The shortest form, for grid cards and list rows: "Above $740.48", "Above first 5-min high". */
export function conditionLabel(p) {
  const lv = levelsOf(p)
  if (MOVING_LEVEL.has(p.setupId)) return 'Back above avg price'
  if (p.setupId === 'orb' && lv.entry == null) return 'Above first 5-min high'
  if (lv.entry != null) return `Above ${usd(lv.entry)}`
  return setupName(p.setupId)
}

/** "Sell when it is up twice what you risked", from the published reward multiple (2 when not given). */
function targetText(p) {
  const r = Number(p?.rules?.spec?.goal?.r ?? 2)
  const words = { 1: 'as much as', 1.5: 'one and a half times', 2: 'twice', 3: 'three times' }[r] ?? `${r} times`
  return `Sell when it is up ${words} what you risked.`
}

/**
 * The plan as plain steps. Each step is { label, text }. Numbers only appear when they are known now.
 * riskCents sizes the share count when the buy and stop prices are known.
 */
export function planSteps(p, day, { riskCents = null } = {}) {
  const lv = levelsOf(p)
  const win = `between ${clock(p.windowStartAt)} and ${clock(p.windowEndAt)} ${zoneShortLabel()}`
  const sym = p.symbol
  const steps = []
  if (MOVING_LEVEL.has(p.setupId)) {
    steps.push({ label: 'If', text: `${sym} drops below today’s average price, then a 1-minute candle closes back above it, ${win}.` })
    steps.push({ label: 'Then', text: 'Buy at that price.' })
    const d = num(p.rules?.spec?.stop?.distance)
    steps.push({ label: 'Stop', text: d != null ? `Sell if it falls ${usd(d)} below your buy price.` : 'Sell if it falls back under the average price.' })
    steps.push({ label: 'Target', text: targetText(p) })
  } else if (p.setupId === 'orb' && lv.entry == null) {
    steps.push({ label: 'If', text: `${sym} trades above its first 5-minute high (known at ${clock(Date.parse(p.windowStartAt))}), ${win}.` })
    steps.push({ label: 'Then', text: 'Buy at that price.' })
    steps.push({ label: 'Stop', text: 'Sell if it falls a cent under the first 5-minute low.' })
    steps.push({ label: 'Target', text: targetText(p) })
  } else {
    // The level is the last session's high: on a Monday or after a holiday that is not "yesterday".
    const why = p.setupId === 'pd_reclaim' ? ` (${priorDay(p)} high)` : p.setupId === 'orb' ? ' (the first 5-minute high)' : ''
    steps.push({ label: 'If', text: `${sym} trades above ${usd(lv.entry)}${why}, ${win}.` })
    steps.push({ label: 'Then', text: `Buy near ${usd(lv.entry)}.` })
    if (lv.stop != null) steps.push({ label: 'Stop', text: `Sell if it falls to ${usd(lv.stop)}.` })
    if (lv.goal != null) steps.push({ label: 'Target', text: `Sell at ${usd(lv.goal)}.` })
  }
  const sellBy = sellByAt(day)
  if (sellBy) steps.push({ label: 'Sell by', text: `If neither happens, sell by ${clock(sellBy)}.` })
  steps.push({ label: 'Otherwise', text: `If ${sym} never meets the condition by ${clock(p.windowEndAt)}, there is no trade.` })

  let size = null
  if (riskCents && lv.entry != null && lv.stop != null) {
    const s = sizeLong({ entry: lv.entry, stop: lv.stop, goal: lv.goal, riskCents })
    if (s.ok) size = { qty: s.qty, riskCents: s.riskCents, rewardCents: s.rewardCents, costCents: s.notionalCents }
  }
  return { title: `${sym} · ${setupName(p.setupId)}`, steps, size, alertable: !MOVING_LEVEL.has(p.setupId) }
}

/** "Thursday’s" / "yesterday’s": the session the plan's static levels come from, named as the person sees it. */
function priorDay(p, opts) {
  return previousDayName(p.session, p.session ? previousSession(p.session) : null, opts)
}

/**
 * Where the suggestion comes from, line by line: what the setup is, where each number comes from, how it has done
 * (in dollars at the user's risk), and the source. Never claims an edge the evidence doesn't show.
 */
export function lineage(p, day, { riskCents = 10_000 } = {}) {
  const lines = []
  const st = p.staticLevels ?? {}
  const what = {
    orb: 'Buy when the price breaks above the high of the first 5 minutes of trading.',
    pd_reclaim: `Buy when the price climbs back above ${priorDay(p)} high.`,
    vwap_reclaim: 'Buy when the price climbs back above today’s average price after dipping under it.',
  }[p.setupId]
  if (what) lines.push({ key: 'setup', label: 'The idea', text: what })
  const where = []
  if (p.setupId === 'pd_reclaim' && st.prevHigh != null) where.push(`${priorDay(p, { capital: true })} high was ${usd(st.prevHigh)}; the buy price is one cent above it.`)
  if (p.setupId === 'orb') where.push('The buy and stop prices are the high and low of the first 5 minutes, measured when they finish.')
  const dist = num(p.rules?.spec?.stop?.distance)
  if (dist != null && st.typicalRange != null) {
    where.push(`The stop is ${usd(dist)} below the buy price: a quarter of ${p.symbol}’s typical daily range (${usd(st.typicalRange)} over ${st.typicalSessions ?? 20} trading days).`)
  }
  if (p.rules?.spec?.goal?.r) where.push(`The target is ${p.rules.spec.goal.r}× the risk above the buy price.`)
  if (where.length) lines.push({ key: 'numbers', label: 'Where the numbers come from', text: where.join(' ') })

  const bt = p.evidence?.backtest
  if (bt?.n) {
    const avg = Number(bt.avg_r) * riskCents
    const goal = bt.goal_rate != null ? ` ${Math.round(Number(bt.goal_rate) * 100)}% reached the target.` : ''
    lines.push({ key: 'record', label: 'In past tests',
      text: `Tested on ${bt.stock_days ?? bt.n} past days, it would have triggered ${bt.n} times.${goal.replace('reached', 'would have reached')} On average a trade would have made ${signedWhole(avg)} on a ${whole(riskCents)} risk, after trading costs. This is history, not a forecast.` })
  } else if (bt?.stock_days) {
    // Tested, but no resolved trade: say that, not "no results".
    lines.push({ key: 'record', label: 'In past tests', text: `Tested on ${bt.stock_days} past days, it would not have traded once. There is no track record to judge it by.` })
  } else {
    lines.push({ key: 'record', label: 'In past tests', text: 'No test results for this setup yet.' })
  }
  const fw = p.evidence?.forward
  if (fw?.n) {
    // Alpha Engine needs this many live results before it judges a setup; fewer is a count, not a track record.
    const enough = Number(p.evidence?.promotion_rule?.min_n ?? 30)
    const avgText = `averaging ${signedWhole(Number(fw.avg_r) * riskCents)} on a ${whole(riskCents)} risk`
    lines.push({ key: 'live', label: 'Since going live', text: fw.n < enough
      ? `${fw.n} trade${fw.n === 1 ? '' : 's'} so far (${avgText}). That is too few to judge; Alpha Engine waits for ${enough}.`
      : `${fw.n} trades, ${avgText}.` })
  }
  const verdict = p.evidence?.verdict
  if (verdict === 'no_proven_edge' || (bt && bt.validated === false)) {
    lines.push({ key: 'honest', label: 'Keep in mind', text: 'This setup has not shown a reliable edge yet. Treat it as practice and keep the risk small.' })
  }
  if (p.publishedAt) {
    const date = new Intl.DateTimeFormat('en-US', { timeZone: displayZone(), weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(p.publishedAt))
    lines.push({ key: 'source', label: 'Source', text: `Alpha Engine day plan, published ${date}, ${clock(p.publishedAt)} ${zoneShortLabel()}. Plan id ${p.id}.` })
  }
  return lines
}
