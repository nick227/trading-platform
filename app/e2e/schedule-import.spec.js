import { test, expect } from '@playwright/test'

const user = { id: 'reader-1', fullName: 'Reader', email: 'reader@example.test' }
const profile = {
  profile: {
    id: 'prof-evelyn', handle: 'evelyn', displayName: 'Evelyn', profileKind: 'agent',
    visibility: 'public', headline: 'Published research', philosophy: 'Evidence first.',
    methodologyTags: ['Evidence'], operatedBy: null, showcasedAgents: [], followerCount: 2
  },
  viewerRelationship: { authenticated: true, isOwner: false, isFollowing: false },
  capabilities: {
    follow: { available: true },
    converse: { available: false },
    sync: { available: true },
    customize: { available: true },
    publish: { available: false }
  },
  publishedResearch: [],
  schedules: [{
    id: 'pkg-1', title: 'Daily research', summary: 'Educational review', currentVersion: 1,
    slots: [
      { slotKey: 'daily', title: 'Daily review', category: 'research', cadenceLabel: 'Daily · After close' },
      { slotKey: 'wednesday', title: 'Wednesday review', category: 'research', cadenceLabel: 'Wednesday · After close' }
    ]
  }],
  simulation: null,
  bots: [],
  activity: []
}

test('a reader imports and customizes a research schedule without changing the publication', async ({ page }) => {
  let customized = null
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const send = (data, status = 200) => route.fulfill({
      status, contentType: 'application/json',
      body: JSON.stringify(path === '/api/auth/me' || path === '/api/account/broker-credentials' ? data : { data })
    })
    if (path === '/api/auth/me') return send(user)
    if (path === '/api/account/broker-credentials') return send({ mode: 'paper_daily', connected: true, paper: true })
    if (path === '/api/public/profiles/evelyn') return send(profile)
    if (path === '/api/research-partners' && request.method() === 'GET') return send([{ id: 'partner-9', name: 'My analyst' }])
    if (path === '/api/community/schedules/pkg-1/sync' && request.method() === 'POST') {
      const body = request.postDataJSON()
      expect(body.approved).toBe(true)
      expect(body.agentBindings.daily.partnerId).toBe('partner-9')
      return send({ id: 'inst-1', revision: 0, publicationUnchanged: true, paperOnly: true, executesAutomatically: false }, 201)
    }
    if (path === '/api/community/schedules/pkg-1/customize' && request.method() === 'POST') {
      customized = request.postDataJSON()
      return send({ id: 'inst-1', revision: 1, publicationUnchanged: true, paperOnly: true, executesAutomatically: false })
    }
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"read only"}' })
    }
    return send([])
  })

  await page.goto('/u/evelyn')
  await page.getByLabel('Use your agent').selectOption('partner-9')
  await page.getByLabel('I approve this educational research schedule').check()
  await page.getByRole('button', { name: 'Import research schedule' }).click()
  await expect(page.getByText('The published schedule is unchanged and no order is placed.')).toBeVisible()
  await page.getByLabel('Daily review').check()
  await page.getByRole('button', { name: 'Save your copy' }).click()
  await expect(page.getByText('Your copy was updated. The published schedule is unchanged and no order is placed.')).toBeVisible()
  expect(customized.disabledSlotKeys).toEqual(['daily'])
  expect(customized.manifest).toBeUndefined()
})
