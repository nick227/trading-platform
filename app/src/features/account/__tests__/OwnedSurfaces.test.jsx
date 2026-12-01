import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { get } from '../../../api/client'
import ProgramsPage from '../ProgramsPage'
import ListsPage from '../ListsPage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const catalog = { ruleBased: [{ id: 'tmpl_dca', name: 'DCA Accumulator', botType: 'rule_based', config: {}, rules: [{ type: 'cooldown', config: { windowMs: 86_400_000 } }] }], strategyBased: [] }
const spyBot = { id: 'bot_1', name: 'SPY Accumulator', enabled: true, templateId: 'tmpl_dca', rules: [{ type: 'cooldown', config: { windowMs: 86_400_000 } }], config: { direction: 'buy', tickers: ['SPY'], allocatedAmount: 5000 }, performance: { realizedPnl: 0, unrealizedPnl: -52.12, totalPnl: -52.12 } }

beforeEach(() => vi.clearAllMocks())

describe('profile programs', () => {
  it('lists owned programs with their controls and a way to add one', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/bots/catalog') return catalog
      if (path === '/bots') return [spyBot]
      if (path === '/research-partners') return [{ id: 'agent-1', name: 'Ada', status: 'active', updatedAt: '2026-11-27T21:00:00Z' }]
      if (/^\/bots\/[^/]+\/events$/.test(path)) return []
      throw new Error(`unexpected GET ${path}`)
    })
    render(<MemoryRouter><ProgramsPage /></MemoryRouter>)
    const page = await screen.findByTestId('programs-page')
    const row = await within(page).findByTestId('bot-card')
    expect(row).toHaveTextContent('Buys SPY on a fixed schedule')
    expect(within(row).getByRole('button', { name: 'Pause SPY Accumulator' })).toBeInTheDocument()
    expect(within(page).getByRole('link', { name: 'Ada' })).toHaveAttribute('href', '/research-partners/agent-1')
    expect(within(page).getByRole('link', { name: 'Add program' })).toHaveAttribute('href', '/bots/new')
  })
})

describe('profile lists', () => {
  it('shows draft and published usage and opens the existing editor', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/community/buy-lists') return { buyLists: [
        { id: 'list-1', name: 'Core', listKind: 'buy', status: 'draft', total: 2000 },
        { id: 'list-2', name: 'Published book', listKind: 'trade', status: 'published', publishedAt: '2026-11-25', total: 500 }
      ] }
      throw new Error(`unexpected GET ${path}`)
    })
    render(<MemoryRouter><ListsPage /></MemoryRouter>)
    const page = await screen.findByTestId('lists-page')
    expect(within(page).getByRole('link', { name: 'Core' })).toHaveAttribute('href', '/buy-lists/list-1')
    expect(page).toHaveTextContent('Buy List · Draft')
    expect(page).toHaveTextContent('Trade List · Published')
    expect(within(page).getByRole('link', { name: 'On the site' })).toHaveAttribute('href', '/lists/list-2')
    expect(within(page).getByRole('link', { name: 'New list' })).toHaveAttribute('href', '/buy-lists/new')
  })
})
