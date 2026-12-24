// The Partner panel's system messages: welcome, the getting-started checklist, canned answers and the desk's event
// messages (missing stop, loss lock, Schwab sign-in, end of day) and the pinned budget card. Written here, not generated, so they
// cost nothing and read the same every time. The missing-stop push alert uses the same sentences (alertDispatcher.js).
// The app imports this file directly (the answers show before the server replies), so keep it free of server-only
// imports, like copyTokens.js.
//
// Writing rules for every message here:
//   - Complete, plain sentences that someone on their first day can follow. No trading shorthand or acronyms;
//     describe what is happening instead ("the money you can still lose today", not "remaining R").
//   - Calm and factual. No scolding, cheering or jokes.
//   - One or two sentences a card, at most three buttons, each label saying exactly what clicking does.
//   - One card per issue (dedupeKey); when the issue is resolved the card shrinks to one quiet line.
//
// A button is declarative: { id, label, type, ... }.
//   client — runs one of the desk's own handlers (CLIENT_HANDLERS); nothing else can be named.
//   route  — opens a page in the app (ROUTE_PREFIXES).
//   prompt — asks AI a fixed question (PROMPTS). The only kind that spends an AI call, and only on a click.
// No button places, edits or cancels a trade. "Copy stop order" only puts text on the clipboard, and "I'm watching
// it myself" only records that choice.

export const CLIENT_HANDLERS = Object.freeze([
  'start_sample_day', 'open_composer', 'open_ideas', 'open_evening_review', 'copy_stop_order', 'acknowledge_mental_stop',
  'keep_risk_limits', // saves the current risk limits unchanged, so the checklist step can be done without editing them
])
export const ROUTE_PREFIXES = Object.freeze(['/settings/', '/schedule', '/live', '/news', '/welcome'])
export const PROMPTS = Object.freeze({
  review_today: { action: 'desk_view', message: '' },
  review_week: { action: 'weekly_review', days: 7, message: 'Review my week: compare my results when I followed the plan vs. broke rules, and name one habit to focus on next.' },
})

// A stop ticket is the only text a button may carry: "SELL 50 NVDA @ $139.00 STOP DAY".
const TICKET_RE = /^(SELL|BUY TO COVER) \d+(\.\d+)? [A-Z][A-Z.]{0,9}( @ \$\d+\.\d{2})? STOP DAY$/
const CLIENT_CHECKS = {
  copy_stop_order: (a) => typeof a.text === 'string' && TICKET_RE.test(a.text),
  acknowledge_mental_stop: (a) => typeof a.positionId === 'string' && a.positionId.length > 0 && a.positionId.length <= 191,
}

/** Keep only buttons that name an allowed handler, page or prompt. */
export function allowedActions(actions) {
  if (!Array.isArray(actions)) return []
  return actions.filter((a) => {
    if (!a || typeof a.label !== 'string' || !a.label) return false
    if (a.type === 'client') return CLIENT_HANDLERS.includes(a.handler) && (CLIENT_CHECKS[a.handler]?.(a) ?? true)
    if (a.type === 'route') return typeof a.to === 'string' && !a.to.startsWith('//') && ROUTE_PREFIXES.some((p) => a.to === p || a.to.startsWith(p))
    if (a.type === 'prompt') return Object.hasOwn(PROMPTS, a.prompt)
    return false
  }).slice(0, 3)
}

export const WELCOME_KEY = 'welcome:v1'
export const CHECKLIST_KEY = 'getting_started:v1'

export const TEMPLATES = Object.freeze({
  welcome: {
    title: 'Welcome to the desk',
    body: 'This panel is where the desk tells you what needs your attention, answers common questions and, when you ask, gives AI suggestions. Each day you pick trade ideas, put them on the schedule, then record what you bought and sold and look back at how it went.',
    actions: [
      { id: 'sample', label: 'Try a sample day', type: 'client', handler: 'start_sample_day', primary: true },
      { id: 'alpaca', label: 'Connect Alpaca Paper', type: 'route', to: '/settings/connections' },
      { id: 'risk', label: 'Set risk limits', type: 'route', to: '/settings/risk' },
    ],
  },
  getting_started: {
    title: 'Getting started',
    body: 'Each step is checked off on its own when you finish it, wherever you do it.',
    doneBody: 'You have finished every setup step. You can dismiss this card.',
    actions: [],
  },
  qa: { title: null, body: null, actions: [] },
})

