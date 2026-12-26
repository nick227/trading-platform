/**
 * Sends AlertFire rows to the user's Web Push devices and Discord / Telegram webhooks
 * (SPEC_PUSH_ALERTS_AND_RITUALS.md §2.1–2.5). Runs inside the worker next to the alert loop.
 *
 * - enqueue(fire) returns at once; nothing here is ever awaited by the quote loop.
 * - Each (alert, channel) is claimed with an AlertDelivery insert first; its unique key stops a second send
 *   after a retry, a sweep or a restart.
 * - 4 s per request; retried after 1 s and 3 s only for network errors, 429 and 5xx.
 * - Push 404/410 retires the device; 5 permanent webhook failures in a row pause the webhook.
 * - Stored error text is a short code ("HTTP 403", "timeout"), never a provider message, URL or token.
 */
import { alertSentence, orderTicket } from './explain.js'
import { DISPATCH_KINDS, PUSH_KINDS, webhookTarget } from './alertChannels.js'
import { GUARD_KINDS } from './brokers/guard.js'
import { stopGuardText } from './deskTemplates.js'

export const REQUEST_TIMEOUT_MS = 4_000
export const RETRY_DELAYS_MS = Object.freeze([1_000, 3_000])
export const STALE_FEED_GAP_MS = 5 * 60_000
export const WEBHOOK_PAUSE_AFTER = 5
/** Step-back over (opt-in, off by default; SPEC §2.5). Not in DISPATCH_KINDS: it ignores per-webhook kinds. */
export const COOLDOWN_KIND = 'cooldown_ended'
const COOLDOWN_LOOKBACK_MS = 5 * 60_000
const SWEEP_LOOKBACK_MS = 10 * 60_000
const PERMANENT_WEBHOOK = new Set([401, 403, 404])

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms))
const retryable = (status) => status == null || status === 429 || status >= 500

/** Runs `send` with the spec's retry policy. send() → { ok, httpStatus?, error } (never throws). */
export async function withRetry(send, { sleep = sleepMs, delays = RETRY_DELAYS_MS } = {}) {
  let attempts = 0
  let last
  for (;;) {
    attempts += 1
    last = await send()
    if (last.ok || !retryable(last.httpStatus) || attempts > delays.length) return { ...last, attempts }
    await sleep(delays[attempts - 1])
  }
}

const errCode = (err) => (err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'network_error')

/** One Web Push. web-push is injected so tests (and a server without VAPID keys) need no network. */
export async function sendPush({ webPush, env = process.env }, sub, payload) {
  if (!webPush || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return { ok: false, httpStatus: null, error: 'push_not_configured', permanent: true }
  try {
    const res = await webPush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      {
        TTL: 600, urgency: 'high', timeout: REQUEST_TIMEOUT_MS,
        vapidDetails: { subject: env.VAPID_SUBJECT || 'mailto:alerts@cadencedesk.app', publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY },
      },
    )
    return { ok: true, httpStatus: res?.statusCode ?? 201, error: null }
  } catch (err) {
    const status = Number.isInteger(err?.statusCode) ? err.statusCode : null
    return { ok: false, httpStatus: status, error: status ? `HTTP ${status}` : errCode(err) }
  }
}

/** One webhook POST to an already-validated target. Redirects are never followed. */
export async function sendWebhook({ fetchImpl = fetch }, target, text) {
  const body = target.provider === 'discord'
    ? { content: text.slice(0, 1900), allowed_mentions: { parse: [] } }
    : { chat_id: target.chatId, text: text.slice(0, 4000), disable_web_page_preview: true }
  try {
    const res = await fetchImpl(target.url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (res.status >= 200 && res.status < 300) return { ok: true, httpStatus: res.status, error: null }
    return { ok: false, httpStatus: res.status, error: `HTTP ${res.status}` }
  } catch (err) {
    return { ok: false, httpStatus: null, error: errCode(err) }
  }
}

// Telegram answers 400 "chat not found" for a dead chat id, which is as permanent as a 401.
const permanentWebhookFailure = (provider, status) =>
  PERMANENT_WEBHOOK.has(status) || (provider === 'telegram' && status === 400) || (status >= 300 && status < 400)

// ─── Messages (spec §2.4) ──────────────────────────────────────────────────────

const timeCT = (d) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }) + ' CT'

