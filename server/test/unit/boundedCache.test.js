import { describe, it, expect } from 'vitest'
import { BoundedCache } from '../../src/utils/boundedCache.js'

describe('BoundedCache', () => {
  it('evicts the least-recently-used key when capacity is exceeded', () => {
    let t = 1000
    const cache = new BoundedCache({ maxSize: 2, defaultTtlMs: 10_000, now: () => t })

    cache.set('a', 1)
    cache.set('b', 2)
    // Touch 'a' so 'b' becomes LRU
    expect(cache.get('a')).toBe(1)

    cache.set('c', 3)
    expect(cache.size).toBe(2)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(1)
    expect(cache.get('c')).toBe(3)
  })

  it('does not evict another key when overwriting an existing key at maxSize', () => {
    const cache = new BoundedCache({ maxSize: 2, defaultTtlMs: 10_000 })
    cache.set('a', 1)
    cache.set('b', 2)
    cache.set('a', 10)

    expect(cache.size).toBe(2)
    expect(cache.get('a')).toBe(10)
    expect(cache.get('b')).toBe(2)
    expect(cache.getStats().evictions).toBe(0)
  })

  it('prunes expired entries before evicting live ones', () => {
    let t = 1000
    const cache = new BoundedCache({ maxSize: 2, defaultTtlMs: 500, now: () => t })
    cache.set('a', 1, 100)
    cache.set('b', 2, 1000)

    t = 1200 // 'a' expired, 'b' still valid
    cache.set('c', 3, 1000)

    expect(cache.size).toBe(2)
    expect(cache.get('a')).toBeUndefined()
    expect(cache.get('b')).toBe(2)
    expect(cache.get('c')).toBe(3)
    expect(cache.getStats().evictions).toBe(0)
  })
})
