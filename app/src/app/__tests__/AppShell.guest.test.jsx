import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AppShell } from '../AppShell'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const authState = { user: null, sessionLoading: false, brokerStatus: null, logout: vi.fn() }
vi.mock('../AuthProvider', () => ({ useAuth: () => authState }))

vi.mock('../../features/home/Welcome', () => ({
  default: () => <div>Public Homepage</div>,
}))

vi.mock('../../features/Auth', () => ({
  default: function MockAuth() {
    const location = useLocation()
    return <div>Auth Screen {location.pathname}{location.search}</div>
  },
}))

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell />
    </MemoryRouter>,
  )

beforeEach(() => {
  authState.user = null
  authState.sessionLoading = false
})

describe('AppShell guest access', () => {
  it('allows guests to view the public homepage at /', () => {
    renderAt('/')
    expect(screen.getByText('Public Homepage')).toBeInTheDocument()
  })

  it.each([
    ['/assets', '/auth?next=%2Fassets'],
    ['/assets/AAPL', '/auth?next=%2Fassets%2FAAPL'],
    ['/analysts', '/auth?next=%2Fanalysts'],
    ['/analysts/paper-trading', '/auth?next=%2Fanalysts%2Fpaper-trading'],
    ['/profiles', '/auth?next=%2Fprofiles'],
    ['/u/ada', '/auth?next=%2Fu%2Fada'],
    ['/strategies/spy-trend', '/auth?next=%2Fstrategies%2Fspy-trend'],
    ['/alpha-engine', '/auth?next=%2Falpha-engine'],
    ['/alpha-engine/overview', '/auth?next=%2Falpha-engine%2Foverview'],
    ['/research/accuracy', '/auth?next=%2Fresearch%2Faccuracy'],
  ])('redirects guests from %s to %s', async (path, expectedAuth) => {
    renderAt(path)
    expect(await screen.findByText(`Auth Screen ${expectedAuth}`)).toBeInTheDocument()
  })
})
