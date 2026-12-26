/**
 * Where a user's alerts go beyond the open tab: Web Push devices and Discord / Telegram webhooks
 * (SPEC_PUSH_ALERTS_AND_RITUALS.md §2.3–2.6).
 *
 * Every outbound host is fixed or allowlisted here, so neither a webhook nor a push endpoint can point the
 * worker at an internal address. Webhook URLs and bot tokens are encrypted at rest and only their last four
 * characters ever leave the server.
 */
import { encrypt, decrypt } from '../utils/encryption.js'
import { DeskError } from './deskError.js'

/** Alert kinds that go to channels at all. window_open / window_close stay in the desk only. */
export const DISPATCH_KINDS = Object.freeze(['trigger', 'stop', 'goal', 'close_out_warning', 'close_out', 'stale_feed', 'reminder', 'price_alert'])
/** Webhook default: everything but stale_feed (spec §2.5: push ON / webhook OFF). */
export const WEBHOOK_DEFAULT_KINDS = Object.freeze(DISPATCH_KINDS.filter((k) => k !== 'stale_feed'))
export const PUSH_KINDS = DISPATCH_KINDS

export class AlertChannelError extends DeskError {
  constructor(message, code = 'BAD_REQUEST', statusCode = 400) { super(message, code, statusCode) }
}
const bad = (message, code = 'BAD_REQUEST') => new AlertChannelError(message, code, 400)

// ─── Allowlists ────────────────────────────────────────────────────────────────

const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com'])
const DISCORD_PATH = /^\/api\/webhooks\/\d{5,30}\/[A-Za-z0-9_-]{20,200}$/

/** A Discord webhook URL, normalised, or an AlertChannelError. */
export function validateDiscordUrl(raw) {
  let url
  try { url = new URL(String(raw ?? '').trim()) } catch { throw bad('Paste the full Discord webhook URL.', 'BAD_WEBHOOK_URL') }
  if (url.protocol !== 'https:' || !DISCORD_HOSTS.has(url.hostname.toLowerCase()) || url.port || url.username || url.password
    || !DISCORD_PATH.test(url.pathname) || url.hash) {
    throw bad('That is not a Discord webhook URL (https://discord.com/api/webhooks/…).', 'BAD_WEBHOOK_URL')
  }
  return `https://${url.hostname.toLowerCase()}${url.pathname}`
}

const TELEGRAM_TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/
const TELEGRAM_CHAT = /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/

export function validateTelegram({ botToken, chatId } = {}) {
  const token = String(botToken ?? '').trim()
  const chat = String(chatId ?? '').trim()
  if (!TELEGRAM_TOKEN.test(token)) throw bad('That bot token does not look right (it comes from @BotFather).', 'BAD_BOT_TOKEN')
  if (!TELEGRAM_CHAT.test(chat)) throw bad('Chat ID should be a number (or @channelname).', 'BAD_CHAT_ID')
  return { botToken: token, chatId: chat }
}

/** The only Telegram endpoint ever called. The token is already restricted to URL-safe characters. */
export const telegramEndpoint = (botToken) => `https://api.telegram.org/bot${botToken}/sendMessage`

// Browser push services. A push endpoint is a URL the browser hands us; without this list it would be an
// open SSRF target for the worker.
const PUSH_HOST_SUFFIXES = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com',
  'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']
const B64URL = /^[A-Za-z0-9_-]+=*$/

export function validatePushSubscription(body = {}) {
  const endpoint = String(body.endpoint ?? '').trim()
  let url
  try { url = new URL(endpoint) } catch { throw bad('Push subscription is missing its endpoint.', 'BAD_SUBSCRIPTION') }
  const host = url.hostname.toLowerCase()
  if (url.protocol !== 'https:' || endpoint.length > 512 || url.username || url.password
    || !PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) {
    throw bad('This browser’s push service is not supported.', 'BAD_SUBSCRIPTION')
  }
  const p256dh = String(body.keys?.p256dh ?? '')
  const auth = String(body.keys?.auth ?? '')
  if (!p256dh || p256dh.length > 256 || !B64URL.test(p256dh) || !auth || auth.length > 128 || !B64URL.test(auth)) {
    throw bad('Push subscription keys are missing.', 'BAD_SUBSCRIPTION')
  }
  const deviceLabel = body.deviceLabel == null ? null : String(body.deviceLabel).trim().slice(0, 80) || null
  return { endpoint, p256dh, auth, deviceLabel }
}

