// Runtime report for the frontend correctness and efficiency release: network requests,
// React render work, polling under simulated time, and admin search amplification.
//
//   BASE=http://localhost:4191 node scripts/perf/runtime.mjs [--json out.json] [--only name,name]
//
// BASE is a Vite dev server (development React exposes render flags). Guest pages use whatever
// API the server proxies to; signed-in and admin pages answer from the mocks below, so they
// never reach a real account. Render counts: function/class components whose render ran.
import { createRequire } from 'module'
import { writeFileSync } from 'fs'

const { chromium } = createRequire(import.meta.url)('@playwright/test')
const BASE = process.env.BASE || 'http://localhost:4191'
const MIN = 60_000
const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null

// Counts committed React renders through the DevTools hook React already calls.
const RENDER_HOOK = () => {
  const perf = (window.__perf = { commits: 0, renders: 0 })
  const COMPONENT = new Set([0, 1, 11, 14, 15])
  const visit = fiber => {
    for (let f = fiber; f; f = f.sibling) {
      if (COMPONENT.has(f.tag) && (!f.alternate || (f.flags & 1) === 1)) perf.renders++
      if (f.child && (!f.alternate || f.child !== f.alternate.child)) visit(f.child)
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: () => {},
    onScheduleFiberRoot: () => {},
    onCommitFiberUnmount: () => {},
    onPostCommitFiberRoot: () => {},
    onCommitFiberRoot: (_id, root) => {
      perf.commits++
      visit(root.current.child)
    }
  }
}

const hide = page => page.evaluate(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
})

// ── Mocks for signed-in and admin pages ─────────────────────────────────────
const nowIso = '2026-12-04T15:00:00Z'
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i))
const BOT = { id: 'bot_1', name: 'Perf bot', enabled: true, stopped: false, botType: 'rule_based', templateId: 'tmpl_momentum_buy', portfolioId: 'p1', config: { tickers: ['SPY'] }, createdAt: nowIso }
function api(role) {
  return (path, params) => {
    if (path === '/api/auth/me') return role ? { id: 'u_perf', fullName: 'Perf', email: 'perf@example.test', role } : null
    if (path === '/api/account/broker-credentials') return { mode: 'paper_daily', connected: false, paper: true }
    if (path === '/api/account/valuation') return { startingCash: 10000, cash: 10000, availableCash: 10000, positions: [] }
    if (path === '/api/community/workspace') return { profiles: [] }
    if (path === '/api/bots/bot_1') return BOT
    if (path.startsWith('/api/bots/bot_1/events')) return []
    if (path === '/api/executions') return { data: [], nextCursor: null }
    if (path === '/api/admin/overview') return { workers: { staleCount: 0 }, pipeline: { stages: {} }, emergencyStop: { active: false } }
    if (path === '/api/admin/users') return { users: range(20, i => ({ id: `u${i}`, email: `user${i}@example.test`, role: 'user', status: 'active', createdAt: nowIso })), total: 60 }
    if (path === '/api/admin/bots') return { bots: range(20, i => ({ ...BOT, id: `b${i}`, name: `Bot ${i}` })), total: 60 }
    if (path === '/api/admin/executions') return { executions: [], total: 60 }
    if (path.startsWith('/api/admin/')) return {}
    return []
  }
}
// passthrough: only the signed-in user is mocked; every other GET goes to the proxied API.
const SESSION_PATHS = new Set(['/api/auth/me', '/api/account/broker-credentials', '/api/account/valuation', '/api/community/workspace'])
async function mock(page, role, { passthrough = false } = {}) {
  const answer = api(role)
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'GET') return route.fulfill({ status: 405, body: '{}' })
    if (passthrough && !SESSION_PATHS.has(url.pathname)) return route.continue()
    const body = answer(url.pathname, url.searchParams)
    if (body === null) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthenticated"}' })
    // /auth/me answers with the user itself; everything else uses the { data } envelope.
    const json = url.pathname === '/api/auth/me' ? body : { data: body }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) })
  })
}

