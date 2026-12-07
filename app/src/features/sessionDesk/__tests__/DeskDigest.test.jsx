import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { DigestView } from '../DeskDigest'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

function renderDigest(digest) {
  return render(<MemoryRouter><DigestView digest={digest} /></MemoryRouter>)
}

describe('overnight digest', () => {
  it('renders nothing when the night has no rows', () => {
    const { container } = renderDigest({ voices: [], movers: [], thread: null })
    expect(container).toBeEmptyDOMElement()
  })

  it('shows a voice, a mover with a reason, and one thread', () => {
    renderDigest({
      voices: [{ id: 'f1', name: 'Maya', tag: 'Catalyst', lead: 'AVGO guidance', detail: 'Lead times extended through Q3.', href: '/research/f1', action: 'Read note' }],
      movers: [{ symbol: 'NVDA', volume: '1.6x vol', change: '+2.40%', direction: 'up', why: 'Sympathy bid following hyperscaler server-rack capex commentary', href: '/assets/NVDA' }],
      thread: { title: 'Where the open goes', takeaway: 'The room is waiting for the cash session.', href: '/u/ada', replies: 34 }
    })
    expect(screen.getByText('Maya')).toBeInTheDocument()
    expect(screen.getByText(/Lead times extended/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Read note →' })).toHaveAttribute('href', '/research/f1')
    expect(screen.getByText('+2.40%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Stock →' })).toHaveAttribute('href', '/assets/NVDA')
    expect(screen.getByText('34 replies')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Join thread →' })).toHaveAttribute('href', '/u/ada')
  })

  it('drops a mover that has no reason', () => {
    renderDigest({
      voices: [],
      movers: [{ symbol: 'NVDA', volume: '1.6x vol', change: '+2.40%', direction: 'up', why: '', href: '/assets/NVDA' }],
      thread: null
    })
    expect(screen.queryByText('NVDA')).not.toBeInTheDocument()
  })
})
