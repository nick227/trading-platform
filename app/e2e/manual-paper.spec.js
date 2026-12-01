import { test, expect } from '@playwright/test'

for (const placement of ['/orders?ticker=AAPL', '/assets/AAPL', '/portfolio']) test(`${placement} previews and records paper trading without broker credentials`, async ({ page }) => {
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.log('PAGE ERROR:', error.message) })
  const submitted = []
  let filled = false
  await page.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    let data = {}
    let raw = false
    if (path === '/api/auth/me') { data = { id: 'paper-test', fullName: 'Paper Test', email: 'paper@example.test' }; raw = true }
    else if (path === '/api/account/broker-credentials') { data = { connected: false, paper: true }; raw = true }
    else if (path === '/api/portfolios/paper-default' || path === '/api/portfolios/paper-test-account') data = { id: 'paper-test-account', name: 'Simulated Paper Portfolio', environment: 'internal_sim', status: 'active' }
    else if (path === '/api/portfolios') data = [{ id: 'paper-test-account', name: 'Simulated Paper Portfolio', environment: 'internal_sim', status: 'active' }]
    else if (path === '/api/account/valuation') data = {
      source: 'simulated_paper', simulated: true, portfolioId: 'paper-test-account', cash: filled ? 9800 : 10000, availableCash: filled ? 9800 : 10000,
      equity: 10000, marketValue: filled ? 200 : 0, fillCount: filled ? 1 : 0,
      positions: filled ? [{ symbol: 'AAPL', quantity: 2, avgPrice: 100, price: 100, costBasis: 200, marketValue: 200, unrealizedPnl: 0, bots: [] }] : []
    }
    else if (path === '/api/orders/context') data = {
      portfolio: { id: 'paper-test-account', name: 'Simulated Paper Portfolio', environment: 'internal_sim', status: 'active' },
      cash: 10000, availableCash: 10000, sellableShares: 0, supportedModes: ['immediate'],
      observation: { symbol: url.searchParams.get('ticker'), price: 100, session: '2026-11-30', model: 'daily_close' },
    }
    else if (path === '/api/executions' && request.method() === 'POST') {
      submitted.push(request.postDataJSON())
      data = { ...submitted.at(-1), id: 'paper-execution', status: 'queued', origin: 'manual', sourceType: 'MANUAL' }
    } else if (path === '/api/executions/paper-execution') { filled = true; data = { ...submitted.at(-1), id: 'paper-execution', status: 'filled', filledQuantity: 2, filledPrice: 100, origin: 'manual', sourceType: 'MANUAL' } }
    else if (path === '/api/executions') data = submitted.map(row => ({ ...row, id: 'paper-execution', status: filled ? 'filled' : 'queued', filledQuantity: filled ? 2 : 0, filledPrice: filled ? 100 : null, origin: 'manual', sourceType: 'MANUAL', createdAt: '2026-11-30T15:00:00Z' }))
    else if (path === '/api/orders/bootstrap') data = { ticker: url.searchParams.get('ticker'), userOwnership: { currentShares: 0, tradeHistory: [] } }
    else if (path.startsWith('/api/market/')) { data = { quote: { price: 100 }, history: [] }; raw = true }
    else if (path.startsWith('/api/engine/')) return route.fulfill({ json: { success: true, data: path.includes('/dashboard') ? { quote: { price: 100 }, company: { name: 'Apple Inc.' } } : [] } })
    else if (path === '/api/bots/catalog') data = { ruleBased: [], strategyBased: [] }
    else if (path === '/api/research-partners' || path === '/api/bots' || path.includes('/templates')) data = []
    return route.fulfill({ json: raw ? data : { data } })
  })
  await page.goto(placement)
  if (placement === '/portfolio') {
    await page.getByLabel('Stock symbol').fill('AAPL')
    await page.getByRole('button', { name: 'New paper transaction' }).click()
  }
  const ticket = page.getByRole('article', { name: 'Paper order for AAPL' })
  await expect(ticket).toBeVisible()
  await ticket.getByLabel('Number of shares').fill('2')
  await ticket.getByRole('button', { name: 'Review buy order' }).click()
  await expect(ticket.getByLabel('Order preview')).toContainText('$200.00')
  await ticket.getByRole('button', { name: 'Confirm simulated transaction' }).click()
  await expect(ticket).toContainText('Recorded: filled')
  expect(submitted).toHaveLength(1)
  expect(submitted[0]).toMatchObject({ ticker: 'AAPL', portfolioId: 'paper-test-account', quantity: 2, price: 100 })
  if (placement === '/portfolio') {
    await expect(page.getByTestId('holdings-table')).toContainText('AAPL')
    await expect(page.getByTestId('transactions-table')).toContainText('Manual')
    await expect(page.getByTestId('decision-list')).toContainText('Manual')
    await expect(page.locator('.tl-portfolio-metrics')).toContainText('$9,800')
  }
  expect(errors).toEqual([])
})