/** The checklist, in order. `fact` names a field of checklistFacts(); each step's button is how to do it. */
export const CHECKLIST = Object.freeze([
  { key: 'risk', fact: 'riskSet', label: 'Set your risk limits', done: 'Risk limits saved',
    actions: [
      { id: 'keep', label: 'Keep these limits', type: 'client', handler: 'keep_risk_limits', primary: true },
      { id: 'risk', label: 'Change limits', type: 'route', to: '/settings/risk' },
    ] },
  { key: 'alpaca', fact: 'alpacaPaper', label: 'Connect Alpaca Paper', done: 'Alpaca Paper connected',
    action: { id: 'alpaca', label: 'Connect', type: 'route', to: '/settings/connections' } },
  { key: 'scheduled', fact: 'scheduled', label: 'Schedule your first trade', done: 'First trade scheduled',
    action: { id: 'schedule', label: 'Schedule a trade', type: 'client', handler: 'open_composer' } },
  { key: 'reviewed', fact: 'reviewed', label: 'Review your first closed trade', done: 'First trade reviewed',
    action: { id: 'review', label: 'Open the day’s review', type: 'client', handler: 'open_evening_review' } },
])

export function checklistSteps(facts = {}) {
  return CHECKLIST.map((s) => ({ key: s.key, label: facts[s.fact] ? s.done : s.label, done: Boolean(facts[s.fact]),
    actions: facts[s.fact] ? [] : s.actions ?? [s.action] }))
}

/** Canned questions: instant, written answers. Free text goes to AI (when it is on). */
export const QA = Object.freeze([
  { key: 'sizing', keywords: 'position size shares how many risk per trade sizing', question: 'How is my position size worked out?',
    answer: 'The desk divides the amount you are willing to lose on one trade by the distance between your entry price and your stop price, then rounds down to whole shares. If the stop is hit, you lose about that amount. You can change it in Settings → Risk.',
    actions: [{ id: 'risk', label: 'Open risk settings', type: 'route', to: '/settings/risk' }] },
  { key: 'ideas', keywords: 'ideas setups rules where come from watchlist', question: 'Where do trade ideas come from?',
    answer: 'Each morning the desk applies a few fixed rules to the stocks on your watchlist and fills in an entry price, a stop price, a target and a time window for each idea. Each card shows how that rule has done before, and most have not been proven with real trades yet, so treat them as practice. You can also add your own ideas.',
    actions: [{ id: 'ideas', label: 'Open Ideas', type: 'client', handler: 'open_ideas' }] },
  { key: 'lock', keywords: 'lock locked daily loss limit stop trading losses', question: 'What happens when I hit my daily loss limit?',
    answer: 'The desk locks the rest of the day. You can still plan and edit trades, but none of them can start watching for an entry until the next trading day. The same happens after your set number of losing trades in a row, and gains earlier in the day do not raise the limit.',
    actions: [{ id: 'risk', label: 'Review risk limits', type: 'route', to: '/settings/risk' }] },
  { key: 'stepback', keywords: 'pause paused wait after loss alerts break', question: 'Why are alerts paused after a loss?',
    answer: 'After a losing trade, the desk waits a short time before any new trade can start watching, and entry alerts pause during that time. The wait is 10 minutes unless you changed it in Settings → Risk, and it is there to stop a rushed trade right after a loss.',
    actions: [] },
  { key: 'orders', keywords: 'orders place trade broker buy sell automatic execute', question: 'Does the desk place trades for me?',
    answer: 'No. Copy order gives you a ready-made order to place at your broker yourself. Your fills come back when you tap Log fill, or on their own once Alpaca Paper or Schwab is connected, and an AI suggestion only changes a plan after you click Apply.',
    actions: [{ id: 'alpaca', label: 'Connect a broker', type: 'route', to: '/settings/connections' }] },
  { key: 'closeout', keywords: 'close-out closeout close end bell market closes', question: 'What is close-out?',
    answer: 'Your trade windows end a few minutes before the market closes, 5 minutes unless you changed it, so that day trades are planned to be finished before the closing bell. You can change it in Settings → Risk.',
    actions: [] },
  { key: 'sample', keywords: 'sample demo example practice try', question: 'What is the sample day?',
    answer: 'The sample day is a made-up trading day with example trades that are waiting, open and finished, so you can try every button. Nothing is saved to your account, and Exit sample brings back your real day.',
    actions: [{ id: 'sample', label: 'Try a sample day', type: 'client', handler: 'start_sample_day' }] },
  { key: 'schwab', keywords: 'schwab reconnect sign in expire token week connection', question: 'Why does Schwab need reconnecting every week?',
    answer: 'Schwab ends the desk’s sign-in 7 days after you connect. The desk tells you during the last day, and signing in again in Settings → Connections keeps your trades syncing.',
    actions: [{ id: 'connections', label: 'Open connections', type: 'route', to: '/settings/connections' }] },
])
export const qaByKey = (key) => QA.find((q) => q.key === key) ?? null

