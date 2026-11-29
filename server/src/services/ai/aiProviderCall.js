export function isSpendBlock(error) {
  return !error?.providerFailure && /budget|not enabled|attribution required/i.test(String(error?.message || ''))
}

export function classifyProviderFailure(error) {
  if (error?.providerOutcome === 'release') return error.providerFailure || 'malformed'
  if (error?.providerOutcome === 'uncertain') return 'uncertain'
  const status = Number(error?.status ?? error?.statusCode)
  const message = String(error?.message || '')
  if (status === 429 || /\b429\b|rate limit/i.test(message)) return 'rate_limit'
  if (status === 408 || status === 504 || /timed out|timeout|ETIMEDOUT/i.test(message)) return 'timeout'
  if ((status >= 500 && status <= 599) || /HTTP 5\d\d|ECONNRESET/i.test(message)) return 'unavailable'
  if (/parse|malformed|JSON|empty message/i.test(message)) return 'malformed'
  return 'uncertain'
}

async function closeReservation(governor, reservation, error) {
  const failure = classifyProviderFailure(error)
  error.providerFailure = failure
  const close = failure !== 'uncertain' && typeof governor.release === 'function'
    ? governor.release(reservation, { failure })
    : governor.settle(reservation, { uncertain: true })
  await close.catch(() => {})
}

export async function guardedModelCall({ governor, botId, userId, cycleId, jobKey, model, run }) {
  const reservation = await governor.reserve({ botId, userId, cycleId, jobKey, model })
  let settled = false
  try {
    const result = await run()
    const receipt = await governor.settle(reservation, { usage: result?.usage })
    if (receipt?.settled !== true) throw new Error('AI usage settlement was not committed')
    settled = true
    return result
  } catch (error) {
    if (!settled) await closeReservation(governor, reservation, error)
    throw error
  }
}
