import { describe, it, expect, beforeEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { recordEvidence, LedgerValidationError } from '../../src/services/researchLedger/index.js'
import { isAcceptedEvidenceUrl, publicEvidenceUrl } from '../../src/services/researchLedger/ledger.js'

// Regression: after #348 tagged Alpha Engine evidence `alpha-engine://api/...` (P3 #344), the ledger rejected it with
// "Evidence url must be https" and Victor's and Julian's 2026-12-08 runs failed.
let db
beforeEach(() => { db = createMemoryPrisma() })
const base = { ownerKind: 'platform_agent', ownerId: 'julian', sourceKind: 'engine', session: '2026-12-08', title: 'QUANT discovery' }

describe('evidence urls', () => {
  it('accepts https and the exact Alpha Engine address form', async () => {
    const web = await recordEvidence({ ...base, sourceRef: 'w1', url: 'https://www.sec.gov/x' }, { prismaClient: db })
    const ae = await recordEvidence({ ...base, sourceRef: 'ae_disc:1', url: 'alpha-engine://api/research/discoveries' }, { prismaClient: db })
    expect(web.created).toBe(true)
    expect(ae.created).toBe(true)
    expect(ae.evidence.url).toBe('alpha-engine://api/research/discoveries') // kept for usage reporting
  })

  it('still rejects every other scheme or malformed address', async () => {
    for (const url of ['http://example.com', 'javascript:alert(1)', 'alpha-engine:api/x', 'alpha-engine://evil.com/x', 'alpha-engine://api/x?y=1', 'ftp://x']) {
      expect(isAcceptedEvidenceUrl(url), url).toBe(false)
      await expect(recordEvidence({ ...base, sourceRef: `bad:${url}`, url }, { prismaClient: db })).rejects.toBeInstanceOf(LedgerValidationError)
    }
  })

  it('serves only https as a readable link', () => {
    expect(publicEvidenceUrl('https://fred.stlouisfed.org/series/DGS10')).toBe('https://fred.stlouisfed.org/series/DGS10')
    expect(publicEvidenceUrl('alpha-engine://api/research/macro')).toBeNull()
    expect(publicEvidenceUrl(null)).toBeNull()
  })
})
