import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { authPath, locationPath, safeDestination } from '../authDestination'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const auth = { login: vi.fn(), register: vi.fn() }
vi.mock('../AuthProvider', () => ({ useAuth: () => auth }))

const { default: Auth } = await import('../../features/Auth')

function Where() {
  const location = useLocation()
  return <p data-testid="where">{locationPath(location)}</p>
}

function renderAuth(entry) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('safeDestination', () => {
  it('keeps same-site paths with query and hash', () => {
    expect(safeDestination('/u/ada?tab=lists#top')).toBe('/u/ada?tab=lists#top')
  })
  it('rejects other origins, non-paths and the auth pages themselves', () => {
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', 'portfolio', '', null, '/auth', '/auth?next=/x', '/login', '/register', '/auth/reset']) {
      expect(safeDestination(bad)).toBeNull()
    }
  })
})

describe('authPath', () => {
  it('carries the destination and mode', () => {
    expect(authPath('/trade/LLY')).toBe('/auth?next=%2Ftrade%2FLLY')
    expect(authPath('/u/ada', 'register')).toBe('/auth?mode=register&next=%2Fu%2Fada')
  })
  it('omits next from home and from unsafe destinations', () => {
    expect(authPath('/')).toBe('/auth')
    expect(authPath('//evil.test', 'login')).toBe('/auth?mode=login')
  })
})

describe('Auth returns people to where they were', () => {
  beforeEach(() => { vi.clearAllMocks(); auth.login.mockResolvedValue({}); auth.register.mockResolvedValue({}) })

  it('after registration', async () => {
    renderAuth('/auth?mode=register&next=%2Fu%2Fada%3Ftab%3Dlists')
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'a@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/u/ada?tab=lists'))
  })

  it('after sign-in, falling back to Dashboard for an unsafe destination', async () => {
    renderAuth('/auth?next=%2F%2Fevil.test')
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'a@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/dashboard'))
  })
})
