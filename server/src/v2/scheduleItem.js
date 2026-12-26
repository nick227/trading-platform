// What a schedule item is, described along four independent axes (Morning Plan MP2). Pure; shared by the API,
// the worker and the app. CalendarEvent.state stays the stored lifecycle field, but nothing else is read out of it:
//
//   type         what the item is           trade | price_alert | reminder | sit_out | note
//   source       who put it there           suggested (Alpha Engine day plan) | personal | broker (unplanned fill)
//   status       where it is in its life    draft | scheduled | watching | open | completed | expired | skipped | cancelled | archived
//   environment  where trades are recorded  none (nothing recorded) | manual (you typed fills) | broker (broker-confirmed) | simulated (practice)
//
// A suggestion the user hasn't acted on is not a CalendarEvent; `suggestionFacets` describes it on the same axes.
// Simulated activity lives in PracticeTrade, never in TradeFill, so `environment: 'simulated'` can't share a
// ledger with manual or broker fills.

export const ITEM_TYPES = Object.freeze(['trade', 'price_alert', 'reminder', 'sit_out', 'note'])
export const ITEM_SOURCES = Object.freeze(['suggested', 'personal', 'broker'])
export const ITEM_STATUSES = Object.freeze(['suggested', 'draft', 'scheduled', 'watching', 'open', 'completed', 'expired', 'skipped', 'cancelled', 'archived'])
export const ITEM_ENVIRONMENTS = Object.freeze(['none', 'manual', 'broker', 'simulated'])

const TYPE_OF_KIND = { trade: 'trade', alert: 'price_alert', reminder: 'reminder', rule: 'sit_out', note: 'note', idea: 'trade' }

export function typeOf(event) {
  return TYPE_OF_KIND[event?.kind] ?? 'note'
}

export function sourceOf(event) {
  if (event?.origin === 'unplanned_broker') return 'broker'
  if (event?.predictionId) return 'suggested'
  return 'personal'
}

/** Practice mode lives on the current version (mode 'practice'), so it is versioned like every other change. */
export function isPractice(event) {
  const v = event?.current ?? event?.versions?.[0] ?? null
  return v?.mode === 'practice'
}

const live = (fills) => (fills ?? []).filter((f) => !f.supersededById)

export function environmentOf(event, { fills = event?.fills, practice = event?.practice } = {}) {
  if (isPractice(event) || practice) return 'simulated'
  const f = live(fills)
  if (f.some((x) => x.source === 'broker')) return 'broker'
  if (f.length) return 'manual'
  return 'none'
}

/**
 * Lifecycle status. `practice` is the event's PracticeTrade row (or null): a simulated entry makes the item open
 * even though no TradeFill exists, and a simulated window that closed untriggered makes it expired.
 */
export function statusOf(event, { fills = event?.fills, practice = event?.practice } = {}) {
  const s = event?.state
  if (s === 'cancelled') return 'cancelled'
  if (s === 'archived') return 'archived'
  if (s === 'skipped') return 'skipped'
  if (s === 'unscheduled') return 'draft'
  if (s === 'active_rule') return 'scheduled'
  if (practice) {
    if (practice.status === 'open') return 'open'
    if (practice.status === 'closed') return 'completed'
    if (practice.status === 'expired') return 'expired'
  }
  if (s === 'in_trade') return 'open'
  if (s === 'watching') return 'watching'
  if (s === 'planned') return 'scheduled'
  if (s === 'done') {
    // Finished with nothing bought: the condition never came (or a reminder / price alert went off).
    const t = typeOf(event)
    if (t === 'reminder' || t === 'price_alert') return 'completed'
    return live(fills).length ? 'completed' : 'expired'
  }
  return 'scheduled'
}

export function facetsOf(event, opts = {}) {
  return { type: typeOf(event), source: sourceOf(event), status: statusOf(event, opts), environment: environmentOf(event, opts) }
}

export function suggestionFacets() {
  return { type: 'trade', source: 'suggested', status: 'suggested', environment: 'none' }
}

/**
 * The one word the user sees for an item's status. The five owner statuses (Suggested, Watching, Practicing,
 * Completed, Expired) plus the plain words for a plan you record yourself (Scheduled, Holding).
 */
export function statusLabel({ type, status, environment }) {
  if (status === 'suggested') return 'Suggested'
  if (environment === 'simulated' && (status === 'watching' || status === 'open')) return 'Practicing'
  if (status === 'open') return 'Holding'
  if (status === 'watching') return type === 'reminder' ? 'Scheduled' : 'Watching'
  if (status === 'completed') return type === 'reminder' ? 'Done' : type === 'price_alert' ? 'Went off' : 'Completed'
  return {
    draft: 'Not scheduled', scheduled: type === 'sit_out' ? 'Sit out' : 'Scheduled', expired: 'Expired',
    skipped: 'Skipped', cancelled: 'Removed', archived: 'Archived',
  }[status] ?? 'Scheduled'
}

/** "Simulated" / "Recorded by you" / "From your broker": shown wherever a trade's numbers appear. */
export function environmentLabel(environment) {
  return { simulated: 'Simulated', manual: 'Recorded by you', broker: 'From your broker', none: null }[environment] ?? null
}
