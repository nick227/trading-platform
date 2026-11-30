/**
 * Which educational research slots are due on the existing post-close fleet clock.
 * Other windows stay on their own existing passes and are not dispatched here.
 */
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

export function sessionWeekday(sessionDate) {
  const [year, month, day] = sessionDate.split('-').map(Number)
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
}

function weekdayCount(sessionDate) {
  const [year, month, day] = sessionDate.split('-').map(Number)
  let count = 0
  for (let cursor = 1; cursor <= day; cursor += 1) {
    const weekday = new Date(Date.UTC(year, month - 1, cursor)).getUTCDay()
    if (weekday !== 0 && weekday !== 6) count += 1
  }
  return count
}

export function researchSlotDue(slot, sessionDate) {
  if (!slot || slot.category !== 'research' || !slot.cadence) return false
  if (slot.cadence.windowEt !== 'post_close') return false
  if (slot.cadence.kind === 'every_session') return true
  if (slot.cadence.kind === 'weekly_day') return slot.cadence.weekday === sessionWeekday(sessionDate)
  if (slot.cadence.kind === 'monthly_session') return weekdayCount(sessionDate) === slot.cadence.sessionOrdinal
  return false
}

export function dueEducationalSlots(manifest, customization, sessionDate) {
  const slots = manifest && Array.isArray(manifest.slots) ? manifest.slots : []
  const disabled = new Set(
    customization && Array.isArray(customization.disabledSlotKeys) ? customization.disabledSlotKeys : []
  )
  return slots.filter(slot => !disabled.has(slot.slotKey) && researchSlotDue(slot, sessionDate))
}
