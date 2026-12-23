// Pure drag-and-drop geometry and DST-safe session timestamp helpers for Phase 2 timeline scheduling.
export const SNAP_MIN = 15
export const DRAG_MIME = 'application/x-cadencedesk-drag'

/** Snap a minute offset to the nearest `step` (default 15 minutes). */
export function snapMinutes(min, step = SNAP_MIN) {
  if (!Number.isFinite(min)) return 0
  return Math.round(min / step) * step
}

/**
 * Clamp a dragged window so it stays inside the regular trading session (never past close-out),
 * keeps a valid duration, and optionally avoids ending before `minEndMin` on today's session.
 */
export function clampDragWindow({
  startMin,
  durationMin = 60,
  sessionStartMin = 510,
  closeOutMin = 895,
  minEndMin = null,
  step = SNAP_MIN,
} = {}) {
  const maxDuration = Math.max(15, closeOutMin - sessionStartMin)
  const duration = Math.max(15, Math.min(maxDuration, Math.round(durationMin || 60)))
  const earliest = minEndMin != null
    ? Math.max(sessionStartMin, Math.ceil((minEndMin - duration) / step) * step)
    : sessionStartMin
  const latest = Math.max(earliest, closeOutMin - duration)
  const snapped = snapMinutes(startMin, step)
  const start = Math.max(earliest, Math.min(latest, snapped))
  const end = Math.min(closeOutMin, start + duration)
  return { start, end }
}

/** Format a minute duration cleanly (e.g. 15m, 1h, 1h 30m). */
export function formatDurationShort(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h > 0 && m > 0) return `${h}h ${m}m`
  if (h > 0) return `${h}h`
  return `${m}m`
}

/**
 * Clamp a resized trade window edge ('start' or 'end') inside the session open and close-out,
 * preserving at least `minDurationMin` (default 15m) and avoiding ending before `minEndMin` today.
 */
export function clampResizeWindow({
  edge = 'end',
  targetMin,
  origStart,
  origEnd,
  sessionStartMin = 510,
  closeOutMin = 895,
  minEndMin = null,
  minDurationMin = SNAP_MIN,
  step = SNAP_MIN,
} = {}) {
  const snapped = snapMinutes(targetMin, step)
  if (edge === 'start') {
    const maxStart = Math.max(sessionStartMin, origEnd - minDurationMin)
    const start = Math.max(sessionStartMin, Math.min(maxStart, snapped))
    return { start, end: origEnd }
  }
  const minEnd = Math.max(origStart + minDurationMin, minEndMin != null ? Math.ceil(minEndMin / step) * step : 0)
  const clampedMinEnd = Math.min(closeOutMin, minEnd)
  const end = Math.max(clampedMinEnd, Math.min(closeOutMin, snapped))
  return { start: origStart, end }
}

/** Convert a pointer Y coordinate relative to the lane container into CT minutes. */
export function yToCtMinutes({ clientY, containerTop, ppm, gridStartMin }) {
  if (!Number.isFinite(ppm) || ppm <= 0) return gridStartMin
  return gridStartMin + (clientY - containerTop) / ppm
}

/** Anchor for 9:30 AM ET (8:30 AM CT = 510 min) on a YYYY-MM-DD session, DST-safe. */
function sessionOpenIso(session, day = null) {
  if (day?.session === session && day?.calendar?.openAt) return day.calendar.openAt
  const est = new Date(`${session}T14:30:00.000Z`)
  const edt = new Date(`${session}T13:30:00.000Z`)
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  return fmt.format(edt) === '09:30' ? edt.toISOString() : est.toISOString()
}

/**
 * Convert a CT minute offset (510 = 8:30 AM CT = 9:30 AM ET session open) on `session`
 * (YYYY-MM-DD) to an ISO UTC timestamp string, DST-safe.
 */
export function ctMinutesToSessionIso(session, ctMin, day = null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(session ?? '') || !Number.isFinite(ctMin)) return null
  const openIso = sessionOpenIso(session, day)
  return new Date(Date.parse(openIso) + (ctMin - 510) * 60_000).toISOString()
}
