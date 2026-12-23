/** Shared platform IEX is allowlisted. New self-serve accounts journal manually or use their own Alpaca keys. */
export function sharedIexAllowlist(env = process.env) {
  return String(env.SHARED_IEX_ALLOWLIST ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

export function userMayUseSharedIex(user, env = process.env) {
  if (!user) return false
  if (user.role === 'admin' || user.role === 'operator') return true
  if (user.sharedIexFeed === true) return true
  return sharedIexAllowlist(env).includes(String(user.email ?? '').toLowerCase())
}

export async function loadSharedIexAccess(prisma, userId, env = process.env) {
  if (typeof prisma.user?.findUnique !== 'function') return true
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true, sharedIexFeed: true },
  })
  return userMayUseSharedIex(user, env)
}

export function stripLiveIexFromDay(day) {
  const symbols = (day.feed?.symbols ?? []).map((s) => ({
    ...s, state: 'NO_FEED', ageMs: null, lastPrice: null, lastObservedAt: null,
  }))
  return {
    ...day,
    feed: { overall: 'NO_FEED', symbols },
    opens: {},
  }
}

export function stripLiveIexFromChart(chart) {
  return {
    ...chart,
    feed: chart.feed === 'iex' ? null : chart.feed,
    bars: chart.feed === 'iex' ? [] : chart.bars,
    levels: chart.feed === 'iex'
      ? { ...chart.levels, openingRange: null, vwap: [], vwapNow: null }
      : chart.levels,
  }
}
