import { useCallback, useEffect, useRef, useState } from 'react'
import { BRAND } from '../config/brand.js'
import { get } from '../api/client.js'
import { playAlertSound, unlockDeskAudio } from './utils/deskAudio.js'

const POLL_MS = 5_000 // while the market is open (alerts only fire then); the same cadence as the day's prices
const INITIAL_LOOKBACK_MS = 60_000
const MAX_HISTORY = 20
const LOUD = new Set(['trigger', 'stop', 'goal'])
const WARNING_KINDS = new Set(['stale_feed', 'close_out', 'close_out_warning'])

function severityForAlertKind(kind) {
  if (kind === 'stop') return 'urgent'
  if (WARNING_KINDS.has(kind)) return 'warning'
  return 'info'
}

/** Resume or create Web Audio context on user gesture so chimes aren't silently blocked. */
export function unlockAudio() {
  return unlockDeskAudio()
}

/** Synthesized Web Audio chime (zero .mp3 assets), delegated to deskAudio.js. */
export function chime(kind) {
  return playAlertSound(severityForAlertKind(kind))
}

/** Ask once, from a click (browsers require a user gesture). */
export function askNotificationPermission() {
  if (!window.Notification || window.Notification.permission !== 'default') return
  window.Notification.requestPermission().catch(() => {})
}

function notify(alert, onClickAlert) {
  if (!window.Notification || window.Notification.permission !== 'granted') return
  try {
    const n = new window.Notification(BRAND.name, { body: alert.sentence, tag: alert.id })
    if (onClickAlert) {
      n.onclick = () => {
        try { window.focus?.() } catch { /* ignore */ }
        try { n.close?.() } catch { /* ignore */ }
        onClickAlert(alert)
      }
    }
  } catch { /* ignore */ }
}

/**
 * Polls /v2/alerts. Worker alerts (not the user's own start/pause/skip log) become toasts, a chime and a
 * browser notification. `onAlert` lets the app refresh the day when something fires.
 *
 * `live`: the market is open. Worker alerts only fire then, so a closed market reads once and stops. While open it
 * keeps polling in a hidden tab too: that is when a browser notification matters most.
 */
export function useAlerts({ enabled = true, live = true, onAlert, onClickAlert = null, sound = true, notifications = true } = {}) {
  const [toasts, setToasts] = useState([])
  const [history, setHistory] = useState([])
  const [unread, setUnread] = useState(0)
  const [alertsError, setAlertsError] = useState(null)
  const since = useRef(null)
  const tickRef = useRef(null)
  const onAlertRef = useRef(onAlert)
  onAlertRef.current = onAlert
  const onClickAlertRef = useRef(onClickAlert)
  onClickAlertRef.current = onClickAlert
  const prefs = useRef({ sound, notifications })
  useEffect(() => { prefs.current = { sound, notifications } }, [sound, notifications])

  useEffect(() => {
    const onGesture = () => { unlockAudio() }
    window.addEventListener('pointerdown', onGesture, { once: true })
    window.addEventListener('keydown', onGesture, { once: true })
    return () => {
      window.removeEventListener('pointerdown', onGesture)
      window.removeEventListener('keydown', onGesture)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return undefined
    let stop = false
    let inFlight = false
    const tick = async () => {
      if (inFlight) return // a slow reply never stacks a second request behind it
      inFlight = true
      try {
        const res = await get('/v2/alerts', since.current ? { since: since.current } : { since: new Date(Date.now() - INITIAL_LOOKBACK_MS).toISOString() })
        if (stop) return
        setAlertsError(null)
        const fresh = (res.alerts ?? []).filter((a) => a.feed !== 'user')
        since.current = res.alerts?.length ? res.alerts[res.alerts.length - 1].firedAt : (since.current ?? res.now)
        if (fresh.length) {
          setToasts((t) => {
            const seen = new Set()
            return [...t, ...fresh].filter((a) => {
              if (!a?.id || seen.has(a.id)) return false
              seen.add(a.id)
              return true
            }).slice(-4)
          })
          setHistory((h) => {
            const seen = new Set()
            return [...[...fresh].reverse(), ...h].filter((a) => {
              if (!a?.id || seen.has(a.id)) return false
              seen.add(a.id)
              return true
            }).slice(0, MAX_HISTORY)
          })
          setUnread((u) => u + fresh.length)
          fresh.forEach((a) => { if (prefs.current.sound) chime(a.kind); if (prefs.current.notifications) notify(a, onClickAlertRef.current) })
          onAlertRef.current?.(fresh)
        }
      } catch (err) {
        if (!stop) setAlertsError(err?.message || 'Alerts offline')
      } finally {
        inFlight = false
      }
    }
    // One read when the poller starts. The interval lives in its own effect, so `live` flipping (the day's first
    // load turns the optimistic "market open" into the real value) never causes a second immediate read.
    tickRef.current = tick
    tick()
    return () => { stop = true; tickRef.current = null }
  }, [enabled])

  const wasLive = useRef(live)
  useEffect(() => {
    const opened = live && !wasLive.current // the market just opened: read now rather than in POLL_MS
    wasLive.current = live
    if (!enabled || !live) return undefined
    if (opened) tickRef.current?.()
    const t = setInterval(() => tickRef.current?.(), POLL_MS)
    return () => clearInterval(t)
  }, [enabled, live])

  const dismiss = useCallback((id) => setToasts((t) => t.filter((a) => a.id !== id)), [])
  const clearUnread = useCallback(() => setUnread(0), [])
  return { toasts, dismiss, alertsError, history, unread, clearUnread }
}

export function AlertToasts({ toasts, onDismiss }) {
  const loud = toasts.filter((a) => LOUD.has(a.kind))
  const quiet = toasts.filter((a) => !LOUD.has(a.kind))
  const renderToast = (a, role) => (
    <div key={a.id} className={`toast toast-${a.kind}`} role={role}>
      <span>{a.sentence}</span>
      {a.ticket && <CopyButton text={a.ticket} label="Copy order" />}
      <button type="button" className="close" aria-label="Dismiss" onClick={() => onDismiss(a.id)}>×</button>
    </div>
  )
  return (
    <div className="toasts">
      <div className="toasts-group" aria-live="assertive" aria-atomic="false">
        {loud.map((a) => renderToast(a, 'alert'))}
      </div>
      <div className="toasts-group" aria-live="polite" aria-atomic="false">
        {quiet.map((a) => renderToast(a, 'status'))}
      </div>
    </div>
  )
}

/** Copies text (an order ticket) and reports success or honest failure. */
export function CopyButton({ text, label = 'Copy', className = 'btn outline small' }) {
  const [status, setStatus] = useState('idle') // idle | copied | failed
  const timerRef = useRef(null)
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])
  const copy = async () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(text)
      setStatus('copied')
      timerRef.current = setTimeout(() => setStatus('idle'), 2000)
    } catch {
      setStatus('failed')
      timerRef.current = setTimeout(() => setStatus('idle'), 3500)
    }
  }
  const textLabel = status === 'copied' ? 'Copied ✓' : status === 'failed' ? 'Copy failed — select text' : label
  return (
    <button type="button" className={className} onClick={copy}>
      {textLabel}
    </button>
  )
}