export function cleanKinds(raw, fallback = WEBHOOK_DEFAULT_KINDS) {
  if (raw == null) return [...fallback]
  if (!Array.isArray(raw)) throw bad('eventKinds must be a list.', 'BAD_EVENT_KINDS')
  const unknown = raw.filter((k) => !DISPATCH_KINDS.includes(k))
  if (unknown.length) throw bad(`Unknown alert kind: ${unknown.join(', ')}`, 'BAD_EVENT_KINDS')
  return DISPATCH_KINDS.filter((k) => raw.includes(k))
}

const cleanLabel = (raw, fallback) => {
  const s = String(raw ?? '').trim().slice(0, 80)
  return s || fallback
}

const maskOf = (secret) => `…${String(secret).slice(-4)}`

// ─── Views (never a secret) ────────────────────────────────────────────────────

export function webhookView(w) {
  return {
    id: w.id, provider: w.provider, label: w.label, mask: w.secretMask, eventKinds: Array.isArray(w.eventKinds) ? w.eventKinds : [],
    active: w.active, consecutiveFailures: w.consecutiveFailures ?? 0, lastError: w.lastError ?? null,
    paused: !w.active && (w.consecutiveFailures ?? 0) >= 5, createdAt: w.createdAt, updatedAt: w.updatedAt,
  }
}

export function pushView(s) {
  let host = null
  try { host = new URL(s.endpoint).hostname } catch { /* stored endpoints were validated */ }
  return { id: s.id, deviceLabel: s.deviceLabel ?? null, service: host, active: s.active, revokedAt: s.revokedAt ?? null, createdAt: s.createdAt }
}

const WEBHOOK_SAFE_SELECT = { id: true, provider: true, label: true, secretMask: true, eventKinds: true, active: true,
  consecutiveFailures: true, lastError: true, createdAt: true, updatedAt: true }

/** Decrypts a webhook's stored secret into the exact request target. Worker / test-ping only. */
export function webhookTarget(row) {
  const plain = decrypt(row.secretEncrypted)
  if (row.provider === 'discord') return { provider: 'discord', url: validateDiscordUrl(plain) }
  const { botToken, chatId } = validateTelegram(JSON.parse(plain))
  return { provider: 'telegram', url: telegramEndpoint(botToken), chatId }
}

// ─── Channel CRUD (always scoped to the user) ──────────────────────────────────

export async function listChannels(db, userId, { env = process.env, now = new Date() } = {}) {
  const [subs, hooks] = await Promise.all([
    db.pushSubscription.findMany({ where: { userId, active: true }, orderBy: { createdAt: 'desc' } }),
    db.alertWebhook.findMany({ where: { userId }, select: WEBHOOK_SAFE_SELECT, orderBy: { createdAt: 'desc' } }),
  ])
  const ids = [...subs.map((s) => s.id), ...hooks.map((h) => h.id)]
  const deliveries = ids.length
    ? await db.alertDelivery.findMany({ where: { channelId: { in: ids }, sentAt: { gte: new Date(now.getTime() - 24 * 3600_000) } }, select: { status: true } })
    : []
  const stats = { sent: 0, failed: 0, pruned: 0 }
  for (const d of deliveries) if (d.status in stats) stats[d.status] += 1
  const pref = await db.userPreference.findUnique({ where: { userId }, select: { alertCooldownEnded: true } })
  return {
    cooldownEnded: Boolean(pref?.alertCooldownEnded),
    vapidPublicKey: env.VAPID_PUBLIC_KEY || null,
    pushConfigured: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
    kinds: DISPATCH_KINDS,
    webhookDefaultKinds: WEBHOOK_DEFAULT_KINDS,
    pushSubscriptions: subs.map(pushView),
    webhooks: hooks.map(webhookView),
    deliveryStats24h: stats,
  }
}

