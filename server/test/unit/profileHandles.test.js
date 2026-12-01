import { describe, expect, it } from 'vitest'
import { canonicalProfileHandle, personalityStarter } from '../../src/services/community/personalityRoster.js'
import { lookupHandle, normalizeHandle } from '../../src/services/community/profileDomain.js'

describe('profile handles', () => {
  it('keeps the public name separate from the strategy key', () => {
    expect(canonicalProfileHandle('momentum-ai')).toBe('julian')
    expect(lookupHandle('momentum-ai')).toBe('julian')
    expect(personalityStarter('momentum-ai').name).toBe('Julian')
    expect(personalityStarter('julian').name).toBe('Julian')
    expect(() => normalizeHandle('julian')).toThrow(/reserved/i)
    expect(() => normalizeHandle('momentum-ai')).toThrow(/reserved/i)
  })
})
