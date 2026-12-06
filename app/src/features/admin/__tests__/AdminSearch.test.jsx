import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AdminDashboard from '../AdminDashboard'
import * as adminClient from '../../../api/adminClient'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'usr_adm', email: 'admin@tradeloom.com', fullName: 'Admin', role: 'admin' }, sessionLoading: false }),
}))

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/admin/*" element={<AdminDashboard />} /></Routes>
    </MemoryRouter>
  )
}

// Let pending promises and React updates settle under fake timers.
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

describe('Admin search', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.restoreAllMocks()
    vi.spyOn(adminClient, 'fetchAdminOverview').mockResolvedValue({ emergencyStop: { active: false } })
    vi.spyOn(adminClient, 'fetchAdminBrokerFleetStatus').mockResolvedValue(null)
    vi.spyOn(adminClient, 'fetchAdminMarketDataDiagnostics').mockResolvedValue(null)
  })
  afterEach(() => vi.useRealTimers())

  it('asks for users once, after typing pauses', async () => {
    const users = vi.spyOn(adminClient, 'fetchAdminUsers').mockResolvedValue({ users: [], total: 0 })
    renderAt('/admin/users')
    await flush()
    expect(users).toHaveBeenCalledTimes(1)

    const box = screen.getByRole('textbox', { name: 'Search users by email or name' })
    for (const text of ['a', 'al', 'ali', 'alic', 'alice']) {
      fireEvent.change(box, { target: { value: text } })
      await flush(50)
    }
    expect(users).toHaveBeenCalledTimes(1)
    await flush(400)
    expect(users).toHaveBeenCalledTimes(2)
    expect(users).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'alice', offset: 0, signal: expect.any(AbortSignal) }))
  })

  it('changing the bot filter or page reloads only the bots table', async () => {
    const executions = vi.spyOn(adminClient, 'fetchAdminExecutions').mockResolvedValue({ executions: [], total: 0 })
    const bots = vi.spyOn(adminClient, 'fetchAdminBots').mockResolvedValue({ bots: [], total: 45 })
    renderAt('/admin/trading')
    await flush()
    expect(executions).toHaveBeenCalledTimes(1)
    expect(bots).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByText('Bots'))
    const box = screen.getByRole('textbox', { name: 'Search bots' })
    for (const text of ['a', 'al', 'alp', 'alph', 'alpha']) fireEvent.change(box, { target: { value: text } })
    await flush(400)
    expect(bots).toHaveBeenCalledTimes(2)
    expect(bots).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'alpha', offset: 0 }))

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter bots by status' }), { target: { value: 'paused' } })
    await flush()
    expect(bots).toHaveBeenCalledTimes(3)
    expect(bots).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'alpha', status: 'paused', offset: 0 }))
    expect(executions).toHaveBeenCalledTimes(1)
  })
})
