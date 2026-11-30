/**
 * Paper-simulation meaning of the two 1–9 settings.
 * Risk tolerance can only use a fraction of the existing 2% account limit.
 * Aggressiveness can only raise the confidence required to act, never above that limit.
 */
import { CommunityValidationError } from './errors.js'

export const ACCOUNT_RISK_PER_TRADE_CAP = 0.02
export const MIN_ACTION_CONFIDENCE = 0.65

function scale(value, field) {
  if (!Number.isInteger(value) || value < 1 || value > 9) {
    throw new CommunityValidationError(`${field} must be an integer from 1 to 9`, { field })
  }
  return value
}

export function aggressivenessLabel(value) {
  if (value <= 3) return 'Selective'
  if (value <= 6) return 'Balanced'
  return 'Opportunistic'
}

export function riskLabel(value) {
  if (value <= 3) return 'Conservative'
  if (value <= 6) return 'Moderate'
  return 'High-risk scenario'
}

export function simulationStance(aggressiveness, riskTolerance) {
  const action = scale(aggressiveness, 'aggressiveness')
  const risk = scale(riskTolerance, 'riskTolerance')
  const riskFraction = 0.2 + ((risk - 1) / 8) * 0.8
  const maxRiskPerTrade = ACCOUNT_RISK_PER_TRADE_CAP * riskFraction
  const minConfidence = MIN_ACTION_CONFIDENCE + ((9 - action) / 8) * 0.25
  const riskBudgetUse = 0.4 + ((action - 1) / 8) * 0.6
  if (maxRiskPerTrade > ACCOUNT_RISK_PER_TRADE_CAP) {
    throw new Error('risk tolerance exceeded the account limit')
  }
  return {
    aggressiveness: action,
    riskTolerance: risk,
    aggressivenessLabel: aggressivenessLabel(action),
    riskLabel: riskLabel(risk),
    maxRiskPerTrade,
    minConfidence,
    riskBudgetUse,
    accountRiskCap: ACCOUNT_RISK_PER_TRADE_CAP,
    replicatesSourceTrades: false,
    executesAutomatically: false
  }
}

/** Cuts a proposed paper order to this stance. Never allows more than 2% of the account. */
export function capPaperOrder({ accountValue, notional, confidence, stance }) {
  if (!(accountValue > 0) || !(notional > 0) || !stance) return { allowed: false, reason: 'invalid_order' }
  if (!(confidence >= stance.minConfidence)) return { allowed: false, reason: 'below_confidence' }
  const accountCap = accountValue * ACCOUNT_RISK_PER_TRADE_CAP
  const stanceCap = accountValue * Math.min(stance.maxRiskPerTrade, ACCOUNT_RISK_PER_TRADE_CAP) * stance.riskBudgetUse
  const ceiling = Math.min(accountCap, stanceCap)
  if (!(ceiling > 0) || ceiling > accountCap) return { allowed: false, reason: 'account_risk_cap' }
  return { allowed: true, notional: Math.min(notional, ceiling) }
}
