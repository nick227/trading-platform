// The Partner panel's system messages: welcome, the getting-started checklist and canned answers. Written here, not
// generated, so they cost nothing and read the same every time. The app imports this file directly (the answers show
// before the server replies), so keep it free of server-only imports, like copyTokens.js.
//
// A button is declarative: { id, label, type, ... }.
//   client — runs one of the desk's own handlers (CLIENT_HANDLERS); nothing else can be named.
//   route  — opens a page in the app (ROUTE_PREFIXES).
//   prompt — asks AI a fixed question (PROMPTS). The only kind that spends an AI call, and only on a click.
// No button places, edits or cancels a trade.

export const CLIENT_HANDLERS = Object.freeze(['start_sample_day', 'open_composer', 'open_ideas', 'open_evening_review'])
export const ROUTE_PREFIXES = Object.freeze(['/settings/', '/schedule', '/live', '/news', '/welcome'])
export const PROMPTS = Object.freeze({
  review_today: { action: 'desk_view', message: '' },
  review_week: { action: 'weekly_review', days: 7, message: 'Review my week: compare my results when I followed the plan vs. broke rules, and name one habit to focus on next.' },
})

/** Keep only buttons that name an allowed handler, page or prompt. */
export function allowedActions(actions) {
  if (!Array.isArray(actions)) return []
  return actions.filter((a) => {
    if (!a || typeof a.label !== 'string' || !a.label) return false
    if (a.type === 'client') return CLIENT_HANDLERS.includes(a.handler)
    if (a.type === 'route') return typeof a.to === 'string' && !a.to.startsWith('//') && ROUTE_PREFIXES.some((p) => a.to === p || a.to.startsWith(p))
    if (a.type === 'prompt') return Object.hasOwn(PROMPTS, a.prompt)
    return false
  })
}

export const WELCOME_KEY = 'welcome:v1'
export const CHECKLIST_KEY = 'getting_started:v1'

export const TEMPLATES = Object.freeze({
  welcome: {
    title: 'Welcome to the desk',
    body: 'This panel is where the desk talks to you: setup steps, answers to common questions and, when you ask, AI suggestions. A day runs in three steps: pick ideas, schedule them on the timeline, then log or sync your fills and review them.',
    actions: [
      { id: 'sample', label: 'Try a sample day', type: 'client', handler: 'start_sample_day', primary: true },
      { id: 'alpaca', label: 'Connect Alpaca Paper', type: 'route', to: '/settings/connections' },
      { id: 'risk', label: 'Set risk limits', type: 'route', to: '/settings/risk' },
    ],
  },
  getting_started: {
    title: 'Getting started',
    body: 'Each step ticks itself off when you do it, wherever you do it.',
    doneBody: 'You’re set up. Dismiss this whenever you like.',
    actions: [],
  },
  qa: { title: null, body: null, actions: [] },
})

/** The checklist, in order. `fact` names a field of checklistFacts(); each step's button is how to do it. */
export const CHECKLIST = Object.freeze([
  { key: 'risk', fact: 'riskSet', label: 'Set your risk limits', done: 'Risk limits saved',
    action: { id: 'risk', label: 'Set risk limits', type: 'route', to: '/settings/risk' } },
  { key: 'alpaca', fact: 'alpacaPaper', label: 'Connect Alpaca Paper', done: 'Alpaca Paper connected',
    action: { id: 'alpaca', label: 'Connect', type: 'route', to: '/settings/connections' } },
  { key: 'scheduled', fact: 'scheduled', label: 'Schedule your first trade', done: 'First trade scheduled',
    action: { id: 'schedule', label: 'Schedule a trade', type: 'client', handler: 'open_composer' } },
  { key: 'reviewed', fact: 'reviewed', label: 'Review your first closed trade', done: 'First trade reviewed',
    action: { id: 'review', label: 'Open wrap-up', type: 'client', handler: 'open_evening_review' } },
])

export function checklistSteps(facts = {}) {
  return CHECKLIST.map((s) => ({ key: s.key, label: facts[s.fact] ? s.done : s.label, done: Boolean(facts[s.fact]), action: facts[s.fact] ? null : s.action }))
}

/** Canned questions: instant, written answers. Free text goes to AI (when it is on). */
export const QA = Object.freeze([
  { key: 'sizing', question: 'How is my position size worked out?',
    answer: 'Shares = your risk per trade ÷ (entry − stop), rounded down and capped by buying power. If the stop is hit you lose about your risk per trade; that amount is 1R. Change it in Settings → Risk.',
    actions: [{ id: 'risk', label: 'Open risk settings', type: 'route', to: '/settings/risk' }] },
  { key: 'ideas', question: 'Where do trade ideas come from?',
    answer: 'Each morning the desk runs fixed rules over your watchlist (Morning Breakout, Back Above Yesterday’s High or Low, Back Above Today’s Avg Price) and fills in entry, stop, target and a time window. Each card shows that rule’s track record; most aren’t proven live yet, so treat them as practice. You can add your own ideas too.',
    actions: [{ id: 'ideas', label: 'Open Ideas', type: 'client', handler: 'open_ideas' }] },
  { key: 'lock', question: 'What happens when I hit my daily loss limit?',
    answer: 'The day locks. You can still plan and edit trades, but nothing new starts Watching until the next session. The same lock applies after your maximum losses in a row. Gains earlier in the day don’t raise the limit.',
    actions: [{ id: 'risk', label: 'Review risk limits', type: 'route', to: '/settings/risk' }] },
  { key: 'stepback', question: 'Why are alerts paused after a loss?',
    answer: 'After a losing exit, the desk steps back: new watch alerts pause and no new trade starts Watching for your cooldown (10 minutes unless you changed it in Settings → Risk). It’s there to stop a revenge trade.',
    actions: [] },
  { key: 'orders', question: 'Does the desk place trades for me?',
    answer: 'No. Copy order gives you the sized ticket to place at your broker. Fills come back when you tap Log fill, or by themselves once Alpaca Paper or Schwab is connected (read-only). An AI suggestion only changes a plan after you click Apply.',
    actions: [{ id: 'alpaca', label: 'Connect a broker', type: 'route', to: '/settings/connections' }] },
  { key: 'closeout', question: 'What is close-out?',
    answer: 'Trade windows end a few minutes before the closing bell (5 unless you changed it), so day trades are planned to be out before the market closes. Change it in Settings → Risk.',
    actions: [] },
  { key: 'sample', question: 'What is the sample day?',
    answer: 'A made-up trading day with Watching, In trade and Closed examples to click around in. Nothing is saved to your account. Exit sample brings back your real day.',
    actions: [{ id: 'sample', label: 'Try a sample day', type: 'client', handler: 'start_sample_day' }] },
  { key: 'schwab', question: 'Why does Schwab need reconnecting every week?',
    answer: 'Schwab’s sign-in expires 7 days after you connect. The desk warns you in the last 24 hours; reconnecting in Settings → Connections keeps fill sync running.',
    actions: [{ id: 'connections', label: 'Open connections', type: 'route', to: '/settings/connections' }] },
])
export const qaByKey = (key) => QA.find((q) => q.key === key) ?? null
