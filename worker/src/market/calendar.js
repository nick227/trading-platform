// Fetches today's market session from Alpaca and schedules open/close callbacks.
// Alpaca is the source of truth — never rely on server timezone or hardcoded hours.

import { log } from '../logger.js'

let marketOpen  = null  // Date
let marketClose = null  // Date
let isOpen      = false
let lastRefreshedAt = null

export async function initCalendar(broker) {
  return refreshCalendar(broker)
}

export async function refreshCalendar(broker) {
  const clock = await broker.getClock()
  isOpen      = clock.is_open

  // Parse next open/close from clock
  marketOpen  = new Date(clock.next_open)
  marketClose = new Date(clock.next_close)
  lastRefreshedAt = new Date()

  const now = Date.now()
  const msUntilOpen  = marketOpen.getTime()  - now
  const msUntilClose = marketClose.getTime() - now

  log.info({ isOpen, nextOpen: marketOpen.toISOString(), nextClose: marketClose.toISOString() }, 'calendar_refresh')

  return { isOpen, marketOpen, marketClose, msUntilOpen, msUntilClose, lastRefreshedAt }
}

const MAX_TIMEOUT_MS = 2_147_483_647
let openTimer = null
let closeTimer = null

// Schedule a callback at market open (ms from now)
export function onMarketOpen(msUntilOpen, callback) {
  if (openTimer) {
    clearTimeout(openTimer)
    openTimer = null
  }
  if (msUntilOpen <= 0) {
    callback()
    return
  }
  const delay = Math.min(msUntilOpen, MAX_TIMEOUT_MS)
  log.info({ inMinutes: Math.round(delay / 60000) }, 'market_open_scheduled')
  openTimer = setTimeout(() => {
    openTimer = null
    if (msUntilOpen > MAX_TIMEOUT_MS) {
      onMarketOpen(msUntilOpen - MAX_TIMEOUT_MS, callback)
    } else {
      callback()
    }
  }, delay)
  openTimer.unref?.()
}

// Schedule a callback at market close (ms from now)
export function onMarketClose(msUntilClose, callback) {
  if (closeTimer) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
  if (msUntilClose <= 0) {
    callback()
    return
  }
  const delay = Math.min(msUntilClose, MAX_TIMEOUT_MS)
  log.info({ inMinutes: Math.round(delay / 60000) }, 'market_close_scheduled')
  closeTimer = setTimeout(() => {
    closeTimer = null
    if (msUntilClose > MAX_TIMEOUT_MS) {
      onMarketClose(msUntilClose - MAX_TIMEOUT_MS, callback)
    } else {
      callback()
    }
  }, delay)
  closeTimer.unref?.()
}

export function clearCalendarTimers() {
  if (openTimer) {
    clearTimeout(openTimer)
    openTimer = null
  }
  if (closeTimer) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
}

export function getMarketHours() {
  return { isOpen, marketOpen, marketClose }
}

export function setMarketOpenState(nextIsOpen) {
  isOpen = nextIsOpen
}

export function getLastCalendarRefreshAt() {
  return lastRefreshedAt
}
