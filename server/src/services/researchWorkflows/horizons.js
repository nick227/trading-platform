/**
 * Research horizons, separated from evaluation frequency. An outlook *covers* a horizon (the next
 * week, month, quarter or year) and is *revisited* on its own cadence: a monthly outlook is
 * re-examined every two weeks, an annual one every quarter. Each personality keeps only the
 * horizons its methodology works on, with its own focus for each.
 */
export const HORIZONS = Object.freeze({
  weekly: Object.freeze({ label: 'Week ahead', coversDays: 7, sessions: 5, revisitDays: 7 }),
  monthly: Object.freeze({ label: 'Month ahead', coversDays: 30, sessions: 21, revisitDays: 14 }),
  quarterly: Object.freeze({ label: 'Quarter ahead', coversDays: 91, sessions: 63, revisitDays: 30 }),
  annual: Object.freeze({ label: 'Year ahead', coversDays: 365, sessions: 252, revisitDays: 91 })
})
export const HORIZON_KEYS = Object.freeze(Object.keys(HORIZONS))

/** What each personality's outlook on each horizon is about: its methodology applied to that span. */
export const OUTLOOK_FOCUS = Object.freeze({
  evelyn: {
    monthly: 'Whether the index trend holds across 1-, 3- and 6-month windows, and the core equity share that justifies.',
    quarterly: 'Which blue-chip leaders keep leading, and the trend condition that would cut core exposure.',
    annual: 'The core allocation for the year and the trend regime it assumes.'
  },
  marcus: {
    monthly: 'The consensus view most exposed to being wrong this month, and the evidence against it.',
    quarterly: 'Which of the other agents\' theses rest on the weakest evidence, and what would expose them.'
  },
  julian: {
    monthly: 'Which forward tests resolve this month and what a pass or fail would change.',
    quarterly: 'Which research ideas deserve a forward test next, given what Alpha Engine has already rejected.'
  },
  claire: {
    weekly: 'Which names on the list are near a disciplined entry level, and which are not.',
    monthly: 'Valuation and entry discipline across the watch list: what is cheap enough, and why.'
  },
  adrian: {
    weekly: 'Exit levels for current names from their typical move size, and any stop near being hit.',
    monthly: 'Whether exit rules are working: how many exits were planned versus forced.'
  },
  maya: {
    weekly: 'The catalysts this week (earnings, macro releases) and the measurable expectation for each.',
    quarterly: 'The earnings season ahead: which reports matter most and what each must show.'
  },
  victor: {
    monthly: 'The macro regime (rates, volatility, breadth) and what would shift it this month.',
    quarterly: 'Policy path and macro releases for the quarter, and which regime they favor.',
    annual: 'The macro regime for the year: the base case, the main risk, and its signposts.'
  },
  eleanor: {
    quarterly: 'What this quarter\'s filings show about business quality: margins, cash flow, guidance language.',
    annual: 'Which companies\' fundamentals are improving or deteriorating over the fiscal year, from filings.'
  }
})

export const horizonsFor = (handle, focus = OUTLOOK_FOCUS[handle]) => Object.keys(focus ?? {})

function addDays(session, days) {
  const d = new Date(`${session}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The horizons whose outlook is missing, past its revisit date, or past the period it covers. */
export function dueHorizons(handle, outlooks, session, focus = OUTLOOK_FOCUS[handle]) {
  return horizonsFor(handle, focus).filter(h => {
    const last = latestOutlook(outlooks, h)
    if (!last) return true
    const covers = last.body?.coversThrough ?? addDays(last.openedSession, HORIZONS[h].coversDays)
    return covers < session || addDays(last.openedSession, HORIZONS[h].revisitDays) <= session
  })
}

export function latestOutlook(outlooks, horizon) {
  return outlooks.filter(o => (o.body?.horizon ?? null) === horizon)
    .sort((a, b) => b.openedSession.localeCompare(a.openedSession) || new Date(b.createdAt) - new Date(a.createdAt))[0] ?? null
}

export const coversThrough = (session, horizon) => addDays(session, HORIZONS[horizon].coversDays)
