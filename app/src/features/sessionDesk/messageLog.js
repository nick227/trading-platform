import { formatCardWhen, liveStatus, morningNote, strategyTitle } from './briefing.js'
import { dayHelperLines } from './dayHelper.js'

/** Dated message cards for the session, newest first so history scrolls downward. */
export function buildMessageLog(snapshot, gates) {
  const note = morningNote(snapshot)
  const helpers = dayHelperLines(snapshot, gates)
  const cards = []

  for (const line of [...helpers].reverse()) {
    cards.push({
      id: line.id,
      kind: 'Session Update',
      title: strategyTitle(snapshot.context.activePlaybookId),
      when: formatCardWhen(line.at, snapshot.sessionDate),
      paragraphs: [line.text]
    })
  }

  const status = liveStatus(snapshot)
  if (
    status
    && snapshot.lifecycleState !== 'PRE_MARKET_LOCK'
    && !helpers.some(line => line.text === status)
    && !note.paragraphs.some(paragraph => paragraph.includes(status))
  ) {
    cards.push({
      id: 'status-now',
      kind: 'Session Update',
      title: strategyTitle(snapshot.context.activePlaybookId),
      when: formatCardWhen(snapshot.chart?.bars?.find(bar => bar.isBarUnderReview)?.timestamp, snapshot.sessionDate),
      paragraphs: [status]
    })
  }

  cards.push({
    id: 'morning-plan',
    kind: 'Morning Plan',
    title: note.title,
    when: formatCardWhen(null, snapshot.sessionDate),
    paragraphs: note.paragraphs,
    sources: note.sources,
    rules: note.rules,
    footer: note.provenance
  })

  return cards
}
