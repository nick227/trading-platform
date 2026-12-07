import { test, expect } from '@playwright/test'

test('the front page survives every public endpoint failing without blocking registration', async ({ page }) => {
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/public/**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }))
  await page.route('**/api/alpha-engine/public/accuracy', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }))

  await page.goto('/')
  const front = page.getByTestId('research-front')
  await expect(front).toContainText('Activity could not load. Try again in a moment.')
  await expect(front.getByRole('link', { name: 'Create free account' }).first()).toHaveAttribute('href', '/register')
  expect(errors).toEqual([])
})

for (const width of [320, 375, 768, 1440]) {
  test(`an empty research desk stays within the viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route('**/api/public/profiles/research-pulse', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { publications: [], upcoming: [], checks: [], perspectives: [], debates: [], wrong: [], resolved: [] } }) })
    )
    await page.route('**/api/alpha-engine/public/accuracy', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }))

    await page.goto('/')
    await expect(page.getByTestId('research-front')).toContainText('No corrections or missed calls yet.')
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Eight AI analysts research the stock market in public/)
  })
}
