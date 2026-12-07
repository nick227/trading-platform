import { describe, expect, it } from 'vitest'
import { shapeDigest } from '../../src/dashboard/nightlyDigest.js'

describe('nightly digest', () => {
  it('keeps voices with a claim, places the quant row before risk, and drops an empty thread', () => {
    const digest = shapeDigest({
      findings: [
        { id: 'm1', handle: 'marcus', title: 'Balance sheet', claim: 'Net cash covers the next two quarters.' },
        { id: 'y1', handle: 'maya', title: 'AVGO guidance', claim: 'Lead times extended through Q3.' },
        { id: 'e1', handle: 'eleanor', title: '', claim: 'A thesis with no title is not a row.' }
      ],
      regime: { id: 'r1', symbol: 'SPY', regime: 'risk_on', score: 0.42, priceClose: 510.5 },
      publication: { headline: 'Quiet', summary: '', handle: 'ada' }
    })
    expect(digest.voices.map(voice => voice.name)).toEqual(['Maya', 'Alpha Engine', 'Marcus'])
    expect(digest.voices[1]).toMatchObject({ tag: 'Quant', href: '/alpha-engine', action: 'Inspect run', lead: 'SPY is risk on' })
    expect(digest.movers).toEqual([])
    expect(digest.thread).toBeNull()
  })

  it('returns a community thread only when the note has a title and a takeaway', () => {
    const digest = shapeDigest({
      publication: { headline: 'Where the open goes', summary: 'The room is waiting for the cash session.', handle: 'ada', replies: 4 }
    })
    expect(digest.voices).toEqual([])
    expect(digest.thread).toEqual({
      title: 'Where the open goes',
      takeaway: 'The room is waiting for the cash session.',
      href: '/u/ada',
      replies: 4
    })
  })
})