const STOP_WORDS = new Set(['the', 'and', 'for', 'are', 'how', 'what', 'why', 'does', 'can', 'you', 'your', 'when', 'with', 'this', 'that', 'into', 'from', 'about', 'have', 'there', 'will', 'should'])
const words = (text) => String(text ?? '').toLowerCase().split(/[^a-z0-9-]+/).filter((w) => w.length >= 3 && !STOP_WORDS.has(w))

/** Canned questions that share words with what was typed, best first. Used when AI is off, and by the palette. */
export function matchQuestions(text, limit = 3) {
  const typed = words(text)
  if (!typed.length) return []
  return QA.map((q) => {
    const hay = new Set(words(`${q.question} ${q.keywords}`))
    const score = typed.filter((w) => hay.has(w) || [...hay].some((h) => h.startsWith(w) || w.startsWith(h))).length
    return { q, score }
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.q)
}

// ─── Command palette (Ctrl/Cmd + K) ──────────────────────────────────────────
// The same buttons the feed uses, with a plain description each; they run through allowedActions and the same
// handlers. The palette also lists the open feed cards' buttons and the canned questions above.
export const PALETTE_COMMANDS = Object.freeze([
  { id: 'schedule_trade', group: 'Do', label: 'Schedule a trade', description: 'Open the form to plan a new trade with an entry, stop and target.', keywords: 'new plan add trade',
    action: { id: 'schedule_trade', label: 'Schedule a trade', type: 'client', handler: 'open_composer' } },
  { id: 'open_ideas', group: 'Do', label: 'Open trade ideas', description: 'Show today’s trade ideas so you can pick one to schedule.', keywords: 'ideas setups pick',
    action: { id: 'open_ideas', label: 'Open trade ideas', type: 'client', handler: 'open_ideas' } },
  { id: 'day_review', group: 'Do', label: 'Open the day’s review', description: 'See the day’s trades and how each one went against its plan.', keywords: 'review wrap-up fills trades results evening',
    action: { id: 'day_review', label: 'Open the day’s review', type: 'client', handler: 'open_evening_review' } },
  { id: 'sample_day', group: 'Do', label: 'Try a sample day', description: 'Open a made-up trading day to try every button. Nothing is saved to your account.', keywords: 'sample demo practice example',
    action: { id: 'sample_day', label: 'Try a sample day', type: 'client', handler: 'start_sample_day' } },
  { id: 'go_schedule', group: 'Go to', label: 'Go to Schedule', description: 'Show today’s timeline of planned trades.', keywords: 'schedule timeline calendar today',
    action: { id: 'go_schedule', label: 'Go to Schedule', type: 'route', to: '/schedule' } },
  { id: 'go_live', group: 'Go to', label: 'Go to Live', description: 'Follow the price of a stock during its trade window.', keywords: 'live chart price watch',
    action: { id: 'go_live', label: 'Go to Live', type: 'route', to: '/live' } },
  { id: 'go_news', group: 'Go to', label: 'Go to News', description: 'Read today’s headlines for the stocks on your desk.', keywords: 'news headlines',
    action: { id: 'go_news', label: 'Go to News', type: 'route', to: '/news' } },
  { id: 'risk_settings', group: 'Go to', label: 'Open risk settings', description: 'Change how much you are willing to lose on one trade and in one day.', keywords: 'risk limits loss settings daily per trade',
    action: { id: 'risk_settings', label: 'Open risk settings', type: 'route', to: '/settings/risk' } },
  { id: 'connections', group: 'Go to', label: 'Open broker connections', description: 'Connect Alpaca Paper or Charles Schwab, or sign in to Schwab again.', keywords: 'broker connect alpaca schwab reconnect sync',
    action: { id: 'connections', label: 'Open broker connections', type: 'route', to: '/settings/connections' } },
  { id: 'alert_settings', group: 'Go to', label: 'Open alert settings', description: 'Choose which alerts reach your phone or your chat apps.', keywords: 'alerts notifications push phone discord telegram',
    action: { id: 'alert_settings', label: 'Open alert settings', type: 'route', to: '/settings/alerts' } },
  { id: 'manual', group: 'Go to', label: 'Read the desk manual', description: 'Open the five-step guide to how a trading day works on the desk.', keywords: 'manual help guide welcome how',
    action: { id: 'manual', label: 'Read the desk manual', type: 'route', to: '/welcome' } },
  { id: 'review_today', group: 'Ask AI', label: 'Review today’s plan', description: 'Ask AI to check today’s plan against your rules.', keywords: 'ai review plan check',
    action: { id: 'review_today', label: 'Review today’s plan', type: 'prompt', prompt: 'review_today' } },
  { id: 'review_week', group: 'Ask AI', label: 'Review my week', description: 'Ask AI to compare the days you followed your plan with the days you did not.', keywords: 'ai review week habits',
    action: { id: 'review_week', label: 'Review my week', type: 'prompt', prompt: 'review_week' } },
])

// ─── Event messages ──────────────────────────────────────────────────────────
// Each renderer takes the current state and returns { title, body, actions } while the issue is open, or
// { resolved: true, resolvedText } once it isn't. The feed renders from live state, so numbers are always current.

const usd = (cents) => `$${(Math.abs(Number(cents) || 0) / 100).toFixed(2)}`
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const sharesOf = (qty) => { const n = Math.abs(Number(qty) || 0); return plural(n, 'share') }

/**
 * The pinned budget card at the top of the Partner feed (today, while the market is not yet closed). The app renders
 * it from the day it already polls, so it updates in place and is never stored. Null once there is nothing to show.
 * tone: 'locked' (trading is locked), 'near' (close to a limit) or 'normal'.
 */
export function budgetCardMessage({ phase, lossBudgetLeftCents, riskPerTradeCents, tradesTaken, maxTradesPerDay, openPositions, locked }) {
  if (phase !== 'pre' && phase !== 'open') return null
  const tradesLeft = Math.max(0, maxTradesPerDay - tradesTaken)
  const thin = lossBudgetLeftCents < riskPerTradeCents
  const money = locked
    ? 'Trading is locked for the rest of today, so no new trade can start watching.'
    : `You can lose up to ${usd(lossBudgetLeftCents)} more today before the desk locks trading${thin ? ', which is less than one full trade’s planned loss' : ''}.`
  const open = openPositions > 0 ? `${plural(openPositions, 'open position')}` : 'no open positions'
  const trades = tradesLeft === 0 && !locked
    ? `You have taken ${tradesTaken} of ${maxTradesPerDay} trades today, which is your limit, and you have ${open}.`
    : `You have taken ${tradesTaken} of ${maxTradesPerDay} trades today and you have ${open}.`
  const tone = locked ? 'locked' : thin || tradesLeft <= 1 ? 'near' : 'normal'
  return { title: 'Today’s limits', body: `${money} ${trades}`, tone }
}

/** The missing-stop sentence, shared by the Partner card and the push / webhook alert. */
export function stopGuardText({ symbol, qty, short = false, protection = 'none', coveredQty = 0, stopPrice = null, planStop = null }) {
  const held = `${sharesOf(qty)} of ${symbol}`
  const gap = protection === 'partial'
    ? `The stop-loss order at your broker covers only ${sharesOf(coveredQty)} of your ${held}.`
    : protection === 'wider' && stopPrice != null && planStop != null
      ? `The stop-loss order at your broker for your ${held} is at ${usd(stopPrice * 100)}, further away than your plan’s stop of ${usd(planStop * 100)}.`
      : `Your open position of ${held} does not have a ${short ? 'buy stop order' : 'stop-loss order'} at your broker yet.`
  return `${gap} The desk only reads your account, so add the stop at your broker or confirm that you are watching the price yourself.`
}

/** Missing stop: open while the guard has alerted and the position is still not covered. */
export function stopGuardMessage({ position, ticket, symbol }) {
  if (!position) return { resolved: true, resolvedText: `Your ${symbol} position is closed.` }
  if (position.mentalStopAt) return { resolved: true, resolvedText: `You confirmed that you are watching the ${symbol} stop yourself.`, resolvedAt: position.mentalStopAt }
  if (position.protection === 'protected') return { resolved: true, resolvedText: `Your ${symbol} position now has a stop-loss order at your broker.` }
  const actions = []
  if (ticket) actions.push({ id: 'copy', label: 'Copy stop order', type: 'client', handler: 'copy_stop_order', text: ticket, primary: true })
  actions.push({ id: 'ack', label: 'I’m watching it myself', type: 'client', handler: 'acknowledge_mental_stop', positionId: position.id })
  return { title: `${symbol} has no stop at your broker`, body: stopGuardText({ ...position, symbol }), preview: ticket ?? null,
    previewLabel: 'Stop order to place at your broker', previewNote: ticket && !ticket.includes(' @ $') ? 'Add your stop price to this order before you send it.' : null, actions }
}

/** Daily loss lock: what tripped it, in numbers. */
export function lossLockMessage({ locked, lockReason, realizedPnlCents, dailyLossLimitCents, consecutiveLosses, isToday }) {
  if (!locked) return { resolved: true, resolvedText: 'Trading is no longer locked for this day, because your recorded trades changed.' }
  const day = isToday ? 'today' : 'that day'
  const rest = isToday ? 'No new trade can start watching for the rest of today, but you can still plan and review.' : 'No new trade could start watching after that.'
  const why = {
    daily_loss: `You reached your daily loss limit of ${usd(dailyLossLimitCents)}: your closed trades lost ${usd(Math.min(0, realizedPnlCents))} ${day}.`,
    consecutive_losses: `You had ${plural(consecutiveLosses, 'losing trade')} in a row ${day}, which is the most your risk limits allow in one day.`,
    manual: `You chose to stop trading for the rest of ${day}.`,
  }[lockReason] ?? `Trading was locked ${day} by your risk limits.`
  return {
    title: 'Trading is locked',
    body: `${why} ${rest}`,
    actions: [
      { id: 'trades', label: 'See the day’s trades', type: 'client', handler: 'open_evening_review', primary: true },
      { id: 'risk', label: 'Review risk limits', type: 'route', to: '/settings/risk' },
    ],
  }
}

/** Schwab sign-in ends within a day (or has ended). */
export function schwabReconnectMessage({ current, expired }) {
  if (!current) return { resolved: true, resolvedText: 'Your Schwab connection was renewed.' }
  return {
    title: 'Schwab needs you to sign in again',
    body: expired
      ? 'Your connection to Charles Schwab has ended, so your Schwab trades are not syncing. Sign in again to start syncing them.'
      : 'Your connection to Charles Schwab ends within the next 24 hours. Sign in again so your Schwab trades keep syncing.',
    actions: [{ id: 'schwab', label: 'Reconnect Schwab', type: 'route', to: '/settings/connections', primary: true }],
  }
}

/** End of day: a one-sentence lead and three key/value rows (closed-trade result, trades taken, the daily limit). */
export function endOfDayMessage({ tradesTaken, maxTradesPerDay = null, realizedPnlCents, locked, lockReason = null, isToday }) {
  const result = realizedPnlCents > 0 ? `Made ${usd(realizedPnlCents)}` : realizedPnlCents < 0 ? `Lost ${usd(realizedPnlCents)}` : 'Broke even'
  const limit = !locked ? 'Not reached'
    : { daily_loss: 'Reached, trading locked', consecutive_losses: 'Locked after losses in a row', max_trades: 'Trade limit reached', manual: 'Locked by you' }[lockReason] ?? 'Locked by your risk limits'
  return {
    title: isToday ? 'Today’s summary' : 'Day summary',
    body: `The market is closed. Here is how ${isToday ? 'today' : 'that day'} went.`,
    rows: [
      { label: 'Closed trades', value: result },
      { label: 'Trades taken', value: maxTradesPerDay ? `${tradesTaken} of ${maxTradesPerDay}` : String(tradesTaken) },
      { label: 'Daily limit', value: limit },
    ],
    actions: [
      { id: 'review', label: 'Open the day’s review', type: 'client', handler: 'open_evening_review', primary: true },
      { id: 'week', label: 'Review my week', type: 'prompt', prompt: 'review_week' },
    ],
  }
}

/** Key/value rows a card may carry: short plain strings only. */
export function allowedRows(rows) {
  if (!Array.isArray(rows)) return []
  return rows.filter((r) => r && typeof r.label === 'string' && typeof r.value === 'string' && r.label.length <= 40 && r.value.length <= 60).slice(0, 4)
    .map(({ label, value }) => ({ label, value }))
}

/** A stop-order preview a card may show: only a stop ticket, the same shape the copy button accepts. */
export const allowedPreview = (text) => (typeof text === 'string' && TICKET_RE.test(text) ? text : null)

export const EVENT_RENDERERS = Object.freeze({
  stop_guard: stopGuardMessage,
  loss_lock: lossLockMessage,
  schwab_reconnect: schwabReconnectMessage,
  eod_summary: endOfDayMessage,
})
