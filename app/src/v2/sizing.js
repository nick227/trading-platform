// Display-side sizing preview (blueprint §2: $100 = 1R, long-only). The server re-checks on save.
import { dollars } from './format.js'

export function sizeLong({ entry, stop, goal, riskCents }) {
  const e = Number(entry)
  const s = Number(stop)
  if (!(e > 0) || !(s > 0) || s >= e || !(riskCents > 0)) return null
  const perShare = e - s
  const qty = Math.floor(riskCents / 100 / perShare)
  if (qty < 1) return { qty: 0, perShare, riskCents: 0, rewardCents: null, sentence: 'Stop is too far away for the $ risk per trade' }
  const risk = Math.round(qty * perShare * 100)
  const reward = goal != null && Number(goal) > e ? Math.round(qty * (Number(goal) - e) * 100) : null
  const sentence = reward != null ? `Risk ${dollars(risk)} to make ${dollars(reward)} · ${qty} shares` : `Risk ${dollars(risk)} · ${qty} shares`
  return { qty, perShare, riskCents: risk, rewardCents: reward, sentence }
}

export function evidenceSentence(evidence) {
  if (!evidence || evidence.n == null) return 'No track record yet'
  const n = evidence.n
  if (evidence.validated) {
    const rate = evidence.hitRate != null ? ` · won ${Math.round(evidence.hitRate * 100)}%` : ''
    const base = evidence.baseline != null ? ` vs ${Math.round(evidence.baseline * 100)}% normally` : ''
    return `Proven live · ${n} live examples${rate}${base}`
  }
  return n < 30 ? `Practice test · only ${n} past examples` : `Not proven live yet · ${n} past examples`
}
