import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { logoutFromServer, disconnectBroker, loginWithCredentials, getBrokerStatus } from '../profileClient'

afterEach(() => vi.unstubAllGlobals())

describe('profileClient requests', () => {
  it('sign-out and disconnect send no JSON content-type without a body (the API rejects an empty JSON body)', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }))
    vi.stubGlobal('fetch', fetch)
    await logoutFromServer()
    await disconnectBroker()
    for (const [, opts] of fetch.mock.calls) {
      expect(opts.headers?.['Content-Type']).toBeUndefined()
      expect(opts.credentials).toBe('include')
    }
    expect(fetch.mock.calls[0][0]).toBe('/api/auth/logout')
  })

  it('still declares JSON when a body is sent', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ id: 'u' }) }))
    vi.stubGlobal('fetch', fetch)
    await loginWithCredentials('a@example.test', 'pw')
    expect(fetch.mock.calls[0][1].headers['Content-Type']).toBe('application/json')
  })
})

describe('profileClient session caches', () => {
  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })))
    await logoutFromServer()
  })
  const brokerFetch = (status) => vi.fn(async (url) => ({ ok: true, json: async () => (url.includes('broker') ? status : {}) }))

  it('a new sign-in never reuses the previous account’s broker status', async () => {
    vi.stubGlobal('fetch', brokerFetch({ connected: true, owner: 'A' }))
    expect(await getBrokerStatus()).toMatchObject({ owner: 'A' })
    vi.stubGlobal('fetch', brokerFetch({ connected: false, owner: 'B' }))
    await loginWithCredentials('b@example.test', 'pw')
    expect(await getBrokerStatus()).toMatchObject({ owner: 'B' })
  })

  it('a failed sign-out still forgets the account', async () => {
    vi.stubGlobal('fetch', brokerFetch({ connected: true, owner: 'A' }))
    expect(await getBrokerStatus()).toMatchObject({ owner: 'A' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(logoutFromServer()).rejects.toThrow('offline')
    vi.stubGlobal('fetch', brokerFetch({ connected: false, owner: 'nobody' }))
    expect(await getBrokerStatus()).toMatchObject({ owner: 'nobody' })
  })
})
