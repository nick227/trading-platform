import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import MarketDataHealthPanel from '../pages/MarketDataHealthPanel'
import * as adminClient from '../../../api/adminClient'

describe('MarketDataHealthPanel', () => {
  it('shows a partial answer as empty lists instead of crashing the admin page', async () => {
    vi.spyOn(adminClient, 'fetchAdminMarketDataHealth').mockResolvedValue({ data: { monitored: 3, job: null } })
    render(<MarketDataHealthPanel />)
    expect(await screen.findByText(/3 monitored · 0 missing prices · 0 stale or unverified · 0 update errors/)).toBeInTheDocument()
    expect(screen.getByText(/0 workers reporting/)).toBeInTheDocument()
  })
})
