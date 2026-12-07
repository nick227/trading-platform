import { describe, expect, it } from 'vitest'
import { replayPacks } from '../../src/sessionDesk/packFixtures.js'
import { demoSessionSpecs } from '../../src/sessionDesk/demoSessions.js'
import { checkpointFromSpec, runFixture } from '../../src/sessionDesk/runPack.js'
import { canonicalFromPack } from '../../src/sessionDesk/replayPackAdapter.js'

describe('session desk engines', () => {
  it('runs each pack twice into the same checkpoint', () => {
    for (const spec of demoSessionSpecs) {
      const pack = replayPacks.find(item => item.slug === spec.packSlug)
      const first = runFixture(pack, spec)
      const second = runFixture(pack, spec)
      expect(first).toEqual(second)
      expect(first).toEqual(checkpointFromSpec(pack, spec))
    }
  })

  it('marks replay provenance and naive gamma on every pack', () => {
    for (const pack of replayPacks) {
      const canonical = canonicalFromPack(pack)
      expect(canonical.gex.calculationType).toBe('naive')
      expect(canonical.gex.meta.isReplay).toBe(true)
      expect(canonical.gex.meta.isProxy).toBe(pack.isProxy)
      expect(canonical.bars.every(bar => bar.meta.isReplay)).toBe(true)
    }
  })
})
