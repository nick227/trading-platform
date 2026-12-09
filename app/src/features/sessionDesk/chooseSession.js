function matchesPack(slug, query) {
  return slug === query || slug.startsWith(`${query}_`)
}

/**
 * Resolve which stored session (if any) to display for the selected date/session/pack.
 * Never auto-creates a new practice session on Dashboard load or date browsing.
 */
export function chooseSession(boot, {
  dateQuery = null,
  sessionIdQuery = null,
  packQuery = null,
  symbol = null
} = {}) {
  const sessions = boot?.sessions ?? []
  const packs = boot?.packs ?? []

  if (sessionIdQuery) {
    const match = sessions.find(item => item.id === sessionIdQuery)
    if (!match) return { error: 'That session is not on file.' }
    return { sessionId: match.id }
  }

  if (packQuery) {
    const pack = packs.find(item => matchesPack(item.slug, packQuery))
    if (!pack) return { error: 'That session is not on file.' }
    const pool = sessions.filter(item => item.packSlug === pack.slug)
    const open = pool.find(item => item.lifecycleState !== 'AUDITED')
    if (open) return { sessionId: open.id }
    if (pool[0]) return { sessionId: pool[0].id }
    return { sessionId: null, availablePack: pack }
  }

  if (dateQuery) {
    const onDate = sessions.filter(item => item.sessionDate === dateQuery && (!symbol || item.symbol === symbol))
    const open = onDate.find(item => item.lifecycleState !== 'AUDITED')
    if (open) return { sessionId: open.id }
    if (onDate[0]) return { sessionId: onDate[0].id }
    return { sessionId: null, emptyDate: dateQuery }
  }

  return { sessionId: null }
}

/** Build an explicit practice-session creation payload when the user opts in. */
export function createSessionRequest(boot, { packId = null, symbol = 'MNQ' } = {}) {
  const packs = boot?.packs ?? []
  const target = (packId ? packs.find(item => item.id === packId) : null)
    ?? packs.find(item => item.symbol === symbol)
    ?? packs[0]
  const budget = boot?.budgets?.[0]
  if (!target || !budget) return { error: 'Practice session templates are not ready.' }
  return { create: { budgetProfileId: budget.id, replayPackId: target.id } }
}
