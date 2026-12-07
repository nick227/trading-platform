import { formatCardWhen, liveStatus, morningNote } from './briefing.js'
import { dayHelperLines } from './dayHelper.js'
import { nextActionLine } from './nextAction.js'

/** Morning Plan first, then dated Session Update cards underneath (oldest → newest). */
export function buildMessageLog(snapshot, gates, playbookId = snapshot.context.activePlaybookId) {
  const note = morningNote(snapshot, playbookId)
  const helpers = dayHelperLines(snapshot, gates)
  const cards = [
    {
      id: 'morning-plan',
      kind: 'Morning Plan',
      title: note.title,
      playbook: note.playbook,
      when: formatCardWhen(null, snapshot.sessionDate),
      paragraphs: note.paragraphs,
      nextAction: nextActionLine(snapshot, playbookId),
      rules: note.rules
    }
  ]

  for (const line of helpers) {
    cards.push({
      id: line.id,
      kind: 'Session Update',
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
      kind: 'Session Update',
      when: formatCardWhen(snapshot.chart?.bars?.find(bar => bar.isBarUnderReview)?.timestamp, snapshot.sessionDate),
      paragraphs: [status]
    })
  }

  return cards
}
