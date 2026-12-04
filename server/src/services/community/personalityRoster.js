/**
 * The eight platform AI personalities. Each personality owns an independent system account,
 * internal_sim portfolio ($100,000 opening capital), curated security universe, and stance.
 */
import { simulationStance } from './simulationStance.js'

const METHODOLOGY_KEY = Object.freeze({
  'Evidence-first': 'evidence_first',
  'Contradiction-seeking': 'contradiction_seeking',
  'Hypothesis-seeking': 'hypothesis_seeking'
})

const ROSTER = Object.freeze([
  {
    key: 'trend-hold',
    handle: 'evelyn',
    name: 'Evelyn',
    personality: 'Methodical, composed, disciplined',
    methodology: 'Evidence-first',
    universe: 'Core Index & Blue Chips',
    objective: 'balanced_growth',
    cadence: 'daily',
    aggressiveness: 4,
    riskTolerance: 3,
    botId: 'bot_platform_ai_evelyn',
    userId: 'usr_platform_ai_evelyn',
    portfolioId: 'port_platform_ai_evelyn',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['SPY', 'QQQ', 'MSFT', 'AAPL', 'JPM', 'V', 'HD', 'COST'],
    mandate: 'Focus on durable trend confirmation and steady institutional compounding across core index and blue-chip leaders.'
  },
  {
    key: 'buy-with-a-stop',
    handle: 'marcus',
    name: 'Marcus',
    personality: 'Critical, patient, independent-minded',
    methodology: 'Contradiction-seeking',
    universe: 'Value, Energy & Defensives',
    objective: 'capital_preservation',
    cadence: 'daily',
    aggressiveness: 3,
    riskTolerance: 2,
    botId: 'bot_platform_ai_marcus',
    userId: 'usr_platform_ai_marcus',
    portfolioId: 'port_platform_ai_marcus',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['XOM', 'CVX', 'JPM', 'JNJ', 'PG', 'KO', 'UNH', 'WMT'],
    mandate: 'Challenge consensus narratives, insist on downside protection, and favor cash-generative defensive and value leaders.'
  },
  {
    key: 'momentum-ai',
    handle: 'julian',
    name: 'Julian',
    personality: 'Curious, adaptable, inventive',
    methodology: 'Hypothesis-seeking',
    universe: 'Momentum & Mega-Cap Leaders',
    objective: 'growth',
    cadence: 'daily',
    aggressiveness: 6,
    riskTolerance: 4,
    botId: 'bot_canonical_ai_catalyst_momentum',
    userId: 'usr_platform_canonical',
    portfolioId: 'port_platform_canonical',
    templateId: 'tmpl_ai_catalyst_momentum',
    symbols: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'JPM', 'XOM', 'META'],
    mandate: 'Synthesize cross-asset catalysts, technical momentum, and regime shifts across flagship mega-cap leaders.'
  },
  {
    key: 'price-trigger',
    handle: 'claire',
    name: 'Claire',
    personality: 'Analytical, precise',
    methodology: 'Evidence-first',
    universe: 'Healthcare & Quality Compounders',
    objective: 'balanced_growth',
    cadence: 'daily',
    aggressiveness: 5,
    riskTolerance: 3,
    botId: 'bot_platform_ai_claire',
    userId: 'usr_platform_ai_claire',
    portfolioId: 'port_platform_ai_claire',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['AAPL', 'MSFT', 'LLY', 'UNH', 'V', 'MA', 'SPGI', 'ACN'],
    mandate: 'Target high-margin quality compounders and healthcare/payments franchises with disciplined entry discipline.'
  },
  {
    key: 'rise-and-exit',
    handle: 'adrian',
    name: 'Adrian',
    personality: 'Independent, adaptable',
    methodology: 'Hypothesis-seeking',
    universe: 'High-Beta Growth & Semis',
    objective: 'growth',
    cadence: 'daily',
    aggressiveness: 7,
    riskTolerance: 5,
    botId: 'bot_platform_ai_adrian',
    userId: 'usr_platform_ai_adrian',
    portfolioId: 'port_platform_ai_adrian',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['QQQ', 'NVDA', 'META', 'AMZN', 'TSLA', 'NFLX', 'AMD', 'CRM'],
    mandate: 'Capture asymmetric upside in high-beta technology, AI infrastructure, and consumer growth leaders while managing exits tightly.'
  },
  {
    key: 'stock-trader-ai',
    handle: 'maya',
    name: 'Maya',
    personality: 'Technology-focused, precise',
    methodology: 'Evidence-first',
    universe: 'Tech & AI Growth',
    objective: 'growth',
    cadence: 'daily',
    aggressiveness: 5,
    riskTolerance: 5,
    botId: 'bot_platform_ai_stock_trader_v1',
    userId: 'usr_platform_ai_maya',
    portfolioId: 'port_platform_ai_stock_trader_v1',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['QQQ', 'NVDA', 'MSFT', 'AAPL', 'META', 'GOOGL', 'AMZN', 'AMD', 'ORCL', 'CRM'],
    mandate: 'Invest in leading technology, cloud, and semiconductor compounders backed by verifiable relative-strength evidence.'
  },
  {
    key: 'alpha-research-follower',
    handle: 'victor',
    name: 'Victor',
    personality: 'Macroeconomic, patient',
    methodology: 'Contradiction-seeking',
    universe: 'Broad-Market & Sector ETFs',
    objective: 'capital_preservation',
    cadence: 'daily',
    aggressiveness: 3,
    riskTolerance: 3,
    botId: 'bot_platform_ai_victor',
    userId: 'usr_platform_ai_victor',
    portfolioId: 'port_platform_ai_victor',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['SPY', 'QQQ', 'DIA', 'IWM', 'XLE', 'XLF', 'XLK', 'XLV', 'TLT', 'GLD'],
    mandate: 'Rotate patiently across broad equity, sector, fixed-income, and commodity ETFs based on macro regime shifts.'
  },
  {
    key: 'scheduled-buy',
    handle: 'eleanor',
    name: 'Eleanor',
    personality: 'Fundamental, business-oriented',
    methodology: 'Evidence-first',
    universe: 'Large-Cap Compounders',
    objective: 'balanced_growth',
    cadence: 'weekly',
    aggressiveness: 3,
    riskTolerance: 3,
    botId: 'bot_platform_ai_eleanor',
    userId: 'usr_platform_ai_eleanor',
    portfolioId: 'port_platform_ai_eleanor',
    templateId: 'tmpl_ai_stock_trader',
    symbols: ['MSFT', 'AAPL', 'AMZN', 'GOOGL', 'JPM', 'CAT', 'COST', 'PG'],
    mandate: 'Accumulate durable large-cap franchises on a deliberate weekly cadence, prioritizing long-term business fundamentals.'
  }
])

