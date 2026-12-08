import { describe, expect, it } from 'vitest'
import { shapeDigest } from '../../src/dashboard/nightlyDigest.js'

describe('nightly digest', () => {
  it('keeps research voices with a claim and drops Alpha Engine regime and empty threads', () => {
    const digest = shapeDigest({
      findings: [
        { id: 'm1', handle: 'marcus', title: 'Balance sheet', claim: 'Net cash covers the next two quarters.' },
        { id: 'y1', handle: 'maya', title: 'AVGO guidance', claim: 'Lead times extended through Q3.' },
        { id: 'e1', handle: 'eleanor', title: '', claim: 'A thesis with no title is not a row.' }
      ],
      publication: { headline: 'Quiet', summary: '', handle: 'ada' }
    })
    expect(digest.voices.map(voice => voice.name)).toEqual(['Maya', 'Marcus'])
    expect(digest.voices.every(voice => voice.href.startsWith('/research/'))).toBe(true)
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
