/**
 * Pure notification builders, exact copy matrix, live-condition derivation, and toast state hook.
 * Zero raw color literals; semantic accents map to flat-dark CSS tokens in tokens.css / deskToasts.css.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { price } from '../format.js'
import { playAlertSound } from './deskAudio.js'

export const INFO_AUTO_DISMISS_MS = 6000

const DEFAULT_FALLBACK_UNPROTECTED_SEC = 90
const DEFAULT_FALLBACK_STALE_SEC = 14

/** Canonical dedupe key so polling never re-chimes or re-stacks an active alert. */
export function buildAlertId(eventType, symbolOrDay, entityId) {
  return `${eventType}:${symbolOrDay}:${entityId}`
}

function brokerEnvLabel(broker) {
  if (broker?.provider === 'schwab') return 'Schwab'
  if (broker?.environment === 'alpaca_live') return 'Alpaca Live'
  return 'Alpaca Paper'
}

/**
 * Formats one broker fill or collapses multiple partial fills for the same symbol in a single poll
 * into one verified-green FILL SYNCED toast with weighted average fill price.
 */
export function buildFillSyncedToast(fillsInput, { brokerLabel = 'Alpaca Paper' } = {}) {
  const fills = (Array.isArray(fillsInput) ? fillsInput : [fillsInput]).filter(Boolean)
  if (fills.length === 0) return null

  const sym = String(fills[0].symbol ?? '').toUpperCase() || 'TRADE'
  const eventId = fills[0].eventId ?? null
  const sortedIds = fills.map((f, i) => String(f.id ?? i)).sort()
  const id = buildAlertId('fill_synced', sym, sortedIds.join('+'))

  if (fills.length === 1) {
    const f = fills[0]
    const side = String(f.side ?? 'buy')
    const qty = Number(f.qty ?? 0)
    return {
      id,
      eventType: 'fill_synced',
      severity: 'info',
      accent: 'green',
      sticky: false,
      autoDismissMs: INFO_AUTO_DISMISS_MS,
      symbol: sym,
      eventId,
      title: `${sym} fill recorded`,
      body: `${verbFor(side)} ${shares(qty)} of ${sym} at ${price(f.price)}, recorded from ${brokerLabel}.`,
      actions: [{ label: 'Open the trade', kind: 'open_symbol', symbol: sym, eventId, primary: true }],
    }
  }

  let totalQty = 0
  let totalNotional = 0
  for (const f of fills) {
    const q = Math.abs(Number(f.qty ?? 0))
    const p = Number(f.price ?? 0)
    totalQty += q
    totalNotional += q * p
  }
  const avgPrice = totalQty > 0 ? totalNotional / totalQty : 0
  return {
    id,
    eventType: 'fill_synced',
    severity: 'info',
    accent: 'green',
    sticky: false,
    autoDismissMs: INFO_AUTO_DISMISS_MS,
    symbol: sym,
    eventId,
    title: `${sym} fills recorded`,
    body: `${fills.length} fills for ${shares(totalQty)} of ${sym} at an average price of ${price(avgPrice)} were recorded from ${brokerLabel}.`,
    actions: [{ label: 'Open the trade', kind: 'open_symbol', symbol: sym, eventId, primary: true }],
  }
}

/** Groups newly seen broker fills by symbol and returns collapsed FILL SYNCED toasts. */
export function buildFillSyncedToastsBySymbol(fills, { brokerLabel = 'Alpaca Paper' } = {}) {
  const bySymbol = new Map()
  for (const fill of fills ?? []) {
    if (!fill) continue
    const sym = String(fill.symbol ?? '').toUpperCase() || 'TRADE'
    const list = bySymbol.get(sym) ?? []
    list.push(fill)
    bySymbol.set(sym, list)
  }
  const out = []
  for (const group of bySymbol.values()) {
    const toast = buildFillSyncedToast(group, { brokerLabel })
    if (toast) out.push(toast)
  }
  return out
}

