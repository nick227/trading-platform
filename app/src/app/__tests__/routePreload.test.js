import { describe, expect, it, vi } from 'vitest'

describe('preloadRoute', () => {
  it('loads a destination’s code once however often it is hovered, and ignores unknown paths', async () => {
    vi.resetModules()
    const evaluated = vi.fn()
    vi.doMock('../../features/AssetsIndex', () => { evaluated(); return { default: () => null } })
    const { preloadRoute } = await import('../routePreload')
    expect(() => preloadRoute('/nowhere')).not.toThrow()
    preloadRoute('/assets')
    preloadRoute('/assets')
    await vi.waitFor(() => expect(evaluated).toHaveBeenCalledTimes(1))
  })
})
