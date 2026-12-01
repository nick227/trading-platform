import { test, expect } from '@playwright/test'

for (const placement of ['/orders?ticker=AAPL', '/assets/AAPL']) test(`${placement} previews and records paper trading without broker credentials`, async ({ page }) => {
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.log('PAGE ERROR:', error.message) })
  const submitted = []
  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    let data = {}
    let raw = false
    if (path === '/api/auth/me') { data = { id: 'paper-test', fullName: 'Paper Test', email: 'paper@example.test' }; raw = true }
    else if (path === '/api/account/broker-credentials') { data = { connected: false, paper: true }; raw = true }
    else if (path === '/api/orders/context') data = {
      portfolio: { id: 'paper-test-account', name: 'Simulated Paper Portfolio', environment: 'internal_sim', status: 'active' },
      cash: 10000, availableCash: 10000, sellableShares: 0, supportedModes: ['immediate'],
      observation: { symbol: url.searchParams.get('ticker'), price: 100, session: '2026-11-30', model: 'daily_close' },
    }
    else if (path === '/api/executions' && request.method() === 'POST') {
      submitted.push(request.postDataJSON())
      data = { ...submitted.at(-1), id: 'paper-execution', status: 'queued' }
    } else if (path === '/api/executions/paper-execution') data = { ...submitted.at(-1), id: 'paper-execution', status: 'filled', filledQuantity: 2, filledPrice: 100 }
    else if (path === '/api/orders/bootstrap') data = { ticker: url.searchParams.get('ticker'), userOwnership: { currentShares: 0, tradeHistory: [] } }
    else if (path.startsWith('/api/market/')) { data = { quote: { price: 100 }, history: [] }; raw = true }
    else if (path.startsWith('/api/engine/')) return route.fulfill({ json: { success: true, data: path.includes('/dashboard') ? { quote: { price: 100 }, company: { name: 'Apple Inc.' } } : [] } })
    else if (path === '/api/bots/catalog') data = { ruleBased: [], strategyBased: [] }
    else if (path === '/api/executions' || path === '/api/bots' || path.includes('/templates')) data = []
    return route.fulfill({ json: raw ? data : { data } })
  })
  await page.goto(placement)
  const ticket = page.getByRole('article', { name: 'Paper order for AAPL' })
  await expect(ticket).toBeVisible()
  await ticket.getByLabel('Number of shares').fill('2')
  await ticket.getByRole('button', { name: 'Review buy order' }).click()
  await expect(ticket.getByLabel('Order preview')).toContainText('$200.00')
  await ticket.getByRole('button', { name: 'Confirm simulated transaction' }).click()
  await expect(ticket).toContainText('Recorded: filled')
  expect(submitted).toHaveLength(1)
  expect(submitted[0]).toMatchObject({ ticker: 'AAPL', portfolioId: 'paper-test-account', quantity: 2, price: 100 })
  expect(errors).toEqual([])
})
