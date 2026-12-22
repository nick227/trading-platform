// Pure linear geometry helpers for the regular US equity session (09:30–16:00 ET = 390 minutes).
export const SESSION_MINUTES = 390
export const TRACK_START_X = 30
export const TRACK_WIDTH = 420
export const TRACK_END_X = TRACK_START_X + TRACK_WIDTH

export function xForMinute(minsFromOpen) {
  return TRACK_START_X + (minsFromOpen / SESSION_MINUTES) * TRACK_WIDTH
}

export const MAJOR_TICKS = Object.freeze([
  { label: '09:30', mins: 0 },
  { label: '11:00', mins: 90 },
  { label: '12:30', mins: 180 },
  { label: '14:00', mins: 270 },
  { label: '16:00', mins: 390 },
])

// True 30-minute minor ticks excluding major labeled ticks.
export const MINOR_TICK_MINUTES = Object.freeze([30, 60, 120, 150, 210, 240, 300, 330, 360])

export const CLOSE_OUT_MINUTE = 385 // 15:55 ET (5 minutes before close)
export const ACTIVE_WINDOW_MINUTE = 60 // 10:30 ET center
export const SIT_OUT_START_MINUTE = 150 // 12:00 ET
export const SIT_OUT_END_MINUTE = 240 // 13:30 ET