export async function savePushSubscription(db, userId, body) {
  const sub = validatePushSubscription(body)
  // One row per endpoint: re-subscribing (or a shared browser profile changing hands) moves it to this user.
  const existing = await db.pushSubscription.findUnique({ where: { endpoint: sub.endpoint } })
  const row = existing
    ? await db.pushSubscription.update({ where: { id: existing.id }, data: { ...sub, userId, active: true, revokedAt: null } })
    : await db.pushSubscription.create({ data: { ...sub, userId } })
  return pushView(row)
}

export async function removePushSubscription(db, userId, id, now = new Date()) {
  const res = await db.pushSubscription.updateMany({ where: { id: String(id), userId }, data: { active: false, revokedAt: now } })
  if (!res.count) throw new AlertChannelError('Device not found.', 'NOT_FOUND', 404)
  return { ok: true }
}

function encryptOrFail(plain) {
  try { return encrypt(plain) } catch {
    throw new AlertChannelError('Webhook storage is not configured on this server.', 'ENCRYPTION_UNAVAILABLE', 503)
  }
}

export async function createWebhook(db, userId, body = {}) {
  const provider = body.provider
  let secretPlain
  let mask
  if (provider === 'discord') {
    const url = validateDiscordUrl(body.url)
    secretPlain = url
    mask = maskOf(url)
  } else if (provider === 'telegram') {
    const t = validateTelegram(body)
    secretPlain = JSON.stringify(t)
    mask = maskOf(t.botToken)
  } else {
    throw bad('Choose Discord or Telegram.', 'BAD_PROVIDER')
  }
  const count = await db.alertWebhook.count({ where: { userId } })
  if (count >= 10) throw bad('You can connect up to 10 webhooks.', 'TOO_MANY_WEBHOOKS')
  const row = await db.alertWebhook.create({
    data: {
      userId, provider, label: cleanLabel(body.label, provider === 'discord' ? 'Discord' : 'Telegram'),
      secretEncrypted: encryptOrFail(secretPlain), secretMask: mask, eventKinds: cleanKinds(body.eventKinds),
    },
  })
  return webhookView(row)
}

export async function updateWebhook(db, userId, id, body = {}) {
  const row = await db.alertWebhook.findFirst({ where: { id: String(id), userId }, select: WEBHOOK_SAFE_SELECT })
  if (!row) throw new AlertChannelError('Webhook not found.', 'NOT_FOUND', 404)
  const data = {}
  if (body.label !== undefined) data.label = cleanLabel(body.label, row.label)
  if (body.eventKinds !== undefined) data.eventKinds = cleanKinds(body.eventKinds)
  if (body.active !== undefined) {
    data.active = Boolean(body.active)
    // Turning a paused webhook back on gives it a fresh start.
    if (data.active) { data.consecutiveFailures = 0; data.lastError = null }
  }
  await db.alertWebhook.updateMany({ where: { id: row.id, userId }, data })
  return webhookView(await db.alertWebhook.findFirst({ where: { id: row.id, userId }, select: WEBHOOK_SAFE_SELECT }))
}

export async function deleteWebhook(db, userId, id) {
  const res = await db.alertWebhook.deleteMany({ where: { id: String(id), userId } })
  if (!res.count) throw new AlertChannelError('Webhook not found.', 'NOT_FOUND', 404)
  return { ok: true }
}

/** PATCH /api/v2/alerts/preferences: { cooldownEnded } — the opt-in "step-back over" alert. */
export async function saveAlertPreferences(db, userId, body = {}) {
  if (typeof body.cooldownEnded !== 'boolean') throw bad('cooldownEnded must be true or false.', 'BAD_PREFERENCE')
  const row = await db.userPreference.upsert({
    where: { userId }, create: { userId, alertCooldownEnded: body.cooldownEnded }, update: { alertCooldownEnded: body.cooldownEnded },
  })
  return { cooldownEnded: Boolean(row.alertCooldownEnded) }
}
