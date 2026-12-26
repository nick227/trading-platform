/**
 * Server-side push alerts (SPEC_PUSH_ALERTS_AND_RITUALS.md §2, test checklist items 1–9).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { Writable } from 'node:stream'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { sessionToken } from '../support/authFixture.js'

const h = vi.hoisted(() => ({ db: null, logs: [] }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: {}, warmCache: async () => {} }))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { default: jwt } = await import('@fastify/jwt')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')
const { createAlertDispatcher, alertMessage, withRetry } = await import('../../src/v2/alertDispatcher.js')
const { validateDiscordUrl, validateTelegram, validatePushSubscription, createWebhook } = await import('../../src/v2/alertChannels.js')

const DISCORD_SECRET = 'DISCORD_SECRET_SENTINEL_abcdefghij'
const DISCORD_URL = `https://discord.com/api/webhooks/123456789012345678/${DISCORD_SECRET}`
const TG_TOKEN = '1234567:TELEGRAM_TOKEN_SENTINEL_abcdefghijklmn'
const PUSH = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'BPUSHKEY_p256dh', auth: 'PUSHAUTH' }, deviceLabel: 'Laptop' }
const quiet = { info() {}, warn() {}, error() {} }
const nowAt = new Date('2026-12-22T15:00:00Z')

let app
const fetchSpy = vi.fn()

beforeAll(async () => {
  h.db = createMemoryPrisma()
  const stream = new Writable({ write(chunk, _enc, cb) { h.logs.push(chunk.toString()); cb() } })
  app = Fastify({ logger: { level: 'trace', stream } })
  await app.register(cookie)
  await app.register(jwt, { secret: 'test', cookie: { cookieName: 'access_token', signed: false } })
  await registerRoutes(app)
  await app.ready()
  vi.stubGlobal('fetch', fetchSpy)
})
afterAll(async () => { vi.unstubAllGlobals(); await app.close() })
beforeEach(async () => {
  h.db.reset()
  h.logs.length = 0
  fetchSpy.mockReset()
  fetchSpy.mockResolvedValue({ status: 204 })
  for (const id of ['usr_a', 'usr_b']) {
    await h.db.user.create({ data: { id, email: `${id}@example.test`, fullName: id, role: 'user', status: 'active', passwordHash: 'x', emailVerifiedAt: new Date(), subscription: { status: 'ACTIVE', plan: 'BETA' } } })
  }
  await h.db.calendarEvent.create({ data: { id: 'ev1', userId: 'usr_a', symbol: 'NVDA', session: '2026-12-22', state: 'watching', kind: 'trade' } })
  await h.db.calendarEventVersion.create({ data: { id: 'v1', eventId: 'ev1', version: 1, entryPrice: 141.9, stopPrice: 140.74, goalPrice: 144.13,
    windowStartAt: new Date('2026-12-22T14:35:00Z'), windowEndAt: new Date('2026-12-22T15:30:00Z'), sizingInputs: { riskCents: 10_000 } } })
})

const as = (id) => ({ authorization: `Bearer ${sessionToken(app, id)}` })
const call = (method, url, id, payload) => app.inject({ method, url, payload, headers: id ? as(id) : {} })
const fire = (over = {}) => ({ id: `af_${Math.random().toString(36).slice(2)}`, eventId: 'ev1', versionId: 'v1', kind: 'trigger', price: 141.9, feed: 'iex', firedAt: nowAt, ...over })
const addPush = (over = {}) => h.db.pushSubscription.create({ data: { id: 'ps1', userId: 'usr_a', endpoint: PUSH.endpoint, p256dh: 'k', auth: 'a', ...over } })
const addDiscord = async (over = {}) => {
  const view = await createWebhook(h.db, 'usr_a', { provider: 'discord', url: DISCORD_URL, label: 'Desk' })
  if (Object.keys(over).length) await h.db.alertWebhook.update({ where: { id: view.id }, data: over })
  return view
}
const ENV = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', APP_BASE_URL: 'https://app.example.test' }
function dispatcher(over = {}) {
  const webPush = { sendNotification: vi.fn(async () => ({ statusCode: 201 })) }
  const d = createAlertDispatcher({ prisma: h.db, env: ENV, log: quiet, webPush, fetchImpl: fetchSpy, now: () => nowAt, sleep: async () => {}, setTimer: () => 0, clearTimer: () => {}, ...over })
  return { d, webPush: over.webPush ?? webPush }
}
const deliveries = () => h.db.alertDelivery.findMany({})

describe('dispatcher', () => {
  it('sends a trigger to push + webhook with the spec message, and records one delivery each', async () => {
    await addPush()
    await addDiscord()
    const { d, webPush } = dispatcher()
    d.enqueue(fire({ id: 'af1' }))
    await d.drain()
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1)
    const payload = JSON.parse(webPush.sendNotification.mock.calls[0][1])
    expect(payload).toMatchObject({ title: 'NVDA hit $141.90 — your entry price (Watching)', tag: 'ev1', url: 'https://app.example.test/live?ticker=NVDA&day=2026-12-22' })
    expect(payload.body).toMatch(/^BUY \d+ NVDA LIMIT \$141\.\d\d · STOP \$140\.74 · TARGET \$144\.13\nMax risk \$[\d.]+ at limit \$141\.\d\d \(\$[\d.]+ at \$141\.90\) · Window closes 9:30 AM CT$/)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe(DISCORD_URL)
    expect(init.redirect).toBe('manual')
    expect(JSON.parse(init.body).allowed_mentions).toEqual({ parse: [] })
    expect((await deliveries()).map((r) => [r.channelKind, r.status])).toEqual([['web_push', 'sent'], ['discord', 'sent']])
  })

  it('#2 the same alert twice (enqueue again, sweep, second process) sends once per channel', async () => {
    await addDiscord()
    const f = await h.db.alertFire.create({ data: fire({ id: 'af_dup' }) })
    const a = dispatcher().d
    a.enqueue(f)
    a.enqueue(f)
    await a.drain()
    const b = dispatcher().d // a restarted worker: empty memory, same DB
    expect(await b.sweep()).toBe(1)
    await b.drain()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(await deliveries()).toHaveLength(1)
  })

  it('restart sweep: an alert written before a crash is delivered exactly once', async () => {
    await addPush()
    await h.db.alertFire.create({ data: fire({ id: 'af_crash', firedAt: new Date(nowAt.getTime() - 3 * 60_000) }) })
    await h.db.alertFire.create({ data: fire({ id: 'af_old', firedAt: new Date(nowAt.getTime() - 30 * 60_000) }) })
    const { d, webPush } = dispatcher()
    await d.sweep()
    await d.drain()
    await d.sweep()
    await d.drain()
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1)
    expect((await deliveries()).map((r) => r.alertFireId)).toEqual(['af_crash'])
  })

  it('#3 Web Push 410 Gone retires the device', async () => {
    await addPush()
    const webPush = { sendNotification: vi.fn(async () => { throw Object.assign(new Error('Gone https://fcm…'), { statusCode: 410 }) }) }
    const { d } = dispatcher({ webPush })
    d.enqueue(fire())
    await d.drain()
    const sub = await h.db.pushSubscription.findUnique({ where: { id: 'ps1' } })
    expect(sub.active).toBe(false)
    expect(sub.revokedAt).toBeTruthy()
    expect((await deliveries())[0]).toMatchObject({ status: 'pruned', httpStatus: 410, errorMessage: 'HTTP 410', attempts: 1 })
  })

  it('#4 five permanent webhook errors in a row pause it with lastError; a success in between resets', async () => {
    const hook = await addDiscord()
    fetchSpy.mockResolvedValue({ status: 401 })
    const { d } = dispatcher()
    for (let i = 0; i < 4; i += 1) { d.enqueue(fire()); await d.drain() }
    expect((await h.db.alertWebhook.findUnique({ where: { id: hook.id } })).consecutiveFailures).toBe(4)
    fetchSpy.mockResolvedValueOnce({ status: 204 })
    d.enqueue(fire()); await d.drain()
    expect((await h.db.alertWebhook.findUnique({ where: { id: hook.id } })).consecutiveFailures).toBe(0)
    for (let i = 0; i < 5; i += 1) { d.enqueue(fire()); await d.drain() }
    const row = await h.db.alertWebhook.findUnique({ where: { id: hook.id } })
    expect(row).toMatchObject({ active: false, consecutiveFailures: 5, lastError: 'HTTP 401' })
    expect(fetchSpy).toHaveBeenCalledTimes(10) // 401 is never retried
  })

  it('retries network errors, 429 and 5xx (1 s, 3 s) but not other 4xx', async () => {
    const sleeps = []
    const sleep = async (ms) => { sleeps.push(ms) }
    const seq = (codes) => { let i = 0; return async () => { const c = codes[i++] ?? null; return { ok: c != null && c < 300, httpStatus: c } } }
    expect(await withRetry(seq([503, 429, 204]), { sleep })).toMatchObject({ ok: true, attempts: 3 })
    expect(sleeps).toEqual([1000, 3000])
    expect(await withRetry(seq([500, 500, 500, 204]), { sleep })).toMatchObject({ ok: false, attempts: 3 })
    expect(await withRetry(seq([400, 204]), { sleep })).toMatchObject({ ok: false, attempts: 1 })
    expect(await withRetry(seq([null, 204]), { sleep })).toMatchObject({ ok: true, attempts: 2 })
  })

  it('#1 a webhook that hangs does not hold up enqueue', async () => {
    await addDiscord()
    fetchSpy.mockImplementation(() => new Promise(() => {})) // never answers
    const { d } = dispatcher()
    const t0 = performance.now()
    for (let i = 0; i < 20; i += 1) d.enqueue(fire())
    expect(performance.now() - t0).toBeLessThan(50)
    expect(d.stats()).toMatchObject({ enqueued: 20 })
  })

  it('a real 4 s timeout is passed to every webhook request', async () => {
    await addDiscord()
    const { d } = dispatcher()
    d.enqueue(fire()); await d.drain()
    expect(fetchSpy.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })

  it('#7 close-out alerts reach channels; window_open / window_close never do', async () => {
    await addPush()
    const { d, webPush } = dispatcher()
    for (const kind of ['window_open', 'window_close']) d.enqueue(fire({ kind }))
    await d.drain()
    expect(webPush.sendNotification).not.toHaveBeenCalled()
    d.enqueue(fire({ kind: 'close_out_warning', price: null }))
    await d.drain()
    expect(JSON.parse(webPush.sendNotification.mock.calls[0][1])).toMatchObject({ title: 'Close-out in 10 min — NVDA is still open', body: 'Default rule closes day trades before the bell.' })
  })

  it('#8 stale_feed: at most once per 5 minutes per user, push only by default', async () => {
    await addPush()
    await addDiscord()
    let clock = nowAt
    const { d, webPush } = dispatcher({ now: () => clock })
    d.enqueue(fire({ kind: 'stale_feed', price: null })); await d.drain()
    clock = new Date(nowAt.getTime() + 4 * 60_000)
    d.enqueue(fire({ kind: 'stale_feed', price: null })); await d.drain()
    clock = new Date(nowAt.getTime() + 6 * 60_000)
    d.enqueue(fire({ kind: 'stale_feed', price: null })); await d.drain()
    expect(webPush.sendNotification).toHaveBeenCalledTimes(2)
    expect(fetchSpy).not.toHaveBeenCalled() // webhook default kinds exclude stale_feed
  })

  it('stop / goal messages match the spec', () => {
    const m = alertMessage(fire({ kind: 'stop', price: 140.74 }), { symbol: 'NVDA', session: '2026-12-22', version: null, appUrl: 'https://x' })
    expect(m).toMatchObject({ title: 'NVDA dropped to $140.74 — your stop', body: 'Record your exit in CadenceDesk so your daily budget stays accurate.' })
  })

  it('logs and delivery rows never hold a webhook secret, even when the request fails', async () => {
    await addDiscord()
    fetchSpy.mockRejectedValue(new Error(`connect ECONNREFUSED ${DISCORD_URL}`))
    const lines = []
    const log = { info: (o, m) => lines.push(JSON.stringify(o) + m), warn: (o, m) => lines.push(JSON.stringify(o) + m), error: (o, m) => lines.push(JSON.stringify(o) + m) }
    const { d } = dispatcher({ log })
    d.enqueue(fire()); await d.drain()
    const all = lines.join('\n') + JSON.stringify(await deliveries())
    expect(all).not.toContain(DISCORD_SECRET)
    expect((await deliveries())[0]).toMatchObject({ status: 'failed', errorMessage: 'network_error', attempts: 3 })
  })
})

describe('#5 allowlists', () => {
  it('Discord: https + discord.com/discordapp.com + /api/webhooks/<id>/<token> only', () => {
    expect(validateDiscordUrl(DISCORD_URL)).toBe(DISCORD_URL)
    expect(validateDiscordUrl(DISCORD_URL.replace('discord.com', 'discordapp.com'))).toContain('discordapp.com')
    for (const bad of [
      DISCORD_URL.replace('https', 'http'),
      DISCORD_URL.replace('discord.com', 'evil.com'),
      DISCORD_URL.replace('discord.com', 'discord.com.evil.com'),
      DISCORD_URL.replace('discord.com', '127.0.0.1'),
      DISCORD_URL.replace('discord.com', '169.254.169.254'),
      DISCORD_URL.replace('discord.com', 'discord.com:8443'),
      DISCORD_URL.replace('https://', 'https://user:pw@'),
      'https://discord.com/api/channels/1/messages',
      'https://discord.com/api/webhooks/123/../../users/@me',
      'not a url',
    ]) expect(() => validateDiscordUrl(bad), bad).toThrow()
  })

  it('Telegram: token and chat id shapes; the endpoint host is fixed', async () => {
    expect(validateTelegram({ botToken: TG_TOKEN, chatId: '-1001234567' })).toEqual({ botToken: TG_TOKEN, chatId: '-1001234567' })
    for (const t of ['abc', '1234:short', `${TG_TOKEN}/../x`, `${TG_TOKEN}@evil.com`]) expect(() => validateTelegram({ botToken: t, chatId: '1' })).toThrow()
    expect(() => validateTelegram({ botToken: TG_TOKEN, chatId: 'x; drop' })).toThrow()
    const hook = await createWebhook(h.db, 'usr_a', { provider: 'telegram', botToken: TG_TOKEN, chatId: '42' })
    expect(hook.mask).toBe('…klmn')
    const { d } = dispatcher()
    d.enqueue(fire()); await d.drain()
    expect(fetchSpy.mock.calls[0][0]).toBe(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`)
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toMatchObject({ chat_id: '42' })
  })

  it('push endpoints must be a known browser push service', () => {
    expect(validatePushSubscription(PUSH).endpoint).toBe(PUSH.endpoint)
    for (const endpoint of ['https://web.push.apple.com/QF', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
      expect(validatePushSubscription({ ...PUSH, endpoint }).endpoint).toBe(endpoint)
    }
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x']) {
      expect(() => validatePushSubscription({ ...PUSH, endpoint }), endpoint).toThrow()
    }
  })
})

describe('/api/v2/alerts channel routes', () => {
  it('need a verified session', async () => {
    expect((await call('GET', '/api/v2/alerts/channels')).statusCode).toBe(401)
  })

  it('#6 channels list masks secrets; nothing secret in any response or log', async () => {
    const created = await call('POST', '/api/v2/alerts/webhooks', 'usr_a', { provider: 'discord', url: DISCORD_URL, label: 'Desk' })
    expect(created.statusCode).toBe(200)
    expect(created.json().data).toMatchObject({ provider: 'discord', label: 'Desk', mask: '…ghij', eventKinds: ['trigger', 'stop', 'goal', 'close_out_warning', 'close_out', 'reminder', 'price_alert'] })
    const tg = await call('POST', '/api/v2/alerts/webhooks', 'usr_a', { provider: 'telegram', botToken: TG_TOKEN, chatId: '42' })
    expect(tg.statusCode).toBe(200)
    expect((await call('POST', '/api/v2/alerts/push-subscriptions', 'usr_a', PUSH)).statusCode).toBe(200)
    const list = await call('GET', '/api/v2/alerts/channels', 'usr_a')
    expect(list.json().data).toMatchObject({ pushSubscriptions: [{ deviceLabel: 'Laptop', service: 'fcm.googleapis.com' }], deliveryStats24h: { sent: 0, failed: 0, pruned: 0 } })
    expect(list.json().data.webhooks).toHaveLength(2)
    const everything = [created.body, tg.body, list.body, h.logs.join('\n')].join('\n')
    for (const s of [DISCORD_SECRET, 'TELEGRAM_TOKEN_SENTINEL', 'secretEncrypted']) expect(everything).not.toContain(s)
    // Stored encrypted, not in the clear.
    const [row] = await h.db.alertWebhook.findMany({ where: { provider: 'discord' } })
    expect(row.secretEncrypted).not.toContain(DISCORD_SECRET)
  })

  it('rejects a webhook outside the allowlist', async () => {
    const res = await call('POST', '/api/v2/alerts/webhooks', 'usr_a', { provider: 'discord', url: 'https://169.254.169.254/api/webhooks/1/x' })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('BAD_WEBHOOK_URL')
  })

  it('PATCH / DELETE only my own webhook; re-enabling resets failures', async () => {
    const hook = await addDiscord({ active: false, consecutiveFailures: 5, lastError: 'HTTP 401' })
    expect((await call('PATCH', `/api/v2/alerts/webhooks/${hook.id}`, 'usr_b', { active: true })).statusCode).toBe(404)
    const res = await call('PATCH', `/api/v2/alerts/webhooks/${hook.id}`, 'usr_a', { active: true, eventKinds: ['trigger', 'stale_feed'] })
    expect(res.json().data).toMatchObject({ active: true, consecutiveFailures: 0, lastError: null, eventKinds: ['trigger', 'stale_feed'] })
    expect((await call('PATCH', `/api/v2/alerts/webhooks/${hook.id}`, 'usr_a', { eventKinds: ['window_open'] })).statusCode).toBe(400)
    expect((await call('DELETE', `/api/v2/alerts/webhooks/${hook.id}`, 'usr_b')).statusCode).toBe(404)
    expect((await call('DELETE', `/api/v2/alerts/webhooks/${hook.id}`, 'usr_a')).statusCode).toBe(200)
  })

  it('push subscription: dedupe by endpoint (moves to the new owner); delete only my own', async () => {
    await call('POST', '/api/v2/alerts/push-subscriptions', 'usr_a', PUSH)
    await call('POST', '/api/v2/alerts/push-subscriptions', 'usr_b', PUSH)
    const rows = await h.db.pushSubscription.findMany({})
    expect(rows).toHaveLength(1)
    expect(rows[0].userId).toBe('usr_b')
    expect((await call('DELETE', `/api/v2/alerts/push-subscriptions/${rows[0].id}`, 'usr_a')).statusCode).toBe(404)
    expect((await call('DELETE', `/api/v2/alerts/push-subscriptions/${rows[0].id}`, 'usr_b')).statusCode).toBe(200)
    expect((await h.db.pushSubscription.findUnique({ where: { id: rows[0].id } })).active).toBe(false)
  })

  it('test ping: sends the spec text to webhooks, 3 per minute', async () => {
    await addDiscord()
    const res = await call('POST', '/api/v2/alerts/test', 'usr_a', {})
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({ sent: 1 })
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body).content).toBe('Test ping from CadenceDesk — alerts are working.')
    await call('POST', '/api/v2/alerts/test', 'usr_a', {})
    await call('POST', '/api/v2/alerts/test', 'usr_a', {})
    const limited = await call('POST', '/api/v2/alerts/test', 'usr_a', {})
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBeTruthy()
  })
})

describe('cooldown_ended (opt-in step-back over)', () => {
  // A losing sale at 14:52 started a step-back that ended at 14:57; the clock check runs at 15:00 (nowAt).
  const ended = new Date('2026-12-22T14:57:00Z')
  async function stepBack(over = {}) {
    await h.db.tradeFill.create({ data: { id: 'tf1', userId: 'usr_a', eventId: 'ev1', session: '2026-12-22', side: 'sell', price: 140.7, qty: 86, filledAt: new Date('2026-12-22T14:52:00Z') } })
    await h.db.riskDayState.create({ data: { userId: 'usr_a', session: '2026-12-22', realizedPnlCents: -10_000, tradesTaken: 1, consecutiveLosses: 1, lockedAt: null, cooldownUntil: ended, ...over } })
  }
  const optIn = (on = true) => h.db.userPreference.create({ data: { userId: 'usr_a', alertCooldownEnded: on } })

  it('is off by default: no AlertFire row, nothing sent', async () => {
    await addPush()
    await addDiscord()
    await stepBack()
    const { d, webPush } = dispatcher()
    expect(await d.checkCooldowns()).toBe(0)
    await d.sweep()
    await d.drain()
    expect(await h.db.alertFire.findMany({})).toEqual([])
    expect(webPush.sendNotification).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('the sweep never writes step-back alerts (manual trading has no cooldown), even when opted in', async () => {
    await addPush()
    await stepBack()
    await optIn()
    const { d, webPush } = dispatcher()
    await d.sweep()
    await d.drain()
    expect(await h.db.alertFire.findMany({})).toEqual([])
    expect(webPush.sendNotification).not.toHaveBeenCalled()
  })

  it('opted in: one alert per step-back to push and every active webhook, written and sent once', async () => {
    await addPush()
    await addDiscord({ eventKinds: ['trigger'] }) // per-webhook kinds don't gate this opt-in alert
    await stepBack()
    await optIn()
    const { d, webPush } = dispatcher()
    expect(await d.checkCooldowns()).toBe(1)
    await d.drain()
    expect(await d.checkCooldowns()).toBe(0) // the next clock tick does not write it again
    await d.sweep()
    await d.drain()
    const fires = await h.db.alertFire.findMany({})
    expect(fires).toEqual([expect.objectContaining({ eventId: 'ev1', versionId: 'v1', kind: 'cooldown_ended', feed: 'clock', firedAt: ended })])
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1)
    const payload = JSON.parse(webPush.sendNotification.mock.calls[0][1])
    expect(payload).toMatchObject({ title: 'Step-back over — you can start watching again', tag: 'cooldown:2026-12-22', url: 'https://app.example.test/schedule?day=2026-12-22' })
    expect(payload.body).toBe('Your pause after the NVDA loss ended at 8:57 AM CT. Check your plan before the next trade.')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect((await deliveries()).map((r) => [r.channelKind, r.status])).toEqual([['web_push', 'sent'], ['discord', 'sent']])
  })

  it('a second process (restart) does not send it again', async () => {
    await addPush()
    await stepBack()
    await optIn()
    const first = dispatcher()
    await first.d.checkCooldowns()
    await first.d.drain()
    const second = dispatcher()
    await second.d.sweep()
    await second.d.drain()
    expect(await h.db.alertFire.count({ where: { kind: 'cooldown_ended' } })).toBe(1)
    expect(second.webPush.sendNotification).not.toHaveBeenCalled()
  })

  it('no alert when the day is locked, the step-back is still running, or it ended long ago', async () => {
    await addPush()
    await optIn()
    await stepBack({ lockedAt: new Date('2026-12-22T14:52:00Z'), lockReason: 'consecutive_losses' })
    expect(await dispatcher().d.checkCooldowns()).toBe(0)
    await h.db.riskDayState.updateMany({ where: { userId: 'usr_a', session: '2026-12-22' }, data: { lockedAt: null, cooldownUntil: new Date('2026-12-22T15:02:00Z') } })
    expect(await dispatcher().d.checkCooldowns()).toBe(0)
    await h.db.riskDayState.updateMany({ where: { userId: 'usr_a', session: '2026-12-22' }, data: { cooldownUntil: new Date('2026-12-22T14:40:00Z') } })
    expect(await dispatcher().d.checkCooldowns()).toBe(0)
  })

  it('opting out after the row was written stops the send (the setting is read again when it is handled)', async () => {
    await addPush()
    await optIn(false)
    const { d, webPush } = dispatcher()
    d.enqueue(fire({ id: 'afc', kind: 'cooldown_ended', feed: 'clock', price: null, firedAt: ended }))
    await d.drain()
    expect(webPush.sendNotification).not.toHaveBeenCalled()
    expect(await deliveries()).toEqual([])
  })

  it('PATCH /api/v2/alerts/preferences saves the opt-in; /channels reports it; bad values are refused', async () => {
    expect((await call('GET', '/api/v2/alerts/channels', 'usr_a')).json().data.cooldownEnded).toBe(false)
    const on = await call('PATCH', '/api/v2/alerts/preferences', 'usr_a', { cooldownEnded: true })
    expect(on.statusCode).toBe(200)
    expect(on.json().data).toEqual({ cooldownEnded: true })
    expect((await call('GET', '/api/v2/alerts/channels', 'usr_a')).json().data.cooldownEnded).toBe(true)
    expect((await call('GET', '/api/v2/alerts/channels', 'usr_b')).json().data.cooldownEnded).toBe(false)
    expect((await call('PATCH', '/api/v2/alerts/preferences', 'usr_a', { cooldownEnded: 'yes' })).statusCode).toBe(400)
    expect((await call('PATCH', '/api/v2/alerts/preferences', null, { cooldownEnded: true })).statusCode).toBe(401)
  })
})
