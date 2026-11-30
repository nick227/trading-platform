/**
 * Production external evidence registry factory.
 * Instantiates verified adapters for news and SEC filings with server-side credentials.
 */
import { createExternalEvidenceAdapters } from '../externalEvidenceAdapters.js'
import { fetchNewsEvidence } from './newsEvidenceFetcher.js'
import { fetchSecFilingsEvidence } from './secFilingsEvidenceFetcher.js'
import { registerAlphaEngineForecastEvidence } from './alphaEngineForecastEvidence.js'

export function createProductionExternalEvidenceRegistry(fetcherOverrides = {}) {
  const registry = createExternalEvidenceAdapters({
    news: fetcherOverrides.news || (params => fetchNewsEvidence(params)),
    filings: fetcherOverrides.filings || (params => fetchSecFilingsEvidence(params)),
    ...(fetcherOverrides.reddit ? { reddit: fetcherOverrides.reddit } : {}),
    ...(fetcherOverrides.searchInterest ? { searchInterest: fetcherOverrides.searchInterest } : {})
  })
  return registerAlphaEngineForecastEvidence(registry, fetcherOverrides.alphaEngineForecasts)
}
