// One vocabulary for bot and order states. Order statuses mirror the server's
// Execution.status column (server/prisma/schema.prisma).

/** A bot's run state, as the bot pages and lists show it. */
export const BOT_STATUS_LABEL = Object.freeze({
  running: 'Running',
  paused: 'Paused',
  stopped: 'Stopped',
  error: 'Error',
  unknown: 'Unknown',
})

export const botStatusLabel = status => BOT_STATUS_LABEL[status] ?? status

/** Orders still in flight: they can fill, so they are listed as waiting, never as history. */
export const OPEN_ORDER_STATUSES = Object.freeze(new Set(['queued', 'processing', 'submitted', 'partially_filled', 'needs_reconciliation']))

export const ORDER_STATUS_LABEL = Object.freeze({
  queued: 'Queued',
  processing: 'Working',
  submitted: 'Sent to broker',
  partially_filled: 'Partly filled',
  needs_reconciliation: 'Being checked',
  filled: 'Filled',
  cancelled: 'Cancelled',
  failed: 'Failed',
  refused: 'Refused',
})

export const orderStatusLabel = status => ORDER_STATUS_LABEL[status] ?? status

/** 'pos' once filled, 'neg' when it ended without a fill, 'warn' while open. */
export function orderStatusTone(status) {
  if (status === 'filled') return 'pos'
  return OPEN_ORDER_STATUSES.has(status) ? 'warn' : 'neg'
}
