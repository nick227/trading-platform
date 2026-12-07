import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlaybookSwitcher from '../PlaybookSwitcher'

describe('PlaybookSwitcher', () => {
  it('renders four clean pills and reports selection', () => {
    const onChange = vi.fn()
    render(<PlaybookSwitcher value="liquidity_sweep_fade" onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Bounce' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Reclaim' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Failed Break' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Breakout' })).toBeInTheDocument()
    expect(screen.queryByText(/Locked|Scenario Preview|Reset/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Breakout' }))
    expect(onChange).toHaveBeenCalledWith('range_breakout_squeeze')
  })
})
