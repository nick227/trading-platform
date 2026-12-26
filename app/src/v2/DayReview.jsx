// Day review: one screen at the end of a day. What needs you, how each trade went, one note for tomorrow.
// Facts only, from your buys and sells and the day's prices. No grades, no limits.
import { useState } from 'react'
import { usePolling, postV2 } from './api.js'
import { dollars, longDate, price } from './format.js'
import { useAction } from './actionsUi.jsx'

const EXIT = { stop: 'at your stop', goal: 'at your target', manual: '' }
const CHECK_IN = { followed: 'Followed the plan', late: 'Got in late', moved_stop: 'Moved the stop', other: 'Something else' }

function TradeLine({ t, onOpen }) {
  const x = t.excursions
  const a = t.afterExit
  const exit = EXIT[t.slippage?.exitKind] ?? ''
  return (
    <li className="dr-trade">
      <button type="button" className="dr-trade-head" onClick={() => onOpen(t.id)}>
        <strong className="tabular-nums">{t.symbol}</strong>
        <span>{t.closed ? `Bought ${t.qty} at ${price(t.buy)}, sold at ${price(t.sell)}${exit ? ` ${exit}` : ''}` : `Holding ${t.qty} bought at ${price(t.buy)}`}</span>
        {t.closed && <span className={`tabular-nums ${t.pnlCents >= 0 ? 'up' : 'down'}`}>{dollars(t.pnlCents, { signed: true })}</span>}
      </button>
      <ul className="dr-facts">
        <li>{t.checkIn ? `${CHECK_IN[t.checkIn] ?? 'Answered'}${t.note ? ` · “${t.note}”` : ''}` : t.closed ? 'Not answered yet: did you follow the plan?' : 'Still open'}</li>
        {x && <li>While you held it went as high as {price(x.best)} and as low as {price(x.worst)}.</li>}
        {a?.high && a.high.perShare > 0 && <li>After you sold it reached {price(a.high.price)} within {a.minutes} minutes.</li>}
      </ul>
    </li>
  )
}

export function DayReview({ day, onClose, onOpenTrade, onChanged }) {
  const session = day.session
  const view = usePolling(`/v2/rituals/${session}/evening`, {}, 0)
  const e = view.data
  const done = Boolean(e?.ritual?.eveningCompletedAt)
  const [note, setNote] = useState(null)
  const { busy, error, run } = useAction()
  const noteValue = note ?? e?.ritual?.sessionNote ?? ''
  const needs = [
    ...(e?.openTrades ?? []).map((t) => ({ id: t.id, text: `${t.symbol} is still open. Record your sale.` })),
    ...(e?.missingCheckIns ?? []).map((t) => ({ id: t.id, text: `${t.symbol}: did you follow the plan?` })),
  ]
  const finish = () => run(async () => {
    await postV2(`/v2/rituals/${session}/evening`, { note: noteValue.trim() || null, complete: true })
    await view.reload(); await onChanged?.()
  })
  return (
    <section className="panel trade-screen day-review" aria-label="Day review">
      <header className="ts-head">
        <button type="button" className="btn ghost small ts-back" onClick={onClose}>← Back</button>
        <div className="ts-title">
          <span className="ts-step">Day review</span>
          <h2>{longDate(session)}</h2>
        </div>
      </header>
      <div className="ts-body">
        {!e && (view.error
          ? <div className="ts-actions"><p className="error small" role="alert">Couldn’t load the day.</p><button type="button" className="btn ghost small" onClick={() => view.reload()}>Retry</button></div>
          : <p className="muted">Loading…</p>)}
        {e && (
          <>
            <p className={`ts-result ${e.realizedPnlCents >= 0 ? 'up' : 'down'}`}>
              {e.tradesTaken ? dollars(e.realizedPnlCents, { signed: true }) : 'No trades'}
              {e.tradesTaken > 0 && <span className="ts-result-sub"> · {e.tradesTaken} trade{e.tradesTaken === 1 ? '' : 's'}</span>}
            </p>
            {needs.length > 0 && (
              <section className="ts-task" aria-label="Needs you">
                <h3 className="ts-question">Needs you</h3>
                <ul className="dr-needs">
                  {needs.map((n) => (
                    <li key={`${n.id}:${n.text}`}><span>{n.text}</span> <button type="button" className="btn outline small" onClick={() => onOpenTrade(n.id)}>Open</button></li>
                  ))}
                </ul>
              </section>
            )}
            {e.trades?.length > 0 && (
              <ul className="dr-trades" aria-label="Trades">
                {e.trades.map((t) => <TradeLine key={t.id} t={t} onOpen={onOpenTrade} />)}
              </ul>
            )}
            <section className="ts-task" aria-label="Note for tomorrow">
              <label className="ts-field"><span>Note for tomorrow (optional)</span>
                <textarea rows={2} maxLength={280} value={noteValue} onChange={(x) => setNote(x.target.value)} aria-label="Note for tomorrow" />
              </label>
              {error && <p className="error small" role="alert">{error}</p>}
              <div className="ts-actions">
                <button type="button" className="btn primary" disabled={busy} onClick={finish}>{done ? 'Save note' : 'Finish the day'}</button>
                {done && <span className="muted small" role="status">Day finished.</span>}
              </div>
            </section>
          </>
        )}
      </div>
    </section>
  )
}
