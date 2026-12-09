import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlaybookSwitcher, { VISIBLE_SETUP_LIMIT } from '../PlaybookSwitcher'
import SetupCatalogSheet from '../SetupCatalogSheet'
import { PLAYBOOKS } from '../playbooks'

describe('PlaybookSwitcher & SetupCatalogSheet', () => {
  it('renders horizontal setup browser and hides Browse all when every setup is visible', () => {
    const onChange = vi.fn()
    const onBrowseAll = vi.fn()
    render(
      <PlaybookSwitcher
        value="liquidity_sweep_fade"
        onChange={onChange}
        lockedPlaybookId="failed_auction_reversal"
        onBrowseAll={onBrowseAll}
      />
    )
    expect(screen.getByRole('button', { name: /Bounce/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Opening Balance/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Volatility Compression/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Range breakout/i }))
    expect(onChange).toHaveBeenCalledWith('range_breakout_squeeze')

    // All six setups are visible, so the redundant link is not shown.
    expect(PLAYBOOKS.length).toBeLessThanOrEqual(VISIBLE_SETUP_LIMIT)
    expect(screen.queryByRole('button', { name: /Browse all/i })).not.toBeInTheDocument()

    // Evidence status is stated honestly per card.
    expect(screen.getAllByText('Historical study')).toHaveLength(3)
    expect(screen.getAllByText('Concept only')).toHaveLength(3)
  })

  it('filters catalog sheet by search query and category', () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    render(
      <SetupCatalogSheet
        open
        onClose={onClose}
        selectedId="liquidity_sweep_fade"
        onSelect={onSelect}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Session Structure' }))
    expect(screen.getByText('Opening Balance')).toBeInTheDocument()
    expect(screen.queryByText('Bounce')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search strategy setups' }), {
      target: { value: 'narrow' }
    })
    expect(screen.getByText('Volatility Compression')).toBeInTheDocument()
    expect(screen.queryByText('Bounce')).not.toBeInTheDocument()
  })
})
