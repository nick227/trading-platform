function matchesPack(slug, query) {
  return slug === query || slug.startsWith(`${query}_`)
}

/** Open today's session for a symbol, or a named pack for local QA. */
export function chooseSession(boot, { packQuery = null, symbol = 'MNQ' } = {}) {
  const pack = packQuery ? boot.packs.find(item => matchesPack(item.slug, packQuery)) : null
  if (packQuery && !pack) return { error: 'That session is not on file.' }

  const bySymbol = boot.packs.filter(item => item.symbol === symbol)
  if (!packQuery && !bySymbol.length) return { error: `${symbol} is not on file.` }

  const packPool = pack ? [pack] : bySymbol
  const slugSet = new Set(packPool.map(item => item.slug))
  const pool = boot.sessions.filter(session => slugSet.has(session.packSlug))
  const existing = pool.find(session => session.lifecycleState !== 'AUDITED') ?? pool[0]
  if (existing) return { sessionId: existing.id }

  const target = packPool[0]
  const budget = boot.budgets[0]
  if (!target || !budget) return { error: 'The morning note is not ready.' }
  return { create: { budgetProfileId: budget.id, replayPackId: target.id } }
}
