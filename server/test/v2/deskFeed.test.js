import { describe, it, expect } from 'vitest'
import { loadFeed, askCanned, dismissMessage, checklistFacts } from '../../src/v2/deskFeed.js'
import { allowedActions, QA, CLIENT_HANDLERS } from '../../src/v2/deskTemplates.js'
import { memoryPrisma } from './support/memoryPrisma.js'

// S1 messages only; the desk's event messages (deskEvents.test.js) also show on a trading day.
const s1 = (items) => items.filter((i) => i.type === 'ai' || !['market_open', 'stop_guard', 'loss_lock', 'schwab_reconnect', 'eod_summary'].includes(i.templateKey))

const S = '2026-12-23'
const NOW = new Date('2026-12-23T14:00:00Z')

describe('Partner feed', () => {
  it('seeds the welcome and the checklist once, with no AI', async () => {
    const db = memoryPrisma()
    const first = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(first.items).map((i) => i.templateKey)).toEqual(['welcome', 'getting_started'])
    expect(s1(first.items)[0].actions.map((a) => a.label)).toEqual(['Try a sample day', 'Connect Alpaca Paper', 'Set risk limits'])
    expect(first.questions).toHaveLength(QA.length)
    await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(db.deskMessage.rows.filter((r) => r.kind !== 'event')).toHaveLength(2)
    expect(db.aiDeskTurn.rows).toHaveLength(0)
  })

  it('ticks the checklist off from account facts, not clicks', async () => {
    const db = memoryPrisma()
    const t0 = new Date('2026-12-01T00:00:00Z')
    db.riskProfile.rows.push({ userId: 'u1', createdAt: t0, updatedAt: new Date(t0.getTime() + 500) }) // signup only
    let facts = await checklistFacts(db, 'u1')
    expect(facts).toEqual({ riskSet: false, alpacaPaper: false, scheduled: false, reviewed: false })

    db.riskProfile.rows[0].updatedAt = new Date('2026-12-02T00:00:00Z')
    db.brokerConnection.rows.push({ id: 'b1', userId: 'u1', provider: 'alpaca', environment: 'alpaca_paper', status: 'active', revokedAt: null })
    db.calendarEvent.rows.push({ id: 'e1', userId: 'u1', kind: 'trade', state: 'planned', checkInAt: null })
    facts = await checklistFacts(db, 'u1')
    expect(facts).toEqual({ riskSet: true, alpacaPaper: true, scheduled: true, reviewed: false })

    const feed = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    const list = feed.items.find((i) => i.templateKey === 'getting_started')
    expect(list.complete).toBe(false)
    expect(list.checklist.map((s) => [s.key, s.done])).toEqual([['risk', true], ['alpaca', true], ['scheduled', true], ['reviewed', false]])
    expect(list.checklist[3].actions).toEqual([expect.objectContaining({ type: 'client', handler: 'open_evening_review' })])
    expect(list.checklist[0].actions).toEqual([])

    db.calendarEvent.rows[0].checkInAt = NOW
    const done = (await loadFeed(db, { userId: 'u1', session: S, now: NOW })).items.find((i) => i.templateKey === 'getting_started')
    expect(done.complete).toBe(true)
    expect(done.body).toMatch(/finished every setup step/)
  })

  it('a paper connection that is revoked or live does not count', async () => {
    const db = memoryPrisma()
    db.brokerConnection.rows.push({ id: 'b1', userId: 'u1', provider: 'alpaca', environment: 'alpaca_live', status: 'active', revokedAt: null })
    db.brokerConnection.rows.push({ id: 'b2', userId: 'u1', provider: 'alpaca', environment: 'alpaca_paper', status: 'active', revokedAt: NOW })
    expect((await checklistFacts(db, 'u1')).alpacaPaper).toBe(false)
  })

  it('records canned answers in the session feed; asking again moves it to the end', async () => {
    const db = memoryPrisma()
    await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    const a = await askCanned(db, { userId: 'u1', session: S, key: 'sizing', now: new Date('2026-12-23T14:01:00Z') })
    expect(a).toMatchObject({ question: 'How is my position size worked out?', templateKey: 'qa.sizing' })
    await askCanned(db, { userId: 'u1', session: S, key: 'lock', now: new Date('2026-12-23T14:02:00Z') })
    await askCanned(db, { userId: 'u1', session: S, key: 'sizing', now: new Date('2026-12-23T14:03:00Z') })
    const feed = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(feed.items).map((i) => i.templateKey)).toEqual(['welcome', 'getting_started', 'qa.lock', 'qa.sizing'])
    // Another day's feed doesn't carry today's answers.
    const tomorrow = await loadFeed(db, { userId: 'u1', session: '2026-12-24', now: NOW })
    expect(s1(tomorrow.items).map((i) => i.templateKey)).toEqual(['welcome', 'getting_started'])
    await expect(askCanned(db, { userId: 'u1', session: S, key: 'nope' })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('dismisses only the owner’s rows, and a dismissed checklist stops reading account facts', async () => {
    const db = memoryPrisma()
    const feed = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    const list = feed.items.find((i) => i.templateKey === 'getting_started')
    await expect(dismissMessage(db, { userId: 'u2', id: list.id })).rejects.toMatchObject({ statusCode: 404 })
    await dismissMessage(db, { userId: 'u1', id: list.id })
    let reads = 0
    const count = db.brokerConnection.count
    db.brokerConnection.count = async (a) => { reads += 1; return count(a) }
    const after = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(after.items).map((i) => i.templateKey)).toEqual(['welcome'])
    expect(reads).toBe(0)
  })

  it('merges the session’s Ask AI turns in time order', async () => {
    const db = memoryPrisma()
    db.aiDeskTurn.rows.push({ id: 't1', userId: 'u1', session: S, action: 'chat', selectedId: null, message: 'hi', reply: { claims: [] }, createdAt: new Date('2026-12-23T15:00:00Z') })
    const feed = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(feed.items).map((i) => i.type)).toEqual(['system', 'system', 'ai'])
    expect(s1(feed.items)[2]).toMatchObject({ id: 't1', message: 'hi' })
  })

  it('drops buttons outside the allowlist', () => {
    const kept = allowedActions([
      { label: 'ok', type: 'client', handler: CLIENT_HANDLERS[0] },
      { label: 'bad', type: 'client', handler: 'place_order' },
      { label: 'ok', type: 'route', to: '/settings/risk' },
      { label: 'bad', type: 'route', to: 'https://evil.example' },
      { label: 'bad', type: 'route', to: '//evil.example' },
      { label: 'ok', type: 'prompt', prompt: 'review_week' },
      { label: 'bad', type: 'prompt', prompt: 'anything' },
      { label: '', type: 'route', to: '/live' },
    ])
    expect(kept.map((a) => a.type)).toEqual(['client', 'route', 'prompt'])
  })

  it('every template button passes its own allowlist', () => {
    for (const q of QA) expect(allowedActions(q.actions)).toHaveLength(q.actions.length)
  })
})
