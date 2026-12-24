import { describe, it, expect } from 'vitest'
import { readUrl, urlFor, canonicalUrl } from '../urlState.js'

describe('urlState', () => {
  it('the path names the view; ticker and day are params; junk is ignored', () => {
    expect(readUrl('/live', '?ticker=nvda&day=2026-12-18')).toEqual({ view: 'live', ticker: 'NVDA', day: '2026-12-18', focus: null })
    expect(readUrl('/news', '')).toEqual({ view: 'news', ticker: null, day: null, focus: null })
    expect(readUrl('/schedule', '?view=admin&ticker=<x>&day=yesterday')).toEqual({ view: 'schedule', ticker: null, day: null, focus: null })
    expect(readUrl('/', '')).toMatchObject({ view: 'schedule' })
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
    expect(canonicalUrl('/live', '?view=settings')).toBe('/settings/risk') // the old desk preferences overlay
  })
  it('supports /explore with a dataset query param and omits dataset on other views', () => {
    expect(readUrl('/explore', '?dataset=alfred%3ADCOILWTICO')).toEqual({
      view: 'explore', ticker: null, day: null, focus: null, dataset: 'alfred:DCOILWTICO',
    })
    expect(readUrl('/explore', '?dataset=bad<script>')).toEqual({
      view: 'explore', ticker: null, day: null, focus: null,
    })
    expect(readUrl('/portfolio', '?dataset=alfred%3ADCOILWTICO')).toEqual({
      view: 'portfolio', ticker: null, day: null, focus: null,
    })
    expect(urlFor({ view: 'explore', dataset: 'alfred:DCOILWTICO' })).toBe('/explore?dataset=alfred%3ADCOILWTICO')
    expect(urlFor({ view: 'news', dataset: 'alfred:DCOILWTICO' })).toBe('/news')
    expect(canonicalUrl('/schedule', '?view=explore')).toBe('/explore')
  })
})
