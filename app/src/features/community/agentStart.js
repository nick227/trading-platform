export const ASSETS = [
  { id: 'spy', label: 'S&P 500 — SPY' },
  { id: 'qqq', label: 'Nasdaq 100 — QQQ' },
  { id: 'stocks', label: 'Selected stocks' }
]

export const METHODS = [
  { id: 'evidence_first', label: 'Evidence-first' },
  { id: 'hypothesis_seeking', label: 'Hypothesis-seeking' },
  { id: 'contradiction_seeking', label: 'Contradiction-seeking' }
]

export const SOURCES = [
  { id: 'price_history', label: 'Prices', tools: ['get_historical_prices'] },
  { id: 'filings', label: 'Filings', tools: ['get_research_evidence'] },
  { id: 'news', label: 'Research notes', tools: ['get_research_evidence'] }
]

const METHOD_BY_LABEL = {
  'Evidence-first': 'evidence_first',
  'Hypothesis-seeking': 'hypothesis_seeking',
  'Contradiction-seeking': 'contradiction_seeking'
}

export function methodId(label) {
  return METHOD_BY_LABEL[label] || 'evidence_first'
}

export function assetKindForUniverse(universe) {
  if (universe === 'QQQ') return 'qqq'
  if (universe === 'SPY') return 'spy'
  return 'stocks'
}

export function toolsFor(sourceIds) {
  const tools = new Set()
  for (const source of SOURCES) {
    if (sourceIds.includes(source.id)) source.tools.forEach(tool => tools.add(tool))
  }
  return [...tools].sort()
}

export function symbolsFor(kind, text) {
  if (kind === 'spy') return ['SPY']
  if (kind === 'qqq') return ['QQQ']
  return String(text || '').toUpperCase().split(/[^A-Z0-9.]+/).filter(Boolean)
}

export function assetLabel(assets) {
  if (!assets) return ''
  if (assets.kind === 'spy') return 'S&P 500 — SPY'
  if (assets.kind === 'qqq') return 'Nasdaq 100 — QQQ'
  return (assets.symbols || []).join(', ')
}
