/**
 * The weekday clock for simulated AI bots.
 * 9:50 a.m. ET settles orders already accepted.
 * Research runs at 6:30 p.m. ET, after the daily bars exist, and retries at 8:30 p.m. ET.
 */
export const AI_FLEET_CLOCK = Object.freeze({
  timezone: 'America/New_York',
  open: Object.freeze({ hour: 9, minute: 50, cron: '50 9 * * 1-5', label: '9:50 a.m. ET' }),
  close: Object.freeze({ hour: 18, minute: 30, cron: '30 18 * * 1-5', label: '6:30 p.m. ET' }),
  retry: Object.freeze({ hour: 20, minute: 30, cron: '30 20 * * 1-5', label: '8:30 p.m. ET' })
})

export function researchClockOff(env = process.env) {
  return env?.ENABLE_AI_SCHEDULER === 'false'
}

export function nextOpenLabel() {
  return AI_FLEET_CLOCK.open.label
}

export function nextResearchLabel() {
  return AI_FLEET_CLOCK.close.label
}

export function nextResearchCycleSentence(env = process.env) {
  if (researchClockOff(env)) return 'The research clock is off, so the next research cycle is not scheduled.'
  return `The next research cycle is ${nextResearchLabel()}, after the close on a weekday, with a later retry at ${AI_FLEET_CLOCK.retry.label}.`
}