/** { title, body, url, tag } for one alert. Same sentences and order ticket as the desk's bell. */
export function alertMessage(fire, { symbol, session, version, appUrl, guard = null, title: itemTitle = null }) {
  const price = fire.price == null ? null : Number(fire.price)
  const levels = { symbol, price, entry: version?.entryPrice, stop: version?.stopPrice, goal: version?.goalPrice, title: itemTitle, direction: version?.side }
  let title = alertSentence(fire.kind, levels)
  const lines = []
  if (fire.kind === 'trigger') {
    title += ' (Watching)'
    const ticket = version && !version.sizingInputs?.practiceOnly
      ? orderTicket({ symbol, kind: 'trade', entry: version.entryPrice, stop: version.stopPrice, goal: version.goalPrice,
        riskCents: version.sizingInputs?.riskCents ?? 10_000, windowStartAt: version.windowStartAt, windowEndAt: version.windowEndAt })
      : null
    const window = version?.windowEndAt ? `Window closes ${timeCT(version.windowEndAt)}` : null
    if (ticket) {
      // "BUY 88 NVDA LIMIT $141.92 · STOP $140.74 · TARGET $144.13" then "Risk $99.44 if filled at $141.87 · Window closes 9:30 AM CT"
      const [buy, exits, risk] = ticket.text.split('\n')
      lines.push(`${buy} · ${exits.replace(/\s*\(bracket \/ OCO\)/, '')}`)
      lines.push([risk, window].filter(Boolean).join(' · '))
    } else if (window) lines.push(window)
  } else if (fire.kind === 'stop' || fire.kind === 'goal') {
    lines.push('Record your exit in CadenceDesk so your daily budget stays accurate.')
  } else if (fire.kind === 'close_out_warning' || fire.kind === 'close_out') {
    lines.push('Default rule closes day trades before the bell.')
  } else if (fire.kind === 'stale_feed') {
    lines.push('Price alerts are paused until live prices return.')
  } else if (GUARD_KINDS.includes(fire.kind)) {
    // Missing-stop guard (Slice 1): the same sentences as the Partner feed's card (deskTemplates.stopGuardText).
    const short = guard ? Number(guard.qty) < 0 : false
    lines.push(guard
      ? stopGuardText({ symbol, qty: guard.qty, short, protection: guard.protection, coveredQty: Number(guard.coveredQty ?? 0),
        stopPrice: guard.stopPrice == null ? null : Number(guard.stopPrice), planStop: short || version?.stopPrice == null ? null : Number(version.stopPrice) })
      : 'The desk only reads your account, so add the stop at your broker or confirm that you are watching the price yourself.')
  } else if (fire.kind === 'price_alert') {
    if (price != null) lines.push(`Last trade $${price.toFixed(2)} at ${timeCT(fire.firedAt)}.`)
    if (itemTitle) lines.push(itemTitle)
  } else if (fire.kind === 'reminder') {
    if (symbol) lines.push(symbol)
  } else if (fire.kind === 'cooldown_ended') {
    lines.push(`Your pause after the ${symbol} loss ended at ${timeCT(fire.firedAt)}. Check your plan before the next trade.`)
  }
  const q = new URLSearchParams({ ticker: symbol ?? '', ...(session ? { day: session } : {}) })
  const url = ['cooldown_ended', 'reminder', 'price_alert'].includes(fire.kind) ? `${appUrl}/schedule${session ? `?day=${session}` : ''}` : `${appUrl}/live?${q}`
  return { title, body: lines.join('\n'), url, tag: fire.kind === 'cooldown_ended' ? `cooldown:${session}` : fire.eventId, kind: fire.kind }
}

const webhookText = (m) => [m.title, m.body].filter(Boolean).join('\n')

// ─── Dispatcher ────────────────────────────────────────────────────────────────