// ── Harness ─────────────────────────────────────────────────────────────────
async function session(browser, { role, clock = false, mocked = Boolean(role), passthrough = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.addInitScript(RENDER_HOOK)
  if (clock) await page.clock.install({ time: new Date(nowIso) })
  if (mocked) await mock(page, role, { passthrough })
  const requests = []
  page.on('request', r => {
    const u = new URL(r.url())
    if (u.pathname.startsWith('/api/')) requests.push({ t: Date.now(), path: u.pathname + (u.search ? '?' + [...u.searchParams.keys()].sort().join('&') : '') })
  })
  return { page, requests }
}
const settle = page => page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
const perf = page => page.evaluate(() => ({ ...window.__perf }))
const since = (reqs, mark) => reqs.slice(mark)
async function advance(page, ms, step = 30_000) {
  for (let t = 0; t < ms; t += step) {
    await page.clock.runFor(step)
    await page.waitForTimeout(150)
  }
}

const scenarios = {
  // First visit to public pages: API requests and render work until the network settles.
  async guestLoads(browser) {
    const out = {}
    for (const path of ['/', '/analysts', '/u/evelyn', '/assets/NVDA', '/profiles?group=analysts', '/research']) {
      const { page, requests } = await session(browser, { mocked: false })
      await page.goto(BASE + path)
      await settle(page)
      await page.waitForTimeout(1000)
      const p = await perf(page)
      out[path] = { requests: requests.length, commits: p.commits, renders: p.renders }
      await page.close()
    }
    return out
  },
  // Hovering every primary nav link (the old prefetch fired data requests on hover).
  async navHover(browser) {
    const { page, requests } = await session(browser, { mocked: false })
    await page.goto(BASE + '/u/evelyn')
    await settle(page)
    const mark = requests.length
    for (const link of await page.locator('nav a[href^="/"]').all()) await link.hover().catch(() => {})
    await page.waitForTimeout(1500)
    const extra = since(requests, mark)
    await page.close()
    return { requests: extra.length, paths: [...new Set(extra.map(r => r.path))] }
  },
  // A running bot's dashboard: requests over 10 simulated minutes visible, then 10 hidden.
  async botDashboardPolling(browser) {
    const { page, requests } = await session(browser, { role: 'user', clock: true })
    await page.goto(BASE + '/bots/bot_1')
    await settle(page)
    const load = requests.length
    await advance(page, 10 * MIN)
    const visible = requests.length - load
    await hide(page)
    const mark = requests.length
    await advance(page, 10 * MIN)
    const hidden = requests.length - mark
    await page.close()
    return { load, visible10min: visible, hidden10min: hidden }
  },
  // Admin shell: requests over 10 simulated minutes visible, then 10 hidden.
  async adminPolling(browser) {
    const { page, requests } = await session(browser, { role: 'admin', clock: true })
    await page.goto(BASE + '/admin')
    await settle(page)
    const load = requests.length
    await advance(page, 10 * MIN)
    const visible = requests.length - load
    await hide(page)
    const mark = requests.length
    await advance(page, 10 * MIN)
    const hidden = requests.length - mark
    await page.close()
    return { load, visible10min: visible, hidden10min: hidden }
  },
  // Typing a five-letter query into each admin search, then moving one page.
  async adminSearch(browser) {
    const out = {}
    const type = async (page, label, text) => {
      const box = page.getByLabel(label)
      await box.click()
      await box.pressSequentially(text, { delay: 60 })
      await page.waitForTimeout(1200)
    }
    {
      const { page, requests } = await session(browser, { role: 'admin' })
      await page.goto(BASE + '/admin/users')
      await settle(page)
      let mark = requests.length
      const before = await perf(page)
      await type(page, 'Search users by email or name', 'alice')
      const after = await perf(page)
      out.users = { typing: since(requests, mark).length, renders: after.renders - before.renders }
      await page.close()
    }
    {
      const { page, requests } = await session(browser, { role: 'admin' })
      await page.goto(BASE + '/admin/trading')
      await settle(page)
      await page.locator('#bots').getByText('Bots', { exact: true }).first().click()
      await page.waitForTimeout(500)
      let mark = requests.length
      await type(page, 'Search bots', 'alpha')
      const typed = since(requests, mark)
      mark = requests.length
      await type(page, 'Filter orders by symbol', 'NVDA')
      const typedTicker = since(requests, mark)
      mark = requests.length
      await page.getByRole('button', { name: 'Next' }).first().click()
      await page.waitForTimeout(1500)
      const paged = since(requests, mark)
      out.trading = {
        botSearchTyping: typed.length,
        tickerTyping: typedTicker.length,
        nextPage: paged.length,
        nextPagePaths: [...new Set(paged.map(r => r.path))]
      }
      await page.close()
    }
    return out
  },
  // Stock page: switching chart range and back, then moving to the trade page in-app.
  async stockNavigation(browser) {
    const { page, requests } = await session(browser, { role: 'user', passthrough: true })
    await page.goto(BASE + '/assets/NVDA')
    await settle(page)
    const history = () => requests.filter(r => r.path.includes('/api/history/')).length
    const dashboard = () => requests.filter(r => r.path.includes('/ticker/NVDA/dashboard')).length
    const before = history()
    for (const label of ['1 month', '1 year']) {
      await page.getByRole('button', { name: label, exact: true }).click()
      await page.waitForTimeout(800)
    }
    const rangeRoundTrip = history() - before
    const dashboardBefore = dashboard()
    await page.evaluate(() => { window.history.pushState({}, '', '/trade/NVDA'); window.dispatchEvent(new PopStateEvent('popstate')) })
    await settle(page)
    await page.waitForTimeout(800)
    const out = { rangeRoundTripHistoryRequests: rangeRoundTrip, tradePageDashboardRequests: dashboard() - dashboardBefore }
    await page.close()
    return out
  },
  // Guest moves Home → Analysts → Home in-app: requests for the shared research pulse.
  async researchNavigation(browser) {
    const { page, requests } = await session(browser)
    await page.goto(BASE + '/')
    await settle(page)
    for (const name of ['Analysts', 'TradeLoom home']) {
      await page.getByRole('link', { name, exact: true }).first().click()
      await settle(page)
      await page.waitForTimeout(800)
    }
    const out = { pulseRequests: requests.filter(r => r.path.endsWith('/research-pulse')).length }
    await page.close()
    return out
  },
  // Render work on the signed-in portfolio, where auth and broker status settle after mount.
  async signedInPortfolio(browser) {
    const { page, requests } = await session(browser, { role: 'user' })
    await page.goto(BASE + '/portfolio')
    await settle(page)
    await page.waitForTimeout(1000)
    const p = await perf(page)
    await page.close()
    return { requests: requests.length, commits: p.commits, renders: p.renders, paths: [...new Set(requests.map(r => r.path))].length }
  }
}

const browser = await chromium.launch()
const report = {}
for (const [name, run] of Object.entries(scenarios)) {
  if (only && !only.includes(name)) continue
  report[name] = await run(browser)
  console.log(name, JSON.stringify(report[name]))
}
await browser.close()
const out = args.indexOf('--json')
if (out >= 0) writeFileSync(args[out + 1], JSON.stringify(report, null, 2))
