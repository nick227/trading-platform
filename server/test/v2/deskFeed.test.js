import { describe, it, expect } from 'vitest'
import { loadFeed, askCanned, dismissMessage, checklistFacts } from '../../src/v2/deskFeed.js'
import { allowedActions, QA, CLIENT_HANDLERS } from '../../src/v2/deskTemplates.js'
import { memoryPrisma } from './support/memoryPrisma.js'

// S1 messages only; the desk's event messages (deskEvents.test.js) also show on a trading day.
const s1 = (items) => items.filter((i) => i.type === 'ai' || !['market_open', 'stop_guard', 'loss_lock', 'schwab_reconnect', 'eod_summary'].includes(i.templateKey))

const S = '2026-12-23'
const NOW = new Date('2026-12-23T14:00:00Z')

describe('Partner feed', () => {
  it('creates no welcome or checklist cards, and hides old ones (cockpit lift)', async () => {
    const db = memoryPrisma()
    db.deskMessage.rows.push({ id: 'old1', userId: 'u1', kind: 'system', templateKey: 'welcome', dedupeKey: 'welcome:v1', session: null, body: 'x', actions: [], createdAt: NOW })
    const first = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(first.items)).toEqual([])
    expect(first.questions).toHaveLength(QA.length)
    expect(db.deskMessage.rows.filter((r) => r.kind !== 'event')).toHaveLength(1)
    expect(db.aiDeskTurn.rows).toHaveLength(0)
  })

  it('still reads account facts for the checklist helper', async () => {
    const db = memoryPrisma()
    db.brokerConnection.rows.push({ id: 'b1', userId: 'u1', provider: 'alpaca', environment: 'alpaca_paper', status: 'active', revokedAt: null })
    db.calendarEvent.rows.push({ id: 'e1', userId: 'u1', kind: 'trade', state: 'planned', checkInAt: null })
    const facts = await checklistFacts(db, 'u1')
    expect(facts).toMatchObject({ alpacaPaper: true, scheduled: true, reviewed: false })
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
    await askCanned(db, { userId: 'u1', session: S, key: 'orders', now: new Date('2026-12-23T14:02:00Z') })
    await askCanned(db, { userId: 'u1', session: S, key: 'sizing', now: new Date('2026-12-23T14:03:00Z') })
    const feed = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(feed.items).map((i) => i.templateKey)).toEqual(['qa.orders', 'qa.sizing'])
    // Another day's feed doesn't carry today's answers.
    const tomorrow = await loadFeed(db, { userId: 'u1', session: '2026-12-24', now: NOW })
    expect(s1(tomorrow.items).map((i) => i.templateKey)).toEqual([])
    await expect(askCanned(db, { userId: 'u1', session: S, key: 'nope' })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('dismisses only the owner’s rows', async () => {
    const db = memoryPrisma()
    const a = await askCanned(db, { userId: 'u1', session: S, key: 'sizing', now: NOW })
    await expect(dismissMessage(db, { userId: 'u2', id: a.id })).rejects.toMatchObject({ statusCode: 404 })
    await dismissMessage(db, { userId: 'u1', id: a.id })
    const after = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(after.items)).toEqual([])
  })

  it('merges the session’s Ask AI turns in time order', async () => {
    const db = memoryPrisma()
    db.aiDeskTurn.rows.push({ id: 't1', userId: 'u1', session: S, action: 'chat', selectedId: null, message: 'hi', reply: { claims: [] }, createdAt: new Date('2026-12-23T15:00:00Z') })
    const feed = await loadFeed(db, { userId: 'u1', session: S, now: NOW })
    expect(s1(feed.items).map((i) => i.type)).toEqual(['ai'])
    expect(s1(feed.items)[0]).toMatchObject({ id: 't1', message: 'hi' })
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