export function createAlertDispatcher({
  prisma, env = process.env, log = console, webPush = null, fetchImpl = fetch, now = () => new Date(), sleep = sleepMs,
  appUrl = (env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, ''), concurrency = 4, sweepMs = 60_000,
  setTimer = setInterval, clearTimer = clearInterval,
}) {
  const stats = { enqueued: 0, sent: 0, failed: 0, pruned: 0, skipped: 0, errors: 0 }
  const waiting = []
  const seen = new Set() // fire ids handled by this process (the sweep skips them)
  const lastStale = new Map() // userId -> ms of the last stale_feed sent
  let running = 0
  let idle = Promise.resolve()
  let release = null
  let timer = null

  function pump() {
    while (running < concurrency && waiting.length) {
      const fire = waiting.shift()
      running += 1
      if (!release) idle = new Promise((r) => { release = r })
      handle(fire)
        .catch((err) => { stats.errors += 1; log.error?.({ alertFireId: fire.id, err: String(err?.code ?? err?.name ?? 'error') }, 'v2_alert_dispatch_failed') })
        .finally(() => {
          running -= 1
          if (waiting.length) pump()
          else if (running === 0 && release) { release(); release = null }
        })
    }
  }

  /** Never throws, never waits: the alert loop calls this right after writing the AlertFire row. */
  function enqueue(fire) {
    try {
      if (!fire?.id || seen.has(fire.id)) return
      seen.add(fire.id)
      if (seen.size > 5_000) seen.delete(seen.values().next().value)
      stats.enqueued += 1
      waiting.push(fire)
      pump()
    } catch { stats.errors += 1 }
  }

  async function claim(fire, channelKind, channelId) {
    try {
      const row = await prisma.alertDelivery.create({ data: { alertFireId: fire.id, channelKind, channelId, status: 'sending', attempts: 0 } })
      return row.id
    } catch (err) {
      if (err?.code === 'P2002') return null // already sent (or being sent) to this channel
      throw err
    }
  }

  const finish = (id, result, status) => prisma.alertDelivery.update({
    where: { id },
    data: { status, httpStatus: result.httpStatus ?? null, errorMessage: result.error ? String(result.error).slice(0, 200) : null, attempts: result.attempts ?? 1, sentAt: now() },
  })

  async function toPush(fire, sub, message) {
    const id = await claim(fire, 'web_push', sub.id)
    if (!id) { stats.skipped += 1; return }
    const result = await withRetry(() => sendPush({ webPush, env }, sub, message), { sleep })
    if (result.ok) { stats.sent += 1; return finish(id, result, 'sent') }
    if (result.httpStatus === 404 || result.httpStatus === 410) {
      stats.pruned += 1
      await prisma.pushSubscription.updateMany({ where: { id: sub.id }, data: { active: false, revokedAt: now() } })
      return finish(id, result, 'pruned')
    }
    stats.failed += 1
    return finish(id, result, 'failed')
  }

  async function toWebhook(fire, hook, message) {
    const id = await claim(fire, hook.provider, hook.id)
    if (!id) { stats.skipped += 1; return }
    let target
    try { target = webhookTarget(hook) } catch {
      stats.failed += 1
      return finish(id, { httpStatus: null, error: 'secret_unreadable', attempts: 0 }, 'failed')
    }
    const result = await withRetry(() => sendWebhook({ fetchImpl }, target, webhookText(message)), { sleep })
    if (result.ok) {
      stats.sent += 1
      if (hook.consecutiveFailures) await prisma.alertWebhook.updateMany({ where: { id: hook.id }, data: { consecutiveFailures: 0, lastError: null } })
      return finish(id, result, 'sent')
    }
    stats.failed += 1
    if (permanentWebhookFailure(hook.provider, result.httpStatus)) {
      const failures = (hook.consecutiveFailures ?? 0) + 1
      await prisma.alertWebhook.updateMany({
        where: { id: hook.id },
        data: { consecutiveFailures: failures, lastError: result.error, ...(failures >= WEBHOOK_PAUSE_AFTER ? { active: false } : {}) },
      })
      if (failures >= WEBHOOK_PAUSE_AFTER) log.warn?.({ webhookId: hook.id, provider: hook.provider }, 'v2_alert_webhook_paused')
    }
    return finish(id, result, 'failed')
  }

  const fireEvent = (fire) => prisma.calendarEvent.findUnique({ where: { id: fire.eventId }, select: { id: true, userId: true, symbol: true, session: true, title: true } })

  /** Sends one message to the chosen push devices and webhooks, then logs the dispatch. */
  async function deliver(fire, subs, hooks, message) {
    await Promise.all([...subs.map((x) => toPush(fire, x, message)), ...hooks.map((h) => toWebhook(fire, h, message))])
    log.info?.({ alertFireId: fire.id, kind: fire.kind, push: subs.length, webhooks: hooks.length }, 'v2_alert_dispatched')
  }

  async function handle(fire) {
    if (fire.kind === COOLDOWN_KIND) return handleCooldown(fire)
    if (GUARD_KINDS.includes(fire.kind)) return handleGuard(fire)
    if (!DISPATCH_KINDS.includes(fire.kind)) { stats.skipped += 1; return }
    const event = await fireEvent(fire)
    if (!event?.userId) { stats.skipped += 1; return }
    if (fire.kind === 'stale_feed') {
      const last = lastStale.get(event.userId)
      const at = now().getTime()
      if (last != null && at - last < STALE_FEED_GAP_MS) { stats.skipped += 1; return }
      lastStale.set(event.userId, at)
    }
    const [version, subs, hooks] = await Promise.all([
      fire.versionId ? prisma.calendarEventVersion.findUnique({ where: { id: fire.versionId } }) : null,
      PUSH_KINDS.includes(fire.kind) ? prisma.pushSubscription.findMany({ where: { userId: event.userId, active: true } }) : [],
      prisma.alertWebhook.findMany({ where: { userId: event.userId, active: true } }),
    ])
    const wanted = hooks.filter((h) => Array.isArray(h.eventKinds) && h.eventKinds.includes(fire.kind))
    if (!subs.length && !wanted.length) return
    const message = alertMessage(fire, { symbol: event.symbol, session: event.session, version, appUrl, title: event.title })
    await deliver(fire, subs, wanted, message)
  }

  /**
   * Missing-stop guard alerts: a safety alert, so every active push device gets it, and webhooks that carry stop
   * alerts ('stop' in their kinds, or the guard kind itself). The guard itself limits it to 1 alert + 1 reminder.
   */
  async function handleGuard(fire) {
    const event = await fireEvent(fire)
    if (!event?.userId) { stats.skipped += 1; return }
    const [version, guard, subs, hooks] = await Promise.all([
      fire.versionId ? prisma.calendarEventVersion.findUnique({ where: { id: fire.versionId } }) : null,
      prisma.brokerPosition?.findFirst ? prisma.brokerPosition.findFirst({ where: { eventId: event.id } }) : null,
      prisma.pushSubscription.findMany({ where: { userId: event.userId, active: true } }),
      prisma.alertWebhook.findMany({ where: { userId: event.userId, active: true } }),
    ])
    const wanted = hooks.filter((h) => Array.isArray(h.eventKinds) && (h.eventKinds.includes('stop') || h.eventKinds.includes(fire.kind)))
    if (!subs.length && !wanted.length) return
    const message = alertMessage(fire, { symbol: event.symbol, session: event.session, version, appUrl, guard })
    await deliver(fire, subs, wanted, message)
  }

  /** "Step-back over": opt-in, so it goes to every active channel of a user who turned it on, and nowhere else. */
  async function handleCooldown(fire) {
    const event = await fireEvent(fire)
    if (!event?.userId || !(await cooldownAlertsOn(event.userId))) { stats.skipped += 1; return }
    const [subs, hooks] = await Promise.all([
      prisma.pushSubscription.findMany({ where: { userId: event.userId, active: true } }),
      prisma.alertWebhook.findMany({ where: { userId: event.userId, active: true } }),
    ])
    if (!subs.length && !hooks.length) return
    const message = alertMessage(fire, { symbol: event.symbol, session: event.session, version: null, appUrl })
    await deliver(fire, subs, hooks, message)
  }

  async function cooldownAlertsOn(userId) {
    const pref = await prisma.userPreference.findUnique({ where: { userId }, select: { alertCooldownEnded: true } })
    return Boolean(pref?.alertCooldownEnded)
  }

  /**
   * Clock check (runs with the sweep): step-backs that ended in the last few minutes, for users who opted in, on a
   * day that isn't locked. One AlertFire per step-back, on the idea whose losing sale started it; written once.
   */
  async function checkCooldowns() {
    const t = now()
    const ended = await prisma.riskDayState.findMany({
      where: { cooldownUntil: { gt: new Date(t.getTime() - COOLDOWN_LOOKBACK_MS), lte: t }, lockedAt: null },
    })
    let fired = 0
    for (const day of ended) {
      if (!(await cooldownAlertsOn(day.userId))) continue
      const sale = await prisma.tradeFill.findFirst({
        where: { userId: day.userId, session: day.session, side: 'sell', supersededById: null, filledAt: { lte: day.cooldownUntil } }, orderBy: { filledAt: 'desc' },
      })
      if (!sale) continue
      const done = await prisma.alertFire.findFirst({ where: { eventId: sale.eventId, kind: COOLDOWN_KIND, firedAt: day.cooldownUntil } })
      if (done) continue
      const version = await prisma.calendarEventVersion.findFirst({ where: { eventId: sale.eventId }, orderBy: { version: 'desc' } })
      if (!version) continue
      const row = await prisma.alertFire.create({ data: { eventId: sale.eventId, versionId: version.id, kind: COOLDOWN_KIND, feed: 'clock', firedAt: day.cooldownUntil } })
      fired += 1
      enqueue(row)
    }
    return fired
  }

  /** Alerts written in the last 10 minutes that this process has not handled (e.g. fired just before a restart). */
  async function sweep() {
    const since = new Date(now().getTime() - SWEEP_LOOKBACK_MS)
    // No step-back alerts from the sweep: manual trading has no cooldown any more (cockpit lift). checkCooldowns stays
    // for a future automation mode, where per-agent rules may bring cooldowns back.
    const fires = await prisma.alertFire.findMany({ where: { firedAt: { gte: since }, feed: { not: 'practice' }, kind: { in: [...DISPATCH_KINDS, COOLDOWN_KIND, ...GUARD_KINDS] } }, orderBy: { firedAt: 'asc' }, take: 500 })
    let queued = 0
    for (const f of fires) if (!seen.has(f.id)) { enqueue(f); queued += 1 }
    return queued
  }

  return {
    enqueue,
    sweep,
    checkCooldowns,
    start() {
      const run = () => sweep().catch((err) => { stats.errors += 1; log.error?.({ err: String(err?.code ?? err?.name ?? 'error') }, 'v2_alert_sweep_failed') })
      run()
      timer = setTimer(run, sweepMs)
      return this
    },
    stop() { if (timer) clearTimer(timer); timer = null },
    stats: () => ({ ...stats, queued: waiting.length, inFlight: running }),
    drain: () => idle, // tests
  }
}

