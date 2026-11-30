import { test, expect } from '@playwright/test'

const user = { id: 'reader-1', fullName: 'Reader', email: 'reader@example.test' }
const profile = {
  profile: {
    id: 'prof-momentum', handle: 'momentum-ai', displayName: 'Momentum', profileKind: 'platform_personality',
    visibility: 'public', headline: 'Paper momentum', philosophy: 'Follow the recorded trend.',
    methodologyTags: ['AI research'], operatedBy: null, showcasedAgents: [], followerCount: 4
  },
  viewerRelationship: { authenticated: true, isOwner: false, isFollowing: false },
  capabilities: {
    follow: { available: true },
    clone: { available: true, paperOnly: true, executesAutomatically: false },
    converse: { available: false },
    sync: { available: false },
    publish: { available: false }
  },
  runtimeSchedule: {
    cloneable: true, paperOnly: true, executesAutomatically: false,
    slots: [{ slotKey: 'settle_open', title: 'Settle accepted simulated orders', time: '09:50', botName: 'Momentum', active: true }]
  },
  publishedResearch: [],
  schedules: [],
  simulation: null,
  bots: [{ id: 'bot-1', name: 'Momentum', status: 'running', botType: 'strategy_based', templateName: 'Catalyst momentum', fillCount: 3, symbols: ['SPY'], rules: [] }],
  activity: []
}
const calendar = {
  month: '2026-11', today: '2026-11-24', timezone: 'America/New_York', readOnly: true, paperOnly: true,
  days: [{
    date: '2026-11-24', isToday: true, isFuture: false, tradingDay: true, earlyClose: false,
    activity: { fills: 1, decisions: 1, riskHolds: 0, research: 0 },
    items: [{ kind: 'decision', at: '2026-11-24T15:00:00Z', label: 'Held SPY', botName: 'Momentum' }],
    scheduled: [{ kind: 'settle', time: '09:50', label: 'Settle accepted simulated orders', botName: 'Momentum' }]
  }]
}

test('a reader clones a personality schedule onto a paper account', async ({ page }) => {
  let cloned = false
  const botPosts = []
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path.startsWith('/api/bots')) botPosts.push(request.method())
    const send = (data, status = 200) => route.fulfill({
      status, contentType: 'application/json',
      body: JSON.stringify(path === '/api/auth/me' || path === '/api/account/broker-credentials' ? data : { data })
    })
    if (path === '/api/auth/me') return send(user)
    if (path === '/api/account/broker-credentials') return send({ mode: 'paper_daily', connected: true, paper: true })
    if (path === '/api/public/profiles/momentum-ai') return send(profile)
    if (path === '/api/public/profiles/momentum-ai/calendar') return send(calendar)
    if (path === '/api/community/profiles/momentum-ai/clone-schedule' && request.method() === 'POST') {
      cloned = true
      const body = request.postDataJSON()
      expect(body.approved).toBe(true)
      return send({
        id: 'inst-1', packageId: 'pkg-runtime', revision: 0,
        slots: [{ slotKey: 'settle_open', title: 'Settle accepted simulated orders' }],
        paperOnly: true, executesAutomatically: false, sourceUnchanged: true
      }, 201)
    }
    if (path === '/api/community/installations') {
      return send({ installations: cloned ? [{ id: 'inst-1', title: 'Momentum schedule', status: 'active', revision: 0 }] : [] })
    }
    if (path === '/api/community/calendar') return send({ ...calendar, programs: { aiBots: 0, ruleBots: 0, pausedBots: 0, researchAgents: 0, importedSchedules: cloned ? 1 : 0 } })
    if (request.method() !== 'GET') return route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"read only"}' })
    return send([])
  })

  await page.goto('/u/momentum-ai')
  await expect(page.getByRole('heading', { level: 1, name: 'Momentum' })).toBeVisible()
  await expect(page.getByTestId('section-research')).toHaveCount(0)
  await expect(page.getByTestId('cal-detail')).toContainText('Held SPY')
  await expect(page.getByTestId('cal-detail')).toContainText('Settle accepted simulated orders')
  await page.getByLabel('Clone onto my paper account').check()
  await page.getByTestId('action-clone').click()
  await expect(page.getByText('Cloned onto your paper account. The original schedule is unchanged.')).toBeVisible()
  expect(botPosts).toEqual([])

  await page.goto('/schedule')
  await expect(page.getByRole('heading', { level: 1, name: 'Schedule' })).toBeVisible()
  await expect(page.getByText('Momentum schedule')).toBeVisible()
})
