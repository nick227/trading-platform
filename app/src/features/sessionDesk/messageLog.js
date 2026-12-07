import { formatCardWhen, liveStatus, morningNote } from './briefing.js'
import { dayHelperLines } from './dayHelper.js'
import { nextActionLine } from './nextAction.js'

/** Plan card first, then dated updates underneath (oldest → newest). */
export function buildMessageLog(
  snapshot,
  gates,
  playbookId = snapshot.context.activePlaybookId,
  { riskBudgetUsd = null, skipped = [] } = {}
) {
  const note = morningNote(snapshot, playbookId, riskBudgetUsd)
  const helpers = dayHelperLines(snapshot, gates, skipped)
  const cards = [
    {
      id: 'morning-plan',
      title: note.title,
      when: formatCardWhen(null, snapshot.sessionDate),
      paragraphs: note.paragraphs,
      status: nextActionLine(snapshot, playbookId),
      rules: note.rules
    }
  ]

  for (const line of helpers) {
    cards.push({
      id: line.id,
      when: formatCardWhen(line.at, snapshot.sessionDate),
      paragraphs: [line.text]
    })
  }

  const status = liveStatus(snapshot)
  if (
    status
    && snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
    && !helpers.some(line => line.text === status)
  ) {
    cards.push({
      id: 'status-now',
      when: formatCardWhen(snapshot.chart?.bars?.find(bar => bar.isBarUnderReview)?.timestamp, snapshot.sessionDate),
      paragraphs: [status]
    })
  }

  return cards
}
