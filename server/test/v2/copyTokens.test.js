import { describe, it, expect } from 'vitest'
import { SETUP_NAMES, setupName, SOURCE_LABELS, sourceLabel, DISCLOSURES } from '../../src/v2/copyTokens.js'
import { SETUP_NAMES as FROM_EXPLAIN } from '../../src/v2/explain.js'
import { readFileSync } from 'node:fs'

describe('copyTokens', () => {
  it('is the only setup-name table (explain re-exports it) and uses typographic apostrophes', () => {
    expect(FROM_EXPLAIN).toBe(SETUP_NAMES)
    for (const name of Object.values(SETUP_NAMES)) expect(name).not.toContain("'")
    expect(setupName('pd_reclaim')).toBe('Back Above Yesterday’s High')
    expect(setupName('nope')).toBe('Idea')
  })
  it('labels every source the brief and the why-rows emit; unknown keys never leak', () => {
    for (const k of ['measured', 'rule', 'settings', 'plan', 'idea', 'earnings', 'macro', 'budget', 'journal', 'record', 'user', 'opinion']) {
      expect(SOURCE_LABELS[k]).toBeTruthy()
    }
    expect(sourceLabel('macro')).toBe('Economic calendar')
    expect(sourceLabel('internal_thing')).toBe('Note')
  })
  it('names /disclosures per the shell spec: Methodology in nav, Disclosures in the footer', () => {
    expect(DISCLOSURES).toMatchObject({ path: '/disclosures', navLabel: 'Methodology', footerLabel: 'Disclosures' })
  })
  it('every source key the brief and the why-rows emit has a label', () => {
    const read = (f) => readFileSync(new URL(`../../src/v2/${f}`, import.meta.url), 'utf8')
    const brief = [...read('brief.js').matchAll(/, '([a-z_]+)'\)\s*$/gm)].map((m) => m[1])
    const why = [...read('explain.js').matchAll(/source: (?:n\.kind === 'trade' \? )?'([a-z_ ]+)'(?: : '([a-z_]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean)
    expect(brief).toContain('macro')
    expect(why).toContain('settings')
    for (const k of [...brief, ...why]) expect(SOURCE_LABELS, k).toHaveProperty(k)
  })
})
