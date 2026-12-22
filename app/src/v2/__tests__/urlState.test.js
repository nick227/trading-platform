import { describe, it, expect } from 'vitest'
import { readUrl, searchFor } from '../urlState.js'

describe('urlState', () => {
  it('reads view, ticker and day, ignoring junk', () => {
    expect(readUrl('?view=live&ticker=nvda&day=2026-12-18')).toEqual({ view: 'live', ticker: 'NVDA', day: '2026-12-18' })
    expect(readUrl('?view=admin&ticker=<x>&day=yesterday')).toEqual({ view: 'schedule', ticker: null, day: null })
  })
  it('leaves defaults out of the URL', () => {
    expect(searchFor({ view: 'schedule', ticker: null, day: null })).toBe('')
    expect(searchFor({ view: 'news', ticker: 'SPY', day: null })).toBe('?view=news&ticker=SPY')
  })
})
