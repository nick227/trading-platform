/**
 * Pure Web Audio API + haptics helper for CadenceDesk alerts (zero .mp3 assets).
 * Unlocks AudioContext on first user pointer/key interaction and persists mute state.
 */

export const SOUND_MUTED_KEY = 'cadencedesk:soundMuted'

const TONE_PROFILES = Object.freeze({
  urgent: Object.freeze({
    notes: Object.freeze([
      Object.freeze({ hz: 880, offset: 0, duration: 0.11, peakGain: 0.22, type: 'triangle' }),
      Object.freeze({ hz: 660, offset: 0.13, duration: 0.13, peakGain: 0.22, type: 'triangle' }),
    ]),
    haptic: Object.freeze([60, 40, 60]),
  }),
  warning: Object.freeze({
    notes: Object.freeze([
      Object.freeze({ hz: 620, offset: 0, duration: 0.16, peakGain: 0.18, type: 'triangle' }),
    ]),
    haptic: Object.freeze([35]),
  }),
  info: Object.freeze({
    notes: Object.freeze([
      Object.freeze({ hz: 520, offset: 0, duration: 0.18, peakGain: 0.12, type: 'sine' }),
    ]),
    haptic: null,
  }),
})

let cachedCtx = null
let unlockCleanup = null
let storageListenerBound = false
const muteListeners = new Set()

function normalizeSeverity(severity) {
  if (severity === 'urgent' || severity === 'warning' || severity === 'info') return severity
  return 'info'
}

function getStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

function notifyMuteListeners(muted) {
  muteListeners.forEach((fn) => {
    try { fn(muted) } catch { /* ignore listener errors */ }
  })
}

function handleStorageEvent(event) {
  if (event?.key === SOUND_MUTED_KEY || event?.key === null) {
    notifyMuteListeners(isSoundMuted())
  }
}

/** Reads persisted mute preference; defaults to false (unmuted) if unavailable. */
export function isSoundMuted() {
  const storage = getStorage()
  if (!storage) return false
  try {
    return storage.getItem(SOUND_MUTED_KEY) === 'true'
  } catch {
    return false
  }
}

/** Persists mute preference to localStorage and notifies subscribers. */
export function setSoundMuted(muted) {
  const next = Boolean(muted)
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(SOUND_MUTED_KEY, next ? 'true' : 'false')
    } catch { /* storage unavailable or quota exceeded */ }
  }
  notifyMuteListeners(next)
  return next
}

/** Flips mute preference, persists it, and returns the new boolean value. */
export function toggleSoundMuted() {
  return setSoundMuted(!isSoundMuted())
}

/** Subscribes to local and cross-tab mute preference changes. Returns unsubscribe fn. */
export function subscribeSoundMuted(listener) {
  if (typeof listener !== 'function') return () => {}
  muteListeners.add(listener)
  if (!storageListenerBound && typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', handleStorageEvent)
    storageListenerBound = true
  }
  return () => {
    muteListeners.delete(listener)
    if (muteListeners.size === 0 && storageListenerBound && typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('storage', handleStorageEvent)
      storageListenerBound = false
    }
  }
}

/** Lazily creates or resumes the shared Web Audio AudioContext. */
export function unlockDeskAudio() {
  try {
    if (typeof window === 'undefined') return null
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return null
    if (!cachedCtx || cachedCtx.state === 'closed') {
      cachedCtx = new Ctx()
    }
    if (cachedCtx.state === 'suspended') {
      cachedCtx.resume?.().catch?.(() => {})
    }
    return cachedCtx
  } catch {
    return null
  }
}

/**
 * Registers one-time pointerdown/keydown listeners to unlock AudioContext on first gesture.
 * Idempotent: repeated calls return the existing cleanup function.
 */
export function initDeskAudioUnlock() {
  if (typeof window === 'undefined' || !window.addEventListener) return () => {}
  if (unlockCleanup) return unlockCleanup
  const onGesture = () => {
    unlockDeskAudio()
  }
  window.addEventListener('pointerdown', onGesture, { once: true })
  window.addEventListener('keydown', onGesture, { once: true })
  unlockCleanup = () => {
    window.removeEventListener('pointerdown', onGesture)
    window.removeEventListener('keydown', onGesture)
    unlockCleanup = null
  }
  return unlockCleanup
}

/**
 * Plays synthesized Web Audio tone + optional haptic vibration for a notification severity.
 * Respects persisted mute state unless `{ force: true }` is passed (e.g. explicit test chime).
 */
export function playAlertSound(severity = 'info', { force = false } = {}) {
  const level = normalizeSeverity(severity)
  if (!force && isSoundMuted()) {
    return { played: false, vibrated: false, severity: level, reason: 'muted' }
  }

  const profile = TONE_PROFILES[level]
  let played = false
  let vibrated = false

  try {
    const ctx = unlockDeskAudio()
    if (ctx) {
      const baseTime = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0
      for (const note of profile.notes) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        const start = baseTime + note.offset
        const end = start + note.duration
        osc.type = note.type
        if (osc.frequency && typeof osc.frequency.setValueAtTime === 'function') {
          osc.frequency.setValueAtTime(note.hz, start)
        } else if (osc.frequency) {
          osc.frequency.value = note.hz
        }
        osc.connect(gain)
        gain.connect(ctx.destination)
        if (gain.gain) {
          gain.gain.setValueAtTime?.(0.0001, start)
          gain.gain.exponentialRampToValueAtTime?.(note.peakGain, start + 0.015)
          gain.gain.exponentialRampToValueAtTime?.(0.0001, Math.max(start + 0.02, end - 0.01))
        }
        osc.start(start)
        osc.stop(end)
      }
      played = true
    }
  } catch {
    played = false
  }

  if (profile.haptic && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      vibrated = Boolean(navigator.vibrate([...profile.haptic]))
    } catch {
      vibrated = false
    }
  }

  return { played, vibrated, severity: level }
}

/** Test helper: resets cached AudioContext, unlock listeners, and mute subscribers. */
export function __resetDeskAudioForTests() {
  if (unlockCleanup) unlockCleanup()
  cachedCtx = null
  muteListeners.clear()
  if (storageListenerBound && typeof window !== 'undefined' && window.removeEventListener) {
    window.removeEventListener('storage', handleStorageEvent)
    storageListenerBound = false
  }
}
