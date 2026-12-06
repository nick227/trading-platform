import { test, expect } from '@playwright/test'

const user = { id: 'agent-review-user', fullName: 'Agent Review', email: 'agents@example.test' }
const schema = {
  tone: ['formal', 'plain', 'direct'], level: ['low', 'medium', 'high'],
  evidencePreference: ['primary', 'balanced', 'contrarian'],
  methodology: ['evidence_first', 'hypothesis_seeking', 'contradiction_seeking'],
  conversational: ['tone', 'verbosity'], analytical: ['skepticism', 'curiosity'],
  sources: [{ id: 'news', tools: ['get_research_evidence'] }],
  presets: {
    balanced: {
      sources: ['news'], tools: ['get_research_evidence'], methodology: 'evidence_first',
      personality: {
        conversational: { tone: 'plain', verbosity: 'medium' },
        analytical: { skepticism: 'medium', curiosity: 'medium' }
      }
    }
  }
}
const agents = [
  { id: 'ada', name: 'Ada' },
  { id: 'bea', name: 'Bea' }
]
function partner(id) {
  return {
    id, name: id === 'ada' ? 'Ada' : 'Bea', currentMandateVersion: 1,
    mandate: { content: { objective: id === 'ada' ? 'Study grids' : 'Study ships' } },
    configuration: {
      id: 'cfg-1', version: 1,
      content: schema.presets.balanced
    }
  }
}

async function mockAgentApi(page) {
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const send = data => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(
        path === '/api/auth/me' || path === '/api/account/broker-credentials' ? data : { data }
      )
    })
    if (path === '/api/auth/me') return send(user)
    if (path === '/api/account/broker-credentials') return send({ mode: 'paper_daily', connected: true, paper: true })
    if (request.method() === 'POST' && path === '/api/research-partners/ada/configurations/proposals') {
      return send({
        expectedVersion: 1, executesAutomatically: false,
        changes: [{ label: 'skepticism', from: 'medium', to: 'high' }],
        configuration: {
          ...schema.presets.balanced,
          personality: {
            ...schema.presets.balanced.personality,
            analytical: { ...schema.presets.balanced.personality.analytical, skepticism: 'high' }
          }
        }
      })
    }
    if (request.method() === 'POST' && path === '/api/research-partners/ada/configurations') {
      return send({ version: 2, mandateVersion: 1, configuration: { version: 2 } })
    }
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"read only"}' })
    }
    if (path === '/api/research-partners') return send(agents)
    if (path === '/api/research-partners/configuration-schema') return send(schema)
    if (path === '/api/research-partners/ada' || path === '/api/research-partners/bea') {
      return send(partner(path.endsWith('bea') ? 'bea' : 'ada'))
    }
    if (path.endsWith('/sessions')) return send([{
      id: 's1', question: 'Which suppliers grew?', status: 'completed', mandateVersion: 1,
      report: { summary: 'Demand evidence is incomplete.' }
    }])
    if (path.endsWith('/paper-strategies')) return send([{ id: 'st', name: 'Grid paper book', status: 'draft' }])
    if (path.endsWith('/conversation')) return send([])
    return send([])
  })
}

test('a person manages two agents from the conversation', async ({ page }) => {
  await mockAgentApi(page)
  await page.goto('/research-partners')
  await expect(page.getByRole('heading', { name: 'Research Partners' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ada' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bea' })).toBeVisible()
  await expect(page.getByLabel('Ask your Research Partner')).toBeVisible()
  await expect(page.getByText('Demand evidence is incomplete.')).toBeVisible()
  await expect(page.getByText('Grid paper book')).toBeVisible()
  await expect(page.getByText('Personality and research')).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Personality and research' })).toBeVisible()
  await page.getByRole('button', { name: 'Desk' }).click()
  await page.getByRole('button', { name: 'Bea' }).click()
  await expect(page.getByText('Study ships')).toBeVisible()
  await page.getByRole('button', { name: 'Ada' }).click()
  await page.getByLabel('Ask your Research Partner').fill('Make my personality more skeptical')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('button', { name: 'Approve and save' })).toBeVisible()
  await page.getByRole('button', { name: 'Approve and save' }).click()
  await expect(page.getByText('Approved configuration saved. Existing conversations stay on this partner.')).toBeVisible()
})
