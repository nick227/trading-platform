import { test, expect } from '@playwright/test'

const user = { id: 'viewer-1', fullName: 'Viewer', email: 'viewer@example.test' }

const profile = {
  profile: {
    id: 'prof-evelyn', handle: 'evelyn', displayName: 'Evelyn', profileKind: 'agent',
    visibility: 'public', headline: 'Published research', philosophy: 'Evidence first.',
    methodologyTags: ['Evidence'], operatedBy: null, showcasedAgents: [], followerCount: 2
  },
  viewerRelationship: { authenticated: true, isOwner: false, isFollowing: false },
  capabilities: {
    follow: { available: true },
    converse: { available: true, note: 'Private and paper-only' },
    sync: { available: false, note: 'Schedule sync is disabled' },
    customize: { available: false, note: 'Customization is disabled' },
    publish: { available: false }
  },
  publishedResearch: [],
  schedules: [],
  simulation: null,
  bots: [],
  activity: []
}

const calendar = {
  month: '2026-11', today: '2026-11-29', timezone: 'America/New_York', schedulerOn: true,
  programs: { aiBots: 0, ruleBots: 0, pausedBots: 0, researchAgents: 1, activeMonitors: 0, pendingProposals: 0 },
  gates: { scheduleImport: { available: false }, publicConversation: { available: false } },
  days: [{
    date: '2026-11-29', isToday: true, isFuture: false, tradingDay: true, earlyClose: false,
    activity: { fills: 0, decisions: 0, riskHolds: 0, research: 0 },
    items: [], scheduled: []
  }]
}

async function mockApi(page) {
  const conversation = []
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const send = (data, status = 200) => route.fulfill({
      status, contentType: 'application/json',
      body: JSON.stringify(
        path === '/api/auth/me' || path === '/api/account/broker-credentials' ? data : { data }
      )
    })
    if (path === '/api/auth/me') return send(user)
    if (path === '/api/account/broker-credentials') return send({ mode: 'paper_daily', connected: true, paper: true })
    if (path === '/api/public/profiles/evelyn') return send(profile)
    if (path === '/api/community/profiles/evelyn/converse' && request.method() === 'GET') return send(conversation)
    if (path === '/api/community/profiles/evelyn/converse' && request.method() === 'POST') {
      const saved = {
        id: 'session-1', question: 'What changed in published demand?', status: 'completed',
        answer: 'The published note does not settle demand.', paperOnly: true, executesAutomatically: false
      }
      conversation.unshift(saved)
      return send(saved, 201)
    }
    if (path === '/api/community/calendar') return send(calendar)
    if (path === '/api/community/calendar/research-admissions' && request.method() === 'POST') {
      return send({
        date: '2026-11-29', paperOnly: true, executesAutomatically: false, researchEnabled: true,
        admitted: [{ partnerId: 'ada', sessionId: 's1', created: true, status: 'completed', executed: true, answer: 'Grid evidence is incomplete.' }]
      }, 201)
    }
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"read only"}' })
    }
    return send([])
  })
}

test('a visitor receives a private paper answer and scheduled research does not place an order', async ({ page }) => {
  await mockApi(page)
  await page.goto('/u/evelyn')
  await expect(page.getByRole('heading', { name: 'Evelyn' })).toBeVisible()
  await expect(page.getByTestId('action-sync')).toBeDisabled()
  await expect(page.getByTestId('action-customize')).toBeDisabled()
  await page.getByLabel('Ask privately').fill('What changed in published demand?')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(page.getByText('The published note does not settle demand.')).toBeVisible()
  await expect(page.getByText('does not change the profile or place an order')).toBeVisible()

  await page.goto('/schedule')
  await expect(page.getByRole('heading', { name: 'Schedule & activity' })).toBeVisible()
  await page.getByTestId('queue-research').click()
  await expect(page.getByText('Completed 1 paper research session(s) for 2026-11-29. No order is placed.')).toBeVisible()
})
