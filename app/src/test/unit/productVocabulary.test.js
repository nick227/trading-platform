import { describe, it, expect } from 'vitest'

// Product vocabulary guard: operational and retired terms must not reach user-facing text.
// Scans string literals and JSX text in app code. Admin screens keep raw diagnostics;
// alphaEnginePublic is maintained separately and is reviewed there.
const sources = import.meta.glob(['../../**/*.{js,jsx}', '!../../**/__tests__/**', '!../../test/**', '!../../features/admin/**', '!../../features/alphaEnginePublic/**'], { query: '?raw', import: 'default', eager: true })

const BANNED = [
  [/\bcommissioned\b/i, 'internal lab term: say "lab experiment" or "requested"'],
  [/\bbeta initialization\b/i, 'operational status'],
  [/\bmodel budget\b/i, 'internal configuration'],
  [/\bgrade queue\b/i, 'internal process'],
  [/\bprograms?\b/i, 'retired term: use "bot"'],
]

const TEXT = /'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`|>([^<>{}\n]*)</g

function userFacingHits(source) {
  const hits = []
  source.split('\n').forEach((line, index) => {
    const trimmed = line.trim()
    if (/^(import|export \* from|\/\/|\*|\/\*)/.test(trimmed)) return
    for (const match of line.matchAll(TEXT)) {
      const text = (match.slice(1).find(group => group !== undefined) ?? '').replace(/\$\{[^}]*\}/g, '')
      // Prose only: identifiers, paths, class names and test ids have no spaces.
      if (!/\s/.test(text.trim()) || /^[\w./:@?=&#${}-]+$/.test(text.trim())) continue
      if (/(^|\s)(tl|rk|aep)-[\w-]+/.test(text)) continue
      for (const [pattern, why] of BANNED) if (pattern.test(text)) hits.push(`${index + 1}: "${text.trim()}" (${why})`)
    }
  })
  return hits
}

describe('product vocabulary', () => {
  it('scans the app', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100)
  })
  it('keeps operational and retired terms out of user-facing text', () => {
    const problems = Object.entries(sources).flatMap(([file, source]) => userFacingHits(source).map(hit => `${file}:${hit}`))
    expect(problems).toEqual([])
  })
})
