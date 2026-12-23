import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  SOUND_MUTED_KEY,
  isSoundMuted,
  setSoundMuted,
  toggleSoundMuted,
  subscribeSoundMuted,
  unlockDeskAudio,
  initDeskAudioUnlock,
  playAlertSound,
  __resetDeskAudioForTests,
} from './deskAudio.js'

function installMockAudioContext(initialState = 'suspended') {
  const oscillators = []
  const resume = vi.fn(async function () {
    this.state = 'running'
  })

  class MockAudioContext {
    constructor() {
      this.state = initialState
      this.currentTime = 1.0
      this.destination = { kind: 'dest' }
      this.resume = resume
      MockAudioContext.instances.push(this)
    }

    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: {
          value: 0,
          setValueAtTime: vi.fn((hz) => {
            osc.frequency.value = hz
          }),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      }
      oscillators.push(osc)
      return osc
    }

    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }
    }
  }
  MockAudioContext.instances = []

  window.AudioContext = MockAudioContext
  return { MockAudioContext, oscillators, resume }
}

describe('deskAudio', () => {
  let originalAudioContext
  let originalVibrate

  beforeEach(() => {
    originalAudioContext = window.AudioContext
    originalVibrate = navigator.vibrate
    window.localStorage.clear()
    __resetDeskAudioForTests()
  })

  afterEach(() => {
    __resetDeskAudioForTests()
    window.AudioContext = originalAudioContext
    Object.defineProperty(navigator, 'vibrate', { value: originalVibrate, configurable: true, writable: true })
    vi.restoreAllMocks()
  })

  it('unlocks AudioContext on first pointerdown or keydown gesture', () => {
    const { MockAudioContext, resume } = installMockAudioContext('suspended')
    const cleanup = initDeskAudioUnlock()

    window.dispatchEvent(new Event('pointerdown'))
    expect(MockAudioContext.instances).toHaveLength(1)
    expect(resume).toHaveBeenCalledTimes(1)

    // Subsequent gestures do not construct another AudioContext.
    window.dispatchEvent(new Event('keydown'))
    expect(MockAudioContext.instances).toHaveLength(1)
    cleanup()

    // Reset and verify keydown alone also unlocks.
    __resetDeskAudioForTests()
    const second = installMockAudioContext('suspended')
    const cleanup2 = initDeskAudioUnlock()
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'a' }))
    expect(second.MockAudioContext.instances).toHaveLength(1)
    expect(second.resume).toHaveBeenCalledTimes(1)
    cleanup2()
  })

  it('synthesizes distinct tones and haptics for urgent, warning, and info', () => {
    const { oscillators } = installMockAudioContext('running')
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true })

    // urgent: double-beep 880 Hz -> 660 Hz + [60, 40, 60]
    const rUrgent = playAlertSound('urgent')
    expect(rUrgent).toMatchObject({ played: true, vibrated: true, severity: 'urgent' })
    expect(oscillators).toHaveLength(2)
    expect(oscillators[0].frequency.value).toBe(880)
    expect(oscillators[1].frequency.value).toBe(660)
    expect(vibrate).toHaveBeenCalledWith([60, 40, 60])

    oscillators.length = 0
    vibrate.mockClear()

    // warning: single tone 620 Hz + [35]
    const rWarn = playAlertSound('warning')
    expect(rWarn).toMatchObject({ played: true, vibrated: true, severity: 'warning' })
    expect(oscillators).toHaveLength(1)
    expect(oscillators[0].frequency.value).toBe(620)
    expect(vibrate).toHaveBeenCalledWith([35])

    oscillators.length = 0
    vibrate.mockClear()

    // info: soft single chime 520 Hz, NO haptic
    const rInfo = playAlertSound('info')
    expect(rInfo).toMatchObject({ played: true, vibrated: false, severity: 'info' })
    expect(oscillators).toHaveLength(1)
    expect(oscillators[0].frequency.value).toBe(520)
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('persists mute state in localStorage (cadencedesk:soundMuted) and suppresses audio + haptics', () => {
    const { oscillators } = installMockAudioContext('running')
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true })

    const listener = vi.fn()
    const unsubscribe = subscribeSoundMuted(listener)

    expect(isSoundMuted()).toBe(false)
    expect(toggleSoundMuted()).toBe(true)
    expect(window.localStorage.getItem(SOUND_MUTED_KEY)).toBe('true')
    expect(isSoundMuted()).toBe(true)
    expect(listener).toHaveBeenLastCalledWith(true)

    const mutedResult = playAlertSound('urgent')
    expect(mutedResult).toMatchObject({ played: false, vibrated: false, reason: 'muted' })
    expect(oscillators).toHaveLength(0)
    expect(vibrate).not.toHaveBeenCalled()

    // force: true allows explicit "Test chime" button to play even while muted.
    const forcedResult = playAlertSound('info', { force: true })
    expect(forcedResult).toMatchObject({ played: true, severity: 'info' })
    expect(oscillators).toHaveLength(1)

    setSoundMuted(false)
    expect(window.localStorage.getItem(SOUND_MUTED_KEY)).toBe('false')
    expect(listener).toHaveBeenLastCalledWith(false)
    unsubscribe()
  })

  it('gracefully degrades when AudioContext and navigator.vibrate are absent', () => {
    delete window.AudioContext
    Object.defineProperty(navigator, 'vibrate', { value: undefined, configurable: true, writable: true })

    expect(unlockDeskAudio()).toBeNull()
    expect(playAlertSound('urgent')).toMatchObject({ played: false, vibrated: false, severity: 'urgent' })
  })
})
