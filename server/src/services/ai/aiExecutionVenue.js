/**
 * AI execution venue for this release.
 * Internal simulation is the only accepted provider. Live activation stays closed.
 */
export class AiVenueRejectedError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'AiVenueRejectedError'
    this.code = code
  }
}

export function aiPortfolioVenue(portfolio) {
  if (portfolio?.environment === 'alpaca_live' || portfolio?.environment === 'alpaca_paper') {
    return portfolio.environment
  }
  return 'internal_sim'
}

export function assertAiExecutionVenue(portfolio) {
  const venue = aiPortfolioVenue(portfolio)
  if (venue === 'alpaca_live') {
    throw new AiVenueRejectedError('AI bots cannot bind to a live portfolio.', 'ai_live_venue_rejected')
  }
  if (venue === 'alpaca_paper') {
    throw new AiVenueRejectedError(
      'Broker paper is a separate portfolio, not a mode flag on the simulated book.',
      'ai_broker_paper_rejected'
    )
  }
  if (venue !== 'internal_sim') {
    throw new AiVenueRejectedError('This release accepts internal simulation only for an AI bot.', 'ai_venue_rejected')
  }
  return { venue: 'internal_sim' }
}

export function assertAiBotCanBind(toPortfolio, fromPortfolio = null) {
  const destination = aiPortfolioVenue(toPortfolio)
  const origin = fromPortfolio ? aiPortfolioVenue(fromPortfolio) : null
  if (fromPortfolio?.id && toPortfolio?.id && fromPortfolio.id !== toPortfolio.id
      && origin === 'internal_sim' && destination !== 'internal_sim') {
    throw new AiVenueRejectedError(
      'An AI bot cannot move from a simulated portfolio to a brokerage portfolio. That would be a different bot on a different portfolio.',
      'ai_portfolio_move_rejected'
    )
  }
  return assertAiExecutionVenue(toPortfolio)
}

const LIVE_GATE = Object.freeze([
  'user_authorization',
  'eligibility',
  'active_portfolio',
  'clean_reconciliation',
  'explicit_live_flag',
  'paper_validation'
])

export function evaluateAiLiveActivation() {
  return {
    eligible: false,
    reason: 'not_eligible',
    required: [...LIVE_GATE]
  }
}
