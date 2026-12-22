import { useCallback, useEffect, useRef, useState } from 'react'
import { BRAND } from '../config/brand.js'
import { get } from '../api/client.js'

const POLL_MS = 2_000
const INITIAL_LOOKBACK_MS = 60_000
const MAX_HISTORY = 20
const LOUD = new Set(['trigger', 'stop', 'goal'])

/** Resume or create Web Audio context on user gesture so chimes aren't silently blocked. */
export function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return null
    const ctx = chime.ctx ?? (chime.ctx = new Ctx())
    if (ctx.state === 'suspended') ctx.resume?.().catch?.(() => {})
    return ctx
  } catch { return null }
}

/** Short two-tone chime with Web Audio (no asset). Louder kinds get the higher tone. */
export function chime(kind) {
  try {
    const ctx = unlockAudio()
    if (!ctx) return
    const tones = LOUD.has(kind) ? [880, 1320] : [660]
    tones.forEach((hz, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = hz; o.connect(g); g.connect(ctx.destination)
      const t = ctx.currentTime + i * 0.16
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
      o.start(t); o.stop(t + 0.15)
    })
  } catch { /* sound is best-effort */ }
}

/** Ask once, from a click (browsers require a user gesture). */
export function askNotificationPermission() {
  if (!window.Notification || window.Notification.permission !== 'default') return
  window.Notification.requestPermission().catch(() => {})
}

function notify(alert) {
  if (!window.Notification || window.Notification.permission !== 'granted') return
  try { new window.Notification(BRAND.name, { body: alert.sentence, tag: alert.id }) } catch { /* ignore */ }
}

/**
 * Polls /v2/alerts. Worker alerts (not the user's own start/pause/skip log) become toasts, a chime and a
 * browser notification. `onAlert` lets the app refresh the day when something fires.
 */
export function useAlerts({ enabled = true, onAlert, sound = true, notifications = true } = {}) {
  const [toasts, setToasts] = useState([])
  const [history, setHistory] = useState([])
  const [unread, setUnread] = useState(0)
  const [alertsError, setAlertsError] = useState(null)
  const since = useRef(null)
  const onAlertRef = useRef(onAlert)
  onAlertRef.current = onAlert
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
    const tick = async () => {
      try {
        const res = await get('/v2/alerts', since.current ? { since: since.current } : { since: new Date(Date.now() - INITIAL_LOOKBACK_MS).toISOString() })
        if (stop) return
        setAlertsError(null)
        const fresh = (res.alerts ?? []).filter((a) => a.feed !== 'user')
        since.current = res.alerts?.length ? res.alerts[res.alerts.length - 1].firedAt : (since.current ?? res.now)
        if (fresh.length) {
          setToasts((t) => [...t, ...fresh].slice(-4))
          setHistory((h) => {
            const seen = new Set()
            return [...[...fresh].reverse(), ...h].filter((a) => {
              if (!a?.id || seen.has(a.id)) return false
              seen.add(a.id)
              return true
            }).slice(0, MAX_HISTORY)
          })
          setUnread((u) => u + fresh.length)
          fresh.forEach((a) => { if (prefs.current.sound) chime(a.kind); if (prefs.current.notifications) notify(a) })
          onAlertRef.current?.(fresh)
        }
      } catch (err) {
        if (!stop) setAlertsError(err?.message || 'Alerts offline')
      }
    }
    tick()
    const t = setInterval(tick, POLL_MS)
    return () => { stop = true; clearInterval(t) }
  }, [enabled])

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
