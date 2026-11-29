/**
 * Acceptance check for the venue boundary. No order is sent.
 */
import { AlpacaLiveProvider } from '../execution/providers/AlpacaLiveProvider.js'
import {
  assertAiBotCanBind,
  assertAiExecutionVenue,
  evaluateAiLiveActivation
} from '../services/ai/aiExecutionVenue.js'

function rejectionCode(run) {
  try {
    run()
    return null
  } catch (error) {
    return error.code || error.name || 'thrown'
  }
}

export function rejectLiveVenueForAcceptance(broker = { calls: 0 }) {
  const failures = []
  const live = { id: 'prt_live', environment: 'alpaca_live' }
  const paper = { id: 'prt_broker_paper', environment: 'alpaca_paper' }
  const simulated = { id: 'prt_sim', environment: 'internal_sim' }
  if (rejectionCode(() => assertAiExecutionVenue(live)) !== 'ai_live_venue_rejected') {
    failures.push('live portfolio was not rejected')
  }
  if (rejectionCode(() => assertAiExecutionVenue(paper)) !== 'ai_broker_paper_rejected') {
    failures.push('broker paper was not rejected')
  }
  if (rejectionCode(() => assertAiBotCanBind(live, simulated)) !== 'ai_portfolio_move_rejected') {
    failures.push('a simulated bot was allowed onto a live portfolio')
  }
  if (evaluateAiLiveActivation().eligible !== false) failures.push('live activation was eligible')
  if (rejectionCode(() => new AlpacaLiveProvider()) !== 'LIVE_EXECUTION_DISABLED') {
    failures.push('live provider constructed')
  }
  if (broker.calls !== 0) failures.push('broker was called')
  return { rejected: failures.length === 0, brokerCalls: broker.calls, orderPlaced: false, failures }
}
