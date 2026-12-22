import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

const api = vi.hoisted(() => ({
  getAlertChannels: vi.fn(),
  savePushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
  createAlertWebhook: vi.fn(),
  updateAlertWebhook: vi.fn(),
  deleteAlertWebhook: vi.fn(),
  sendAlertTest: vi.fn(),
  saveAlertPreferences: vi.fn(),
}))
vi.mock('../../api/shellClient.js', () => api)
vi.mock('../../shell/SettingsLayout.jsx', () => ({ SettingsLayout: ({ children }) => <div>{children}</div> }))

const { SettingsAlertsPage } = await import('../SettingsAlertsPage.jsx')
const { pushSupport, deviceLabel } = await import('../../shell/webPush.js')

const CHANNELS = {
  vapidPublicKey: null, pushConfigured: false,
  kinds: ['trigger', 'stop', 'goal', 'close_out_warning', 'close_out', 'stale_feed'],
  pushSubscriptions: [],
  webhooks: [{ id: 'wh1', provider: 'discord', label: 'Desk', mask: '…ghij', eventKinds: ['trigger'], active: false, consecutiveFailures: 5, paused: true }],
  deliveryStats24h: { sent: 3, failed: 1, pruned: 0 },
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset()
  api.getAlertChannels.mockResolvedValue(CHANNELS)
})

describe('SettingsAlertsPage', () => {
  it('shows masked webhooks, the paused warning and 24 h stats', async () => {
    render(<SettingsAlertsPage />)
    expect(await screen.findByText('Discord …ghij')).toBeTruthy()
    expect(screen.getByText(/Discord alert paused\. The webhook returned an error\. Update or test it to resume alerts\./)).toBeTruthy()
    expect(screen.getByText(/Last 24 h: 3 sent · 1 failed/)).toBeTruthy()
    expect(screen.getByText(/Push is not switched on for this environment yet/)).toBeTruthy()
  })

  it('connects a Discord webhook and resumes a paused one', async () => {
    api.createAlertWebhook.mockResolvedValue({ id: 'wh2' })
    api.updateAlertWebhook.mockResolvedValue({})
    render(<SettingsAlertsPage />)
    await screen.findByText('Discord …ghij')
    fireEvent.change(screen.getByPlaceholderText('https://discord.com/api/webhooks/…'), { target: { value: 'https://discord.com/api/webhooks/1/abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect Discord' }))
    await waitFor(() => expect(api.createAlertWebhook).toHaveBeenCalledWith({ provider: 'discord', url: 'https://discord.com/api/webhooks/1/abc', label: '' }))
    expect(await screen.findByText(/Discord connected/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(api.updateAlertWebhook).toHaveBeenCalledWith('wh1', { active: true }))
  })

  it('step-back alert is off by default and the checkbox saves the opt-in', async () => {
    api.saveAlertPreferences.mockResolvedValue({ cooldownEnded: true })
    render(<SettingsAlertsPage />)
    const box = await screen.findByRole('checkbox', { name: 'Tell me when a step-back after a loss ends' })
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    await waitFor(() => expect(api.saveAlertPreferences).toHaveBeenCalledWith({ cooldownEnded: true }))
    expect(await screen.findByText('You’ll get an alert when a step-back ends.')).toBeTruthy()
  })

  it('desk chime and browser-notification toggles live here too (one place for every alert setting)', async () => {
    const puts = []
    globalThis.fetch = vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), 'http://localhost')
      if (init.method === 'PUT') puts.push([url.pathname, JSON.parse(init.body)])
      const data = url.pathname === '/api/v2/settings' ? { preferences: { soundEnabled: true, browserNotifications: false } } : {}
      return { ok: true, status: 200, statusText: '', json: async () => ({ data }) }
    })
    render(<SettingsAlertsPage />)
    const desk = await screen.findByRole('region', { name: 'While the desk is open' })
    const chime = within(desk).getByRole('checkbox', { name: 'Chime when an alert fires' })
    expect(chime.checked).toBe(true)
    expect(within(desk).getByRole('checkbox', { name: 'Browser notification when an alert fires' }).checked).toBe(false)
    fireEvent.click(chime)
    await waitFor(() => expect(puts).toContainEqual(['/api/v2/settings/preferences', { soundEnabled: false }]))
  })

  it('sends a test ping and reports the result', async () => {
    api.sendAlertTest.mockResolvedValue({ sent: 1 })
    render(<SettingsAlertsPage />)
    await screen.findByText('Discord …ghij')
    fireEvent.click(screen.getByRole('button', { name: 'Send a test ping' }))
    expect(await screen.findByText('Test ping sent to 1 channel.')).toBeTruthy()
  })
})

describe('webPush helpers', () => {
  it('iPhone Safari outside the Home Screen needs the install step', () => {
    const nav = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1', serviceWorker: {} }
    const win = { PushManager: {}, Notification: { permission: 'default' }, matchMedia: () => ({ matches: false }) }
    expect(pushSupport(nav, win)).toMatchObject({ supported: false, iosNeedsHomeScreen: true })
    expect(pushSupport(nav, { ...win, matchMedia: () => ({ matches: true }) })).toMatchObject({ supported: true, iosNeedsHomeScreen: false })
  })
  it('labels the device', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537')).toBe('Chrome on Windows')
  })
})
