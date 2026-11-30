import { test, expect } from '@playwright/test'

const user = { id: 'reader-1', fullName: 'Reader', email: 'reader@example.test' }
const profile = {
  profile: {
    id: 'prof-momentum', handle: 'momentum-ai', displayName: 'Julian', profileKind: 'platform_personality',
    visibility: 'public', headline: 'Curious, adaptable, inventive', philosophy: 'Follow the recorded trend.',
    methodologyTags: ['Hypothesis-seeking'], operatedBy: null, showcasedAgents: [], followerCount: 4,
    starter: {
      name: 'Julian', personality: 'Curious, adaptable, inventive', methodology: 'Hypothesis-seeking',
      universe: 'SPY', aggressiveness: 5, riskTolerance: 3, aggressivenessLabel: 'Balanced', riskLabel: 'Conservative'
    }
  },
  viewerRelationship: { authenticated: true, isOwner: false, isFollowing: false, synced: false },
  capabilities: {
    follow: { available: true },
    personalitySync: { available: true, synced: false, paperOnly: true, replicatesTrades: false, executesAutomatically: false },
    converse: { available: false },
    sync: { available: false },
    publish: { available: false }
  },
  runtimeSchedule: { cloneable: true, slots: [] },
  publishedResearch: [],
  schedules: [],
  simulation: null,
  bots: [{ id: 'bot-1', name: 'Momentum', status: 'running', botType: 'strategy_based', templateName: 'Catalyst momentum', fillCount: 3, symbols: ['SPY'], rules: [] }],
  activity: []
}

test('sync keeps a personality on the reader account without copying its trades', async ({ page }) => {
  const botPosts = []
  let installs = 0
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path.startsWith('/api/bots')) botPosts.push(request.method())
    if (path.includes('clone-schedule') || path.includes('/install')) installs += 1
    const send = (data, status = 200) => route.fulfill({
      status, contentType: 'application/json',
      body: JSON.stringify(path === '/api/auth/me' || path === '/api/account/broker-credentials' ? data : { data })
    })
    if (path === '/api/auth/me') return send(user)
    if (path === '/api/account/broker-credentials') return send({ mode: 'paper_daily', connected: true, paper: true })
    if (path === '/api/public/profiles/momentum-ai') return send(profile)
    if (path === '/api/public/profiles/momentum-ai/calendar') return send({ month: '2026-11', today: '2026-11-24', days: [] })
    if (path === '/api/community/profiles/momentum-ai/sync' && request.method() === 'POST') {
      expect(request.postDataJSON()).toMatchObject({ aggressiveness: 5, riskTolerance: 3 })
      return send({ synced: true, replicatesTrades: false, executesAutomatically: false }, 201)
    }
    if (request.method() !== 'GET') return route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"read only"}' })
    return send([])
  })

  await page.goto('/u/momentum-ai')
  await expect(page.getByRole('heading', { level: 1, name: 'Julian' })).toBeVisible()
  await expect(page.getByTestId('personality-stance')).toContainText('Aggressiveness 5/9')
  await expect(page.getByTestId('personality-stance')).toContainText('Risk tolerance 3/9')
  await expect(page.getByLabel('Clone onto my paper account')).toHaveCount(0)
  await page.getByTestId('action-sync').click()
  await expect(page.getByTestId('action-sync')).toHaveText('Unsync')
  expect(botPosts).toEqual([])
  expect(installs).toBe(0)
})
