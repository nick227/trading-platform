import { evidenceLine } from '../../../server/src/v2/explain.js'
// Display-side wording over the shared sizing rule (server/src/v2/risk.js). The server re-checks on save.
import { sizeLong as sizeRule } from '../../../server/src/v2/risk.js'
import { dollars } from './format.js'

const REASON_TEXT = {
  NOT_LONG: 'Stop must be below entry',
  STOP_TOO_TIGHT: 'Stop is too close to entry',
  ZERO_QTY: 'Stop is too far from entry for your risk per trade',
  GOAL_NOT_ABOVE_ENTRY: 'Target must be above entry',
}

export function sizeLong({ entry, stop, goal, riskCents, buyingPowerCents }) {
  const r = sizeRule({ entry, stop, goal, riskCents, buyingPowerCents })
  if (r.reasons.includes('MISSING_LEVELS') || r.reasons.includes('NO_RISK_BUDGET')) return null
  const problem = r.reasons.find((x) => REASON_TEXT[x])
  if (problem) return { ...r, sentence: REASON_TEXT[problem] }
  const sentence = r.rewardCents != null
    ? `Risk ${dollars(r.riskCents)} to make ${dollars(r.rewardCents)} · ${r.qty} shares`
    : `Risk ${dollars(r.riskCents)} · ${r.qty} shares`
  return { ...r, sentence }
}

export function evidenceSentence(evidence) {
  const line = evidenceLine(evidence)
  if (line) return line
  if (!evidence || evidence.n == null) return 'No track record yet'
  const n = evidence.n
  if (evidence.validated) {
    const rate = evidence.hitRate != null ? ` · won ${Math.round(evidence.hitRate * 100)}%` : ''
    const base = evidence.baseline != null ? ` vs ${Math.round(evidence.baseline * 100)}% normally` : ''
    return `Proven live · ${n} live examples${rate}${base}`
  }
  return n < 30 ? `Practice test · only ${n} past examples` : `Not proven live yet · ${n} past examples`
}
