/**
 * Saved agent settings change which symbols, questions, and conclusions are used.
 * Prompt text is not this gate.
 */
const PURPOSE = {
  evidence_first: 'verify',
  hypothesis_seeking: 'discriminate',
  contradiction_seeking: 'challenge'
}

export function configurationBehavior(configuration) {
  const symbols = Array.isArray(configuration?.assets?.symbols) && configuration.assets.symbols.length
    ? configuration.assets.symbols.map(symbol => String(symbol).toUpperCase())
    : null
  const aggressiveness = Number.isInteger(configuration?.aggressiveness) ? configuration.aggressiveness : null
  const riskTolerance = Number.isInteger(configuration?.riskTolerance) ? configuration.riskTolerance : null
  const requestLimit = aggressiveness == null ? null : Math.max(1, Math.ceil(aggressiveness / 3))
  const confidenceFloor = riskTolerance == null
    ? null
    : Math.round((0.9 - ((riskTolerance - 1) / 8) * 0.55) * 1000) / 1000
  return { symbols, requestLimit, confidenceFloor }
}

function requestInsideAssets(request, symbols) {
  if (!symbols || !request?.args) return request
  const allowed = new Set(symbols)
  if (typeof request.args.symbol === 'string' && !allowed.has(request.args.symbol.toUpperCase())) return null
  if (!Array.isArray(request.args.symbols)) return request
  const next = request.args.symbols.map(symbol => String(symbol).toUpperCase()).filter(symbol => allowed.has(symbol))
  if (next.length < 2) return null
  return next.length === request.args.symbols.length ? request : { ...request, args: { ...request.args, symbols: next } }
}

export function applyConfigurationBehavior(configuration, subject) {
  const behavior = configurationBehavior(configuration)
  const result = { behavior }
  if (Array.isArray(subject.watchlist)) {
    if (!behavior.symbols) result.watchlist = subject.watchlist
    else if (subject.watchlist.length === 0) result.watchlist = [...behavior.symbols]
    else {
      const allowed = new Set(behavior.symbols)
      result.watchlist = subject.watchlist.map(symbol => String(symbol).toUpperCase()).filter(symbol => allowed.has(symbol))
    }
  }
  if (Array.isArray(subject.symbols) && behavior.symbols) {
    const allowed = new Set(behavior.symbols)
    result.symbols = subject.symbols.map(symbol => String(symbol).toUpperCase()).filter(symbol => allowed.has(symbol))
  }
  if (Array.isArray(subject.requests)) {
    let requests = subject.requests.map(request => requestInsideAssets(request, behavior.symbols)).filter(Boolean)
    if (behavior.requestLimit != null && requests.length > behavior.requestLimit) {
      const purpose = PURPOSE[configuration?.methodology] || null
      const preferred = purpose ? requests.filter(request => request.purpose === purpose) : []
      const rest = purpose ? requests.filter(request => request.purpose !== purpose) : requests
      requests = [...preferred, ...rest].slice(0, behavior.requestLimit)
    }
    result.requests = requests
  }
  if (Array.isArray(subject.findings)) {
    const allowed = behavior.symbols ? new Set(behavior.symbols) : null
    result.findings = subject.findings.filter(finding => {
      const symbol = finding?.symbol ? String(finding.symbol).toUpperCase() : ''
      if (allowed && symbol && !allowed.has(symbol)) return false
      return behavior.confidenceFloor == null || typeof finding?.confidence !== 'number' || finding.confidence >= behavior.confidenceFloor
    })
  }
  if (Array.isArray(subject.decisions)) {
    result.decisions = subject.decisions.map(decision => {
      const symbol = decision?.symbol ? String(decision.symbol).toUpperCase() : ''
      const outside = behavior.symbols && symbol && !behavior.symbols.includes(symbol)
      const below = behavior.confidenceFloor != null && decision?.action && decision.action !== 'HOLD' && Number(decision.confidence) < behavior.confidenceFloor
      return outside || below ? { ...decision, action: 'HOLD', targetAllocationPct: 0 } : decision
    })
  }
  return result
}