/** Seconds as plain words: "45 sec", "3 min", "1 hr 5 min". */
export function plainDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  if (s < 60) return `${s} sec`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} hr ${m % 60} min` : `${h} hr`
}

function resolveUnprotectedAgeSec(position, nowMs, seenUnprotectedAt) {
  if (position.unprotectedSince != null) {
    const sinceMs = Date.parse(position.unprotectedSince)
    if (Number.isFinite(sinceMs)) {
      return Math.max(0, Math.round((nowMs - sinceMs) / 1000))
    }
  }
  if (position.unprotectedAgeSec != null && Number.isFinite(Number(position.unprotectedAgeSec))) {
    return Math.max(0, Math.round(Number(position.unprotectedAgeSec)))
  }
  if (seenUnprotectedAt && position.id != null) {
    if (!seenUnprotectedAt.has(position.id)) {
      seenUnprotectedAt.set(position.id, nowMs - DEFAULT_FALLBACK_UNPROTECTED_SEC * 1000)
    }
    return Math.max(0, Math.round((nowMs - seenUnprotectedAt.get(position.id)) / 1000))
  }
  return DEFAULT_FALLBACK_UNPROTECTED_SEC
}

const shares = (n) => `${n} ${Number(n) === 1 ? 'share' : 'shares'}`
const verbFor = (side) => (String(side).toLowerCase() === 'sell' ? 'Sold' : 'Bought')

/**
 * Derives active condition toasts and persistent Live Activity pills from /v2/day payload. A missing stop and the
 * daily loss lock are warned about once, in the Partner feed, so they give a pill here but no toast.
 * Live Activity items persist even if the user dismisses the corresponding banner toast.
 */
export function deriveDeskConditions(dayData, { now, seenUnprotectedAt } = {}) {
  const conditionToasts = []
  const liveActivities = []
  if (!dayData) return { conditionToasts, liveActivities }

  const nowMs = now != null
    ? (typeof now === 'number' ? now : Date.parse(now))
    : (dayData.now ? Date.parse(dayData.now) : Date.now())
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const sessionKey = dayData.session ?? dayData.today ?? 'today'

  // 1. missing_stop (urgent / danger / sticky)
  const positions = dayData.broker?.positions ?? []
  const activePosIds = new Set()
  for (const p of positions) {
    if (!p?.bannerDue || p.mentalStopAt || p.protection === 'protected') continue
    activePosIds.add(p.id)
    const sym = String(p.symbol ?? '').toUpperCase()
    // Only a real start time gives a duration; otherwise the pill shows no number rather than a guessed one.
    const knownSince = p.unprotectedSince != null || p.unprotectedAgeSec != null
    const ageSec = knownSince ? resolveUnprotectedAgeSec(p, safeNowMs, seenUnprotectedAt) : null
    const id = buildAlertId('missing_stop', sym, p.id)

    // The warning itself is the Partner feed's missing-stop card (deskEvents.js); only the pill stays here.
    liveActivities.push({
      id,
      eventType: 'missing_stop',
      accent: 'danger',
      pulsing: true,
      label: `${sym} has no stop`,
      metric: ageSec == null ? null : plainDuration(ageSec),
      symbol: sym,
      eventId: p.eventId ?? null,
    })
  }
  if (seenUnprotectedAt) {
    for (const posId of [...seenUnprotectedAt.keys()]) {
      if (!activePosIds.has(posId)) seenUnprotectedAt.delete(posId)
    }
  }

  // 2. loss_lock_trip (urgent / danger / sticky)
  if (dayData.risk?.locked === true) {
    const id = buildAlertId('loss_lock_trip', sessionKey, dayData.risk.lockReason ?? 'daily')
    // The warning itself is the Partner feed's loss-lock card (deskEvents.js); only the pill stays here.
    liveActivities.push({
      id,
      eventType: 'loss_lock_trip',
      accent: 'danger',
      pulsing: true,
      label: 'Trading locked for today',
      metric: null,
      symbol: null,
      eventId: null,
    })
  }

  // 3. short_not_tracked (warning / amber / sticky)
  const events = dayData.events ?? []
  for (const e of events) {
    if (!e?.shortUntracked) continue
    const sym = String(e.symbol ?? '').toUpperCase()
    const id = buildAlertId('short_not_tracked', sym, e.id)
    conditionToasts.push({
      id,
      eventType: 'short_not_tracked',
      severity: 'warning',
      accent: 'amber',
      sticky: true,
      isCondition: true,
      symbol: sym,
      eventId: e.id,
      title: `${sym} sale not matched`,
      body: `Your broker shows a sale of ${sym} with no open position on the desk. The daily loss limit cannot count gains or losses on short sales.`,
      actions: [{ label: `Open ${sym}`, kind: 'open_symbol', symbol: sym, eventId: e.id, primary: true }],
    })
  }

  // 4. check_match (warning / amber / sticky)
  for (const e of events) {
    const sym = String(e.symbol ?? '').toUpperCase()
    for (const f of e.fills ?? []) {
      if (f?.source === 'broker' && f?.matchStatus === 'ambiguous') {
        const id = buildAlertId('check_match', sym, f.id)
        conditionToasts.push({
          id,
          eventType: 'check_match',
          severity: 'warning',
          accent: 'amber',
          sticky: true,
          isCondition: true,
          symbol: sym,
          eventId: e.id,
          title: `Check this ${sym} fill`,
          body: `A broker fill of ${shares(f.qty)} at ${price(f.price)} could belong to more than one trade. Open the trade to choose the right one.`,
          actions: [{ label: 'Open the trade', kind: 'open_symbol', symbol: sym, eventId: e.id, primary: true }],
        })
      }
    }
  }

  // 5. feed_degraded (ONLY when marketOpen === true && feed.overall === 'STALE')
  if (dayData.marketOpen === true && dayData.feed?.overall === 'STALE') {
    const hardFault = Boolean(dayData.feed.hardFault)
    const staleAges = (dayData.feed.symbols ?? [])
      .filter((s) => s?.state === 'STALE' && Number.isFinite(Number(s.ageMs)))
      .map((s) => Math.max(0, Math.round(Number(s.ageMs) / 1000)))
    const ageSec = staleAges.length > 0 ? Math.max(...staleAges) : DEFAULT_FALLBACK_STALE_SEC
    const id = buildAlertId('feed_degraded', sessionKey, hardFault ? 'hard_fault' : 'stale')

    conditionToasts.push({
      id,
      eventType: 'feed_degraded',
      severity: hardFault ? 'urgent' : 'warning',
      accent: hardFault ? 'danger' : 'amber',
      sticky: true,
      isCondition: true,
      title: 'Prices are delayed',
      body: `Live prices have not updated for ${plainDuration(ageSec)}, so the desk has paused watching your trades until they return.`,
      actions: [{ label: 'Open connections', kind: 'sync_health', primary: true }],
    })

    liveActivities.push({
      id,
      eventType: 'feed_degraded',
      accent: hardFault ? 'danger' : 'amber',
      pulsing: hardFault,
      label: 'Prices delayed',
      metric: plainDuration(ageSec),
      symbol: null,
      eventId: null,
    })
  }

  // 6. shadow_intent (info / steel / auto-dismiss toast + persistent pill)
  const shadowOrders = dayData.broker?.shadowOrders ?? dayData.shadowOrders ?? []
  if (shadowOrders.length > 0) {
    for (const o of shadowOrders) {
      if (!o) continue
      const sym = String(o.symbol ?? '').toUpperCase() || 'ORDER'
      const side = String(o.side ?? 'buy').toUpperCase()
      const qty = Number(o.qty ?? 0)
      const limit = o.limitPrice ?? o.limit ?? null
      conditionToasts.push({
        id: buildAlertId('shadow_intent', sym, o.id ?? `${side}-${qty}`),
        eventType: 'shadow_intent',
        severity: 'info',
        accent: 'steel',
        sticky: false,
        autoDismissMs: INFO_AUTO_DISMISS_MS,
        isCondition: true,
        symbol: sym,
        eventId: o.eventId ?? o.planId ?? null,
        title: 'Order recorded, not sent',
        body: `The desk recorded an order to ${String(side).toLowerCase() === 'sell' ? 'sell' : 'buy'} ${shares(qty)} of ${sym}${limit != null ? ` at ${price(limit)}` : ''}, but did not send it to your broker because sending orders is turned off.`,
        actions: [{ label: `Open ${sym}`, kind: 'open_symbol', symbol: sym, eventId: o.eventId ?? o.planId ?? null, primary: true }],
      })
    }

    liveActivities.push({
      id: buildAlertId('shadow_intent', sessionKey, 'active'),
      eventType: 'shadow_intent',
      accent: 'steel',
      pulsing: false,
      label: shadowOrders.length === 1 ? '1 order not sent' : `${shadowOrders.length} orders not sent`,
      metric: null,
      symbol: String(shadowOrders[0]?.symbol ?? '').toUpperCase() || null,
      eventId: shadowOrders[0]?.eventId ?? shadowOrders[0]?.planId ?? null,
    })
  }

  return { conditionToasts, liveActivities }
}

/** Extracts newly appeared broker fills since the previous poll without re-chiming initial history. */
export function extractNewBrokerFills(dayData, seenFillIdsRef) {
  if (!dayData?.events) return []
  const currentFills = []
  for (const e of dayData.events) {
    for (const f of e.fills ?? []) {
      if (f?.source === 'broker' && f.id != null) {
        currentFills.push({ ...f, symbol: e.symbol, eventId: e.id })
      }
    }
  }
  if (!seenFillIdsRef.current) {
    seenFillIdsRef.current = new Set(currentFills.map((f) => String(f.id)))
    return []
  }
  const fresh = []
  for (const f of currentFills) {
    const key = String(f.id)
    if (!seenFillIdsRef.current.has(key)) {
      seenFillIdsRef.current.add(key)
      fresh.push(f)
    }
  }
  return fresh
}

export function brokerLabelForDay(dayData) {
  return brokerEnvLabel(dayData?.broker)
}

/** Maps a /v2/alerts worker alert object into DeskToastStack shape while preserving sentence + Copy order ticket. */
export function adaptWorkerAlert(alert, dayData = null) {
  if (!alert) return null
  const ev = alert.eventId ? dayData?.events?.find((e) => e.id === alert.eventId) : null
  const sym = String(alert.symbol ?? ev?.symbol ?? '').toUpperCase() || null
  const kind = alert.kind ?? 'trigger'

  let severity = 'info'
  let accent = 'green'
  let sticky = false
  let title = sym ? `${sym} reached your entry` : 'Desk update'

  if (kind === 'stop') {
    severity = 'urgent'
    accent = 'danger'
    sticky = true
    title = sym ? `${sym} reached your stop` : 'A stop was reached'
  } else if (kind === 'stale_feed' || kind === 'close_out' || kind === 'close_out_warning') {
    severity = 'warning'
    accent = 'amber'
    sticky = true
    title = kind === 'stale_feed' ? 'Prices are delayed' : kind === 'close_out' ? 'Time to close your position' : 'The market closes soon'
  } else if (kind === 'goal') {
    severity = 'info'
    accent = 'green'
    sticky = false
    title = sym ? `${sym} reached your target` : 'A target was reached'
  } else if (kind === 'shadow_intent') {
    severity = 'info'
    accent = 'steel'
    sticky = false
    title = 'Order recorded, not sent'
  }

  let actions = []
  let hint = null
  let autoDismissMs = sticky ? null : INFO_AUTO_DISMISS_MS
  if (kind === 'trigger' && sym) {
    autoDismissMs = 12000
    actions = [
      { label: 'I bought', kind: 'log_fill', symbol: sym, eventId: alert.eventId ?? null, primary: true },
      ...(alert.eventId ? [{ label: 'Skip this trade', kind: 'skip_trade', symbol: sym, eventId: alert.eventId, primary: false }] : []),
    ]
    hint = alert.ticket ? 'Place the order at your broker, then select I bought.' : null
  } else if (sym) {
    actions = [{ label: `Open ${sym}`, kind: 'open_symbol', symbol: sym, eventId: alert.eventId ?? null, primary: true }]
  }

  return {
    id: alert.id ?? buildAlertId(kind, sym ?? 'desk', alert.eventId ?? 'item'),
    eventType: kind === 'trigger' ? 'trigger_alert' : kind,
    severity,
    accent,
    sticky,
    autoDismissMs,
    symbol: sym,
    eventId: alert.eventId ?? null,
    title,
    body: alert.sentence ?? '',
    rawBody: true,
    ticket: alert.ticket ?? null,
    hint,
    actions,
  }
}

/**
 * Manages active desk toasts with strict ID deduplication, single-chime-per-alert gating,
 * persistent dismissal of active conditions, and automatic clearing on condition resolution.
 */
export function useDeskToasts({ soundEnabled = true } = {}) {
  const [toasts, setToasts] = useState([])
  const toastsRef = useRef([])
  const soundEnabledRef = useRef(soundEnabled)
  const chimedIdsRef = useRef(new Set())
  const dismissedConditionsRef = useRef(new Set())

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  const commit = useCallback((updater) => {
    setToasts((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      toastsRef.current = next
      return next
    })
  }, [])

  const pushToast = useCallback((toast) => {
    if (!toast?.id) return false
    const alreadyActive = toastsRef.current.some((t) => t.id === toast.id)
    if (alreadyActive) return false

    const shouldChime = soundEnabledRef.current && !chimedIdsRef.current.has(toast.id)
    chimedIdsRef.current.add(toast.id)
    commit((prev) => (prev.some((t) => t.id === toast.id) ? prev : [...prev, toast]))
    if (shouldChime) playAlertSound(toast.severity)
    return true
  }, [commit])

  const reconcileConditions = useCallback((activeConditions = []) => {
    const incomingById = new Map()
    for (const c of activeConditions) {
      if (c?.id) incomingById.set(c.id, c)
    }

    // Clear dismissed/chimed memory for any condition that has resolved.
    for (const dismissedId of [...dismissedConditionsRef.current]) {
      if (!incomingById.has(dismissedId)) {
        dismissedConditionsRef.current.delete(dismissedId)
        chimedIdsRef.current.delete(dismissedId)
      }
    }

    const newlyAdded = []
    const nextList = []
    const keptIds = new Set()

    for (const existing of toastsRef.current) {
      if (!existing.isCondition) {
        nextList.push(existing)
        keptIds.add(existing.id)
        continue
      }
      const updated = incomingById.get(existing.id)
      if (updated) {
        // Update body/timer in place without re-chiming.
        nextList.push({ ...existing, ...updated })
        keptIds.add(existing.id)
      } else {
        // Condition resolved — auto-clear toast and allow future re-occurrence to chime.
        chimedIdsRef.current.delete(existing.id)
      }
    }

    for (const [id, cond] of incomingById) {
      if (keptIds.has(id) || dismissedConditionsRef.current.has(id)) continue
      nextList.push(cond)
      keptIds.add(id)
      if (!chimedIdsRef.current.has(id)) {
        chimedIdsRef.current.add(id)
        newlyAdded.push(cond)
      }
    }

    const changed = nextList.length !== toastsRef.current.length
      || nextList.some((item, idx) => {
        const prev = toastsRef.current[idx]
        return !prev || prev.id !== item.id || prev.body !== item.body || prev.title !== item.title || prev.severity !== item.severity
      })

    if (changed) commit(nextList)

    if (soundEnabledRef.current && newlyAdded.length > 0) {
      // Play highest-severity newly arrived condition sound once per poll batch.
      const rank = { urgent: 3, warning: 2, info: 1 }
      const top = newlyAdded.reduce((best, cur) => ((rank[cur.severity] ?? 0) > (rank[best.severity] ?? 0) ? cur : best))
      playAlertSound(top.severity)
    }
  }, [commit])

  const dismissToast = useCallback((id) => {
    const target = toastsRef.current.find((t) => t.id === id)
    if (target?.isCondition) {
      dismissedConditionsRef.current.add(id)
    }
    commit((prev) => prev.filter((t) => t.id !== id))
  }, [commit])

  return { toasts, pushToast, reconcileConditions, dismissToast }
}
