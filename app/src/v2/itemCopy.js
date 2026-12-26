// Reminders and price alerts in plain words (PersonalItems.jsx, the grid). Pure; no React.
import { ctTime, price, zoneLabel } from './format.js'

const STATUS = {
  watching: { alert: 'Waiting', reminder: 'Set' },
  done: { alert: 'Went off', reminder: 'Done' },
  cancelled: { alert: 'Removed', reminder: 'Removed' },
}

/** Plain words for an item. Pure. */
export function itemText(e) {
  const v = e?.current ?? {}
  if (e?.kind === 'alert') {
    const lvl = v.entryPrice != null ? price(Number(v.entryPrice)) : ''
    const fired = (e.alerts ?? []).find((a) => a.kind === 'price_alert')
    const expired = (e.alerts ?? []).some((a) => a.kind === 'alert_expired')
    const dir = v.side === 'below' ? 'Below' : 'Above'
    const status = e.state === 'done' ? (expired ? 'Didn’t happen' : 'Went off') : (STATUS[e.state]?.alert ?? 'Waiting')
    const detail = fired
      ? `${e.symbol} traded at ${price(fired.price)} at ${ctTime(fired.firedAt)} ${zoneLabel()}.`
      : expired
        ? `${e.symbol} didn’t ${v.side === 'below' ? 'fall to' : 'reach'} ${lvl} before the close.`
        : `We alert you once when a live ${e.symbol} trade is ${v.side === 'below' ? 'at or below' : 'at or above'} ${lvl}, until the close.`
    return { type: 'Price alert', title: `${e.symbol} · ${dir} ${lvl}`, status, detail }
  }
  if (e?.kind === 'reminder') {
    const when = v.windowStartAt ? `${ctTime(v.windowStartAt)} ${zoneLabel()}` : ''
    const status = STATUS[e.state]?.reminder ?? 'Set'
    return { type: 'Reminder', title: e.title ?? 'Reminder', status,
      detail: e.state === 'done' ? `Reminded you at ${when}.` : `We remind you once at ${when}.` }
  }
  return null
}
