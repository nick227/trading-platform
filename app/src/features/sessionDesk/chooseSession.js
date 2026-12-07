function matchesPack(slug, query) {
  return slug === query || slug.startsWith(`${query}_`)
}

/** The note to open. A pack query is the only way to pick a fixture. */
export function chooseSession(boot, packQuery) {
  const pack = packQuery ? boot.packs.find(item => matchesPack(item.slug, packQuery)) : null
  if (packQuery && !pack) return { error: 'That session is not on file.' }
  const pool = pack ? boot.sessions.filter(session => session.packSlug === pack.slug) : boot.sessions
  const existing = pool.find(session => session.lifecycleState !== 'AUDITED') ?? pool[0]
  if (existing) return { sessionId: existing.id }
  const target = pack ?? boot.packs[0]
  const budget = boot.budgets[0]
  if (!target || !budget) return { error: 'The morning note is not ready.' }
  return { create: { budgetProfileId: budget.id, replayPackId: target.id } }
}
