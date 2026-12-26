// Plain-language copy for the Trade screen (Morning Plan): the reliability label and what Add to schedule does. No React.
import { ctTime, longDate } from './format.js'

/** The reliability label for a setup's evidence; never stronger than the verdict. Null for a personal trade. */
export function reliabilityOf(plan) {
  const ev = plan?.evidence
  if (!plan?.setupId) return null
  if (ev?.verdict === 'validated' || ev?.validated === true || ev?.backtest?.validated === true) return { key: 'supported', text: 'Tested · supported' }
  if (ev?.verdict === 'no_proven_edge' || ev?.validated === false || ev?.backtest?.validated === false) return { key: 'practice', text: 'Practice · no proven edge' }
  return { key: 'untested', text: 'Untested' }
}

/** What Add to schedule does, in one sentence: when we start watching and that nothing is bought for you. */
export function addedText(prediction, day, alertable, isFuture) {
  if (!alertable) return 'Adding it puts it on your schedule. This price moves during the day, so we can’t alert you; check it on the chart.'
  const when = `${isFuture ? `on ${longDate(day.session)}, ` : ''}from ${ctTime(prediction.windowStartAt)}`
  return `Adding it puts it on your schedule. We watch ${prediction.symbol} ${when} and alert you when the condition is met. Nothing is bought for you.`
}
