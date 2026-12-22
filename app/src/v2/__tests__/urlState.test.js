import { describe, it, expect } from 'vitest'
import { readUrl, urlFor, canonicalUrl } from '../urlState.js'

describe('urlState', () => {
  it('the path names the view; ticker and day are params; junk is ignored', () => {
    expect(readUrl('/live', '?ticker=nvda&day=2026-12-18')).toEqual({ view: 'live', ticker: 'NVDA', day: '2026-12-18' })
    expect(readUrl('/news', '')).toEqual({ view: 'news', ticker: null, day: null })
    expect(readUrl('/schedule', '?view=admin&ticker=<x>&day=yesterday')).toEqual({ view: 'schedule', ticker: null, day: null })
    expect(readUrl('/', '')).toMatchObject({ view: 'schedule' })
  })
  it('settings opens over the current view', () => {
    expect(readUrl('/live', '?view=settings')).toMatchObject({ view: 'settings' })
    expect(urlFor({ view: 'settings', ticker: 'SPY', day: null }, '/live')).toBe('/live?view=settings&ticker=SPY')
    expect(urlFor({ view: 'settings', ticker: null, day: null }, '/')).toBe('/schedule?view=settings')
  })
  it('writes canonical paths with defaults left out', () => {
    expect(urlFor({ view: 'schedule', ticker: null, day: null })).toBe('/schedule')
    expect(urlFor({ view: 'news', ticker: 'SPY', day: null })).toBe('/news?ticker=SPY')
    expect(urlFor({ view: 'live', ticker: 'QQQ', day: '2026-12-18' })).toBe('/live?ticker=QQQ&day=2026-12-18')
  })
  it('legacy ?view= links map to one canonical URL; /live?view=live drift is gone', () => {
    expect(canonicalUrl('/schedule', '?view=live&ticker=QQQ')).toBe('/live?ticker=QQQ')
    expect(canonicalUrl('/', '?view=news')).toBe('/news')
    expect(canonicalUrl('/live', '?view=live&ticker=QQQ')).toBe('/live?ticker=QQQ')
    expect(canonicalUrl('/live', '?ticker=QQQ')).toBeNull()
    expect(canonicalUrl('/live', '?view=settings')).toBeNull()
  })
})
