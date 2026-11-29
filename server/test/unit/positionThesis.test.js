import { describe, expect, it } from 'vitest'
import { buildPositionTheses } from '../../src/services/ai/positionThesis.js'
import { readBotPositionTheses } from '../../src/services/ai/readBotPositionTheses.js'

const openEvidence = [{ source: 'filings', sourceItemId: 'aapl-10q', asOf: '2026-11-20' }]
const laterEvidence = [{ source: 'news', sourceItemId: 'aapl-news', asOf: '2026-11-24' }]

function event(id, asOfSession, action, thesis, evidenceReferences) {
  return {
    id,
    metadata: {
      researchBundle: {
        evidenceReferences,
        decision: {
          asOfSession,
          decisions: [{ symbol: 'AAPL', action, thesis }]
        }
      }
    }
  }
}

const events = [
  event('research-open', '2026-11-20', 'BUY', 'Filing supported the entry', openEvidence),
  event('research-later', '2026-11-24', 'HOLD', 'News arrived while the position was open', laterEvidence),
  event('research-close', '2026-11-25', 'SELL', 'The filing case no longer held', openEvidence)
]

describe('position thesis', () => {
  it('reads a round trip from the decision and the fills', () => {
    const [record] = buildPositionTheses({
      researchEvents: events,
      fills: [
        { id: 'fill-buy', ticker: 'AAPL', direction: 'buy', simSession: '2026-11-23', filledQuantity: 2 },
        { id: 'fill-sell', ticker: 'AAPL', direction: 'sell', simSession: '2026-11-27', filledQuantity: 2 }
      ]
    })
    expect(record.whyOpen).toBe('Filing supported the entry')
    expect(record.whyClosed).toBe('The filing case no longer held')
    expect(record).toMatchObject({
      status: 'closed',
      openSession: '2026-11-23',
      closeSession: '2026-11-27',
      evidenceReferences: openEvidence,
      evidenceChanges: [{
        session: '2026-11-24',
        researchEventId: 'research-later',
        evidenceReferences: laterEvidence
      }]
    })
  })

  it('keeps an open thesis when the bot is paused', () => {
    const [record] = buildPositionTheses({
      paused: true,
      researchEvents: events,
      fills: [
        { id: 'fill-buy', ticker: 'AAPL', direction: 'buy', simSession: '2026-11-23', filledQuantity: 2 }
      ]
    })
    expect(record.status).toBe('open')
    expect(record.paused).toBe(true)
    expect(record.closeSession).toBeNull()
    expect(record.whyClosed).toBeNull()
    expect(record.whyOpen).toBe('Filing supported the entry')
  })

  it('loads stored theses for an AI paper bot and skips other templates', async () => {
    const prismaClient = {
      botEvent: { findMany: async () => events }
    }
    const fills = [{ id: 'fill-buy', ticker: 'AAPL', direction: 'buy', simSession: '2026-11-23', filledQuantity: 2 }]
    const theses = await readBotPositionTheses(
      { id: 'bot_personal', templateId: 'tmpl_ai_stock_trader', enabled: false },
      { prismaClient, fillLoader: async () => fills }
    )
    expect(theses[0].whyOpen).toBe('Filing supported the entry')
    expect(theses[0].paused).toBe(true)
    await expect(readBotPositionTheses(
      { id: 'bot_rule', templateId: 'tmpl_dca' },
      { prismaClient, fillLoader: async () => { throw new Error('should not load') } }
    )).resolves.toEqual([])
  })
})
