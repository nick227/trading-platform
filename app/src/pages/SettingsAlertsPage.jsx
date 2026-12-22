import { useState } from 'react'
import { BRAND } from '../config/brand.js'
import {
  getAlertChannels,
  savePushSubscription,
  removePushSubscription,
  createAlertWebhook,
  updateAlertWebhook,
  deleteAlertWebhook,
  sendAlertTest,
  saveAlertPreferences,
} from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, StatusBadge, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { pushSupport, subscribeThisDevice, unsubscribeThisDevice } from '../shell/webPush.js'
import { usePolling } from '../v2/api.js'
import { DeskAlertToggles } from './settings/DeskSettingsSections.jsx'

const KIND_LABELS = {
  trigger: 'Buy price hit',
  stop: 'Get-out price hit',
  goal: 'Goal price hit',
  close_out_warning: '10 min before close-out',
  close_out: 'Close-out time',
  stale_feed: 'Prices delayed',
}

const PROVIDER_NAMES = { discord: 'Discord', telegram: 'Telegram' }

export function SettingsAlertsPage() {
  usePageTitle('Alerts')
  const { data, loading, error: loadError, reload, setData } = useShellQuery(getAlertChannels)
  const desk = usePolling('/v2/settings', {}, 0)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)
  const [provider, setProvider] = useState('discord')
  const [form, setForm] = useState({ url: '', botToken: '', chatId: '', label: '' })
  const support = pushSupport()

  const subs = data?.pushSubscriptions ?? []
  const hooks = data?.webhooks ?? []
  const kinds = data?.kinds ?? Object.keys(KIND_LABELS)

  async function run(key, fn, done) {
    setBusy(key)
    setMessage(null)
    setError(null)
    try {
      const res = await fn()
      if (done) setMessage(typeof done === 'function' ? done(res) : done)
      setData(await getAlertChannels())
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }

  const enablePush = () => run('push', async () => savePushSubscription(await subscribeThisDevice(data?.vapidPublicKey)), 'Push alerts are on for this device.')
  const removeDevice = (sub) => run(sub.id, async () => {
    await removePushSubscription(sub.id)
    await unsubscribeThisDevice().catch(() => {})
  }, 'Device removed.')

  function addWebhook(e) {
    e.preventDefault()
    const payload = provider === 'discord'
      ? { provider, url: form.url, label: form.label }
      : { provider, botToken: form.botToken, chatId: form.chatId, label: form.label }
    run('add', () => createAlertWebhook(payload), () => {
      setForm({ url: '', botToken: '', chatId: '', label: '' })
      return `${PROVIDER_NAMES[provider]} connected. Send a test ping to check it.`
    })
  }

  const toggleKind = (hook, kind) => {
    const next = hook.eventKinds.includes(kind) ? hook.eventKinds.filter((k) => k !== kind) : [...hook.eventKinds, kind]
    return run(hook.id, () => updateAlertWebhook(hook.id, { eventKinds: next }))
  }
  const setActive = (hook, active) => run(hook.id, () => updateAlertWebhook(hook.id, { active }), active ? `${hook.label} resumed.` : `${hook.label} paused.`)
  const removeHook = (hook) => run(hook.id, () => deleteAlertWebhook(hook.id), `${hook.label} removed.`)
  const test = () => run('test', sendAlertTest, (res) => (res?.sent ? `Test ping sent to ${res.sent} channel${res.sent === 1 ? '' : 's'}.` : 'No channel accepted the test ping. Check the setup below.'))

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader
          eyebrow="Settings"
          title="Alerts"
          description={`Get buy-price, get-out, goal and close-out alerts when ${BRAND.name} isn't open: on this device, Discord or Telegram.`}
          containerClassName="cd-stack-2"
        />

        <div className="cd-note cd-stack-2">
          <p>Alerts cover plans you are watching and trades you have open. No extra trade ideas are sent.</p>
          <p>Webhook links and bot tokens are encrypted. Only their last four characters are ever shown.</p>
        </div>

        <FeedbackNote tone="green" role="status">{message}</FeedbackNote>
        {(error || loadError) && (
          <div className="cd-row-wrap">
            <p className="cd-field-error" role="alert">{error || loadError}</p>
            {loadError && !data && (
              <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => reload()}>Retry</button>
            )}
          </div>
        )}

        {desk.data ? <DeskAlertToggles settings={desk.data} onSaved={desk.reload} /> : desk.error && (
          <div className="cd-row-wrap">
            <p className="cd-small cd-muted" role="alert">Couldn’t load desk alert toggles.</p>
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => desk.reload()}>Retry</button>
          </div>
        )}

        <section className="cd-section cd-stack-4" aria-labelledby="push-heading">
          <h2 id="push-heading" className="cd-section-title">Push on this device</h2>
          {support.iosNeedsHomeScreen && (
            <FeedbackNote tone="amber">
              On iPhone, push alerts require adding {BRAND.name} to your Home Screen (Share → Add to Home Screen). For immediate alerts, connect Discord or Telegram below.
            </FeedbackNote>
          )}
          {!loading && data && !data.pushConfigured && (
            <p className="cd-small cd-muted">Push is not switched on for this environment yet. Discord and Telegram work now.</p>
          )}
          {support.supported && data?.pushConfigured && (
            <div className="cd-row-wrap">
              <button type="button" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy === 'push'} onClick={enablePush}>
                Turn on push for this device
              </button>
              {support.permission === 'denied' && <span className="cd-small cd-muted">Notifications are blocked for this site in your browser settings.</span>}
            </div>
          )}
          {subs.length > 0 && (
            <ul className="cd-stack-2" aria-label="Devices with push alerts">
              {subs.map((s) => (
                <li key={s.id} className="cd-connection-row">
                  <div className="cd-stack-2">
                    <strong>{s.deviceLabel || 'Browser'}</strong>
                    <span className="cd-small cd-muted">{s.service}</span>
                  </div>
                  <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={busy === s.id} onClick={() => removeDevice(s)}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cd-section cd-stack-3" aria-labelledby="cooldown-heading">
          <h2 id="cooldown-heading" className="cd-section-title">After a step-back</h2>
          <label className="cd-checkbox-row">
            <input type="checkbox" checked={Boolean(data?.cooldownEnded)} disabled={busy === 'cooldown'}
              onChange={(e) => {
                const on = e.target.checked
                run('cooldown', () => saveAlertPreferences({ cooldownEnded: on }), on ? 'You’ll get an alert when a step-back ends.' : 'Step-back alerts are off.')
              }} />
            <span>Tell me when a step-back after a loss ends</span>
          </label>
          <p className="cd-small cd-muted">Off by default. Sent to this device and every active Discord or Telegram channel. No alert if the day is locked.</p>
        </section>

        <section className="cd-section cd-stack-4" aria-labelledby="webhooks-heading">
          <h2 id="webhooks-heading" className="cd-section-title">Discord and Telegram</h2>
          {hooks.map((hook) => (
            <div key={hook.id} className="cd-stack-2 cd-connection-row">
              <div className="cd-stack-2">
                <div className="cd-row">
                  <strong>{hook.label}</strong>
                  <span className="cd-small cd-muted tabular-nums">{PROVIDER_NAMES[hook.provider]} {hook.mask}</span>
                  <StatusBadge state={hook.active ? 'On' : 'Paused'} tone={hook.active ? 'green' : 'amber'} />
                </div>
                {hook.paused && (
                  <FeedbackNote tone="amber">
                    {PROVIDER_NAMES[hook.provider]} alert paused. The webhook returned an error. Update or test it to resume alerts.
                  </FeedbackNote>
                )}
                <fieldset className="cd-row-wrap" aria-label={`Alerts sent to ${hook.label}`}>
                  {kinds.map((k) => (
                    <label key={k} className="cd-checkbox-row">
                      <input type="checkbox" checked={hook.eventKinds.includes(k)} disabled={busy === hook.id} onChange={() => toggleKind(hook, k)} />
                      <span className="cd-small">{KIND_LABELS[k] ?? k}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
              <div className="cd-row-wrap">
                <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={busy === hook.id} onClick={() => setActive(hook, !hook.active)}>
                  {hook.active ? 'Pause' : 'Resume'}
                </button>
                <button type="button" className="cd-btn cd-btn-danger cd-btn-sm" disabled={busy === hook.id} onClick={() => removeHook(hook)}>
                  Remove
                </button>
              </div>
            </div>
          ))}

          <form className="cd-stack-3" onSubmit={addWebhook} aria-label="Add a webhook">
            <label className="cd-field">
              <span className="cd-field-label">Where</span>
              <select className="cd-select" value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="discord">Discord channel webhook</option>
                <option value="telegram">Telegram bot</option>
              </select>
            </label>
            {provider === 'discord' ? (
              <label className="cd-field">
                <span className="cd-field-label">Webhook URL</span>
                <input type="url" className="cd-input" required autoComplete="off" placeholder="https://discord.com/api/webhooks/…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
                <span className="cd-field-hint">Discord → Server Settings → Integrations → Webhooks → Copy Webhook URL.</span>
              </label>
            ) : (
              <>
                <label className="cd-field">
                  <span className="cd-field-label">Bot token</span>
                  <input type="password" className="cd-input" required autoComplete="off" value={form.botToken} onChange={(e) => setForm({ ...form, botToken: e.target.value })} />
                  <span className="cd-field-hint">From @BotFather. Start a chat with your bot first so it can message you.</span>
                </label>
                <label className="cd-field">
                  <span className="cd-field-label">Chat ID</span>
                  <input type="text" className="cd-input" required inputMode="numeric" value={form.chatId} onChange={(e) => setForm({ ...form, chatId: e.target.value })} />
                </label>
              </>
            )}
            <label className="cd-field">
              <span className="cd-field-label">Name (optional)</span>
              <input type="text" className="cd-input" maxLength={80} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
            </label>
            <div>
              <button type="submit" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy === 'add'}>
                Connect {PROVIDER_NAMES[provider]}
              </button>
            </div>
          </form>
        </section>

        <section className="cd-section cd-stack-3" aria-labelledby="test-heading">
          <h2 id="test-heading" className="cd-section-title">Check it works</h2>
          <div className="cd-row-wrap">
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={busy === 'test' || (!subs.length && !hooks.length)} onClick={test}>
              Send a test ping
            </button>
            {data?.deliveryStats24h && (
              <span className="cd-small cd-muted tabular-nums">
                Last 24 h: {data.deliveryStats24h.sent} sent · {data.deliveryStats24h.failed} failed
              </span>
            )}
          </div>
        </section>
      </div>
    </SettingsLayout>
  )
}
