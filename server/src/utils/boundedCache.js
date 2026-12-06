/**
 * Bounded LRU + TTL cache utility.
 *
 * Uses Map insertion order for O(1) LRU eviction:
 * - Overwriting an existing key refreshes its position without evicting another key.
 * - Expired entries are evicted on read and during capacity checks.
 */
export class BoundedCache {
  constructor({ maxSize = 500, defaultTtlMs = 300_000, now = () => Date.now() } = {}) {
    if (!Number.isInteger(maxSize) || maxSize < 1) {
      throw new RangeError(`BoundedCache maxSize must be a positive integer (got ${maxSize})`)
    }
    this.maxSize = maxSize
    this.defaultTtlMs = defaultTtlMs
    this.now = now
    this.map = new Map()
    this.hits = 0
    this.misses = 0
    this.evictions = 0
  }

  get size() {
    return this.map.size
  }

  has(key) {
    return this.getEntry(key, { touch: false, countMetrics: false }) !== null
  }

  get(key) {
    const entry = this.getEntry(key, { touch: true, countMetrics: true })
    return entry ? entry.value : undefined
  }

  /**
   * Returns the raw entry `{ value, expiresAt, createdAt, meta }` even if expired
   * when `allowExpired` is true (useful for stale-while-revalidate patterns).
   */
  getEntry(key, { touch = true, countMetrics = false, allowExpired = false } = {}) {
    const entry = this.map.get(key)
    if (!entry) {
      if (countMetrics) this.misses++
      return null
    }

    const currentTime = this.now()
    const expired = entry.expiresAt !== Infinity && currentTime > entry.expiresAt
    if (expired && !allowExpired) {
      this.map.delete(key)
      if (countMetrics) this.misses++
      return null
    }

    if (touch) {
      this.map.delete(key)
      this.map.set(key, entry)
    }

    if (countMetrics) {
      if (expired) this.misses++
      else this.hits++
    }
    return entry
  }

  set(key, value, ttlMs = this.defaultTtlMs, meta = undefined) {
    const currentTime = this.now()
    const expiresAt = ttlMs === Infinity ? Infinity : currentTime + ttlMs

    if (this.map.has(key)) {
      this.map.delete(key)
    } else if (this.map.size >= this.maxSize) {
      this.pruneExpired(currentTime)
      while (this.map.size >= this.maxSize) {
        const oldestKey = this.map.keys().next().value
        if (oldestKey === undefined) break
        this.map.delete(oldestKey)
        this.evictions++
      }
    }

    this.map.set(key, { value, expiresAt, createdAt: currentTime, meta })
    return value
  }

  delete(key) {
    return this.map.delete(key)
  }

  clear() {
    this.map.clear()
    this.hits = 0
    this.misses = 0
    this.evictions = 0
  }

  keys() {
    return this.map.keys()
  }

  values() {
    return this.map.values()
  }

  entries() {
    return this.map.entries()
  }

  pruneExpired(currentTime = this.now()) {
    let removed = 0
    for (const [k, entry] of this.map.entries()) {
      if (entry.expiresAt !== Infinity && currentTime > entry.expiresAt) {
        this.map.delete(k)
        removed++
      }
    }
    return removed
  }

  getStats() {
    const total = this.hits + this.misses
    return {
      size: this.map.size,
      maxSize: this.maxSize,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total > 0 ? Number(((this.hits / total) * 100).toFixed(2)) : 0
    }
  }
}