/** POST /api/v2/alerts/test: one ping to each of the user's active channels, no AlertDelivery rows. */
export async function sendTestPing(db, userId, { env = process.env, webPush = null, fetchImpl = fetch } = {}) {
  const [subs, hooks] = await Promise.all([
    db.pushSubscription.findMany({ where: { userId, active: true } }),
    db.alertWebhook.findMany({ where: { userId, active: true } }),
  ])
  const text = 'Test ping from CadenceDesk — alerts are working.'
  const message = { title: text, body: '', url: `${(env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')}/settings/alerts`, tag: 'cd-test', kind: 'test' }
  const results = []
  for (const s of subs) {
    const r = await sendPush({ webPush, env }, s, message)
    results.push({ channelKind: 'web_push', channelId: s.id, ok: r.ok, error: r.ok ? null : r.error })
    if (r.httpStatus === 404 || r.httpStatus === 410) await db.pushSubscription.updateMany({ where: { id: s.id }, data: { active: false, revokedAt: new Date() } })
  }
  for (const h of hooks) {
    let r
    try { r = await sendWebhook({ fetchImpl }, webhookTarget(h), text) } catch { r = { ok: false, error: 'secret_unreadable' } }
    results.push({ channelKind: h.provider, channelId: h.id, ok: r.ok, error: r.ok ? null : r.error })
    if (r.ok && h.consecutiveFailures) await db.alertWebhook.updateMany({ where: { id: h.id }, data: { consecutiveFailures: 0, lastError: null } })
  }
  return { sent: results.filter((r) => r.ok).length, results }
}
