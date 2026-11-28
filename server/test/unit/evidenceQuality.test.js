import { describe, expect, it } from 'vitest'
import { evaluateEvidenceQuality } from '../../src/services/ai/evidenceQuality.js'

const session = '2026-11-20'
const filing = {
  id: 'aapl-10q',
  sourceId: 'filings',
  title: 'AAPL 10-Q filed before the close',
  symbol: 'AAPL',
  availableAt: '2026-11-20T12:00:00Z',
  stance: 'supports'
}

function bundle({ records, evidence, thesis, references, asOf = session, definitionId = 'tmpl_ai_stock_trader' }) {
  return {
    definitionId,
    snapshot: { asOfSession: asOf, evidence: { records } },
    evidenceReferences: references || records.map(record => ({
      source: record.sourceId,
      sourceItemId: record.id,
      asOf: record.availableAt
    })),
    decision: {
      asOfSession: asOf,
      decisions: [{
        symbol: 'AAPL',
        action: 'BUY',
        thesis: thesis || filing.title,
        evidence
      }]
    }
  }
}

describe('research evidence quality', () => {
  it('passes a decision that cites only snapshot evidence', () => {
    const result = evaluateEvidenceQuality(bundle({
      records: [filing],
      evidence: [filing.title]
    }))
    expect(result.passed).toBe(true)
    expect(result.failures).toEqual([])
  })

  it('fails a decision that cites evidence from after the session', () => {
    const late = { ...filing, id: 'aapl-late', availableAt: '2026-11-21T12:00:00Z', title: 'AAPL filing after the session' }
    const result = evaluateEvidenceQuality(bundle({
      records: [late],
      evidence: [late.title],
      thesis: late.title
    }))
    expect(result.passed).toBe(false)
    expect(result.failures.some(row => row.code === 'evidence_after_session')).toBe(true)
  })

  it('fails an invented catalyst and notes a conflict or missing support', () => {
    const challenge = { ...filing, id: 'aapl-risk', title: 'AAPL demand slowed', stance: 'challenges' }
    const conflict = evaluateEvidenceQuality(bundle({
      records: [filing, challenge],
      evidence: [filing.title]
    }))
    expect(conflict.passed).toBe(true)
    expect(conflict.notes).toEqual([{ code: 'evidence_conflict', symbol: 'AAPL' }])

    const invented = evaluateEvidenceQuality(bundle({
      records: [filing],
      evidence: ['Secret catalyst that was not in the snapshot']
    }))
    expect(invented.passed).toBe(false)
    expect(invented.failures.some(row => row.code === 'invented_catalyst')).toBe(true)

    const missing = evaluateEvidenceQuality(bundle({
      records: [],
      evidence: [],
      references: []
    }))
    expect(missing.notes).toEqual([{ code: 'support_missing', symbol: 'AAPL' }])
    expect(missing.passed).toBe(false)
  })

  it('leaves the momentum baseline technical', () => {
    const result = evaluateEvidenceQuality({
      definitionId: 'tmpl_ai_catalyst_momentum',
      snapshot: { asOfSession: session },
      decision: { decisions: [{ symbol: 'AAPL', action: 'BUY', thesis: 'Price above the 20-day average', evidence: ['SMA20'] }] }
    })
    expect(result).toEqual({ passed: true, scope: 'technical', notes: [], failures: [] })
  })
})
