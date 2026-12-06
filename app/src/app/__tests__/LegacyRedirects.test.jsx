import { describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { KeepQueryRedirect, LegacyProfileBotRedirect } from '../LegacyRedirects'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

function Where() {
  const l = useLocation()
  return <p data-testid="where">{l.pathname}{l.search}{l.hash}</p>
}

const landAt = (path) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/ai-stock-trader" element={<KeepQueryRedirect to="/analysts" />} />
        <Route path="/agents/new" element={<KeepQueryRedirect to="/research-partners/new" />} />
        <Route path="/u/:handle/programs/:botSlug" element={<LegacyProfileBotRedirect />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
  const where = screen.getByTestId('where').textContent
  cleanup()
  return where
}

describe('renamed routes keep old links working', () => {
  it('AI Trader → Analysts, keeping query and section', () => {
    expect(landAt('/ai-stock-trader?x=1#personal-ai-trader')).toBe('/analysts?x=1#personal-ai-trader')
  })
  it('new agent → new Research Partner', () => {
    expect(landAt('/agents/new?preset=value')).toBe('/research-partners/new?preset=value')
  })
  it('profile programs → profile bots, with retired handles renamed', () => {
    expect(landAt('/u/ada/programs/dip-buyer')).toBe('/u/ada/bots/dip-buyer')
    expect(landAt('/u/trend-hold/programs/x')).toBe('/u/evelyn/bots/x')
  })
})