export const AI_PERSONALITY_ROSTER = Object.freeze(ROSTER.map(row => Object.freeze({
  ...row,
  methodologyKey: METHODOLOGY_KEY[row.methodology] || 'evidence_first',
  symbols: Object.freeze([...row.symbols])
})))

const byHandle = new Map(AI_PERSONALITY_ROSTER.flatMap(row => [[row.handle, row], [row.key, row]]))
const byBotId = new Map(AI_PERSONALITY_ROSTER.map(row => [row.botId, row]))

/** Old public handles. The profile row is unchanged; only the handle string moves. */
export const LEGACY_PROFILE_HANDLES = Object.freeze(Object.fromEntries(AI_PERSONALITY_ROSTER.map(row => [row.key, row.handle])))

export function canonicalProfileHandle(raw) {
  const cleaned = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return LEGACY_PROFILE_HANDLES[cleaned] || cleaned
}

export function getPersonalityByHandle(handle) {
  return byHandle.get(canonicalProfileHandle(handle)) ?? null
}

export function getPersonalityByBotId(botId) {
  return byBotId.get(String(botId ?? '').trim()) ?? null
}

export function listPersonalityRoster() {
  return AI_PERSONALITY_ROSTER.map(row => {
    const stance = simulationStance(row.aggressiveness, row.riskTolerance)
    return {
      key: row.key,
      handle: row.handle,
      name: row.name,
      personality: row.personality,
      methodology: row.methodology,
      methodologyKey: row.methodologyKey,
      universe: row.universe,
      symbols: [...row.symbols],
      objective: row.objective,
      cadence: row.cadence,
      botId: row.botId,
      aggressiveness: stance.aggressiveness,
      riskTolerance: stance.riskTolerance
    }
  })
}

export function personalityStarter(handle) {
  const row = getPersonalityByHandle(handle)
  if (!row) return null
  const stance = simulationStance(row.aggressiveness, row.riskTolerance)
  return {
    name: row.name,
    personality: row.personality,
    methodology: row.methodology,
    methodologyKey: row.methodologyKey,
    universe: row.universe,
    symbols: [...row.symbols],
    objective: row.objective,
    cadence: row.cadence,
    aggressiveness: stance.aggressiveness,
    riskTolerance: stance.riskTolerance,
    aggressivenessLabel: stance.aggressivenessLabel,
    riskLabel: stance.riskLabel,
    maxRiskPerTrade: stance.maxRiskPerTrade,
    minConfidence: stance.minConfidence,
    accountRiskCap: stance.accountRiskCap,
    paperOnly: true,
    replicatesTrades: false
  }
}

export const SPY_STARTER_HANDLES = Object.freeze(
  AI_PERSONALITY_ROSTER.filter(row => row.symbols.includes('SPY') || row.handle === 'claire' || row.handle === 'adrian').slice(0, 5).map(row => row.handle)
)
