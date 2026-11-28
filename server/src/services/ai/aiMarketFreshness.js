export async function spySessionIsFresh(engine, asOfSession) {
  const session = String(asOfSession || '')
  if (!engine?.getDailyBars || !/^\d{4}-\d{2}-\d{2}$/.test(session)) {
    return { fresh: false, lastSession: null }
  }
  const start = new Date(Date.parse(`${session}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10)
  try {
    const benchmark = await engine.getDailyBars('SPY', start, session)
    const lastSession = benchmark?.bars?.at(-1)?.[0] ?? null
    return { fresh: lastSession === session, lastSession }
  } catch {
    return { fresh: false, lastSession: null }
  }
}
