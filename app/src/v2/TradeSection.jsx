// "Your trade" (B3): copy the order to your broker, then record the fill in the desk. The fills you
// record make the day's P&L, trade count, loss limit, losing streak and step-back true.
import { useEffect, useRef, useState } from 'react'
import { sourceLabel } from '../../../server/src/v2/copyTokens.js'
import { orderTicket, positionOf, money, price as px } from '../../../server/src/v2/explain.js'
import { CopyButton } from './alerts.jsx'
import { useAction } from './actionsUi.jsx'
import { chaseCheck } from './phase.js'
import { budgetText, stepBackText } from './TopBar.jsx'
import { BrokerBanner } from './BrokerBanner.jsx'
import { syncBadge, verificationBadge, reassignTargets, SHORT_CAVEAT, UNTRACKED_EXIT } from './brokerSync.js'
import { ctTime, zoneLabel } from './format.js'

export const WIDEN_PAUSE_S = 10

const cleanPrice = (v) => v.replace(/[^0-9.]/g, '')

function FillForm({ label, button, defaultPrice, defaultQty, qtyEditable, livePrice = null, presets = [], maxQty = null, shortcuts = false, onSubmit, busy }) {
  const [priceText, setPrice] = useState(defaultPrice != null ? Number(defaultPrice).toFixed(2) : '')
  const [qtyText, setQty] = useState(defaultQty != null ? String(defaultQty) : '')
  const q = Number(qtyText)
  const tooMany = maxQty != null && q > maxQty
  const ok = Number(priceText) > 0 && q > 0 && !tooMany
  return (
    <form className="fill-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit({ price: Number(priceText), qty: q }) }}>
      {presets.length > 0 && (
        <div className="preset-row fill-presets" role="group" aria-label="Quick price presets">
          {presets.map((p) => (
            <button key={p.label} type="button" className="preset-chip" onClick={() => setPrice(Number(p.price).toFixed(2))}>
              {p.label} {px(p.price)}
            </button>
          ))}
        </div>
      )}
      <label>
        <span>{label}</span>
        <input inputMode="decimal" aria-label={label} value={priceText} onChange={(e) => setPrice(cleanPrice(e.target.value))} />
      </label>
      <label><span>Shares</span><input inputMode="numeric" aria-label="Shares" value={qtyText} disabled={!qtyEditable} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ''))} /></label>
      {shortcuts && maxQty > 1 && (
        <span className="qty-shortcuts">
          <button type="button" className="btn ghost small" onClick={() => setQty(String(Math.max(1, Math.floor(maxQty / 2))))}>Half</button>
          <button type="button" className="btn ghost small" onClick={() => setQty(String(maxQty))}>All</button>
        </span>
      )}
      <button type="submit" className="btn primary small" disabled={busy || !ok}>{button}</button>
      {livePrice != null && presets.length === 0 && (
        <button type="button" className="btn ghost small fill-use-live" onClick={() => setPrice(Number(livePrice).toFixed(2))}>
          Use live {px(livePrice)}
        </button>
      )}
      {tooMany && <span className="error small" role="alert">You hold {maxQty} shares.</span>}
    </form>
  )
}

/**
 * Move the get-out while holding. Tightening (and Break-even) applies at once. Widening shows the new dollar loss
 * and a calm 10-second pause before Confirm unlocks; the server still refuses anything over today's loss budget.
 */
function MoveStop({ event, pos, stop, actions }) {
  const { busy, error, run } = useAction()
  const [text, setText] = useState('')
  const [pending, setPending] = useState(null) // { stop, pnlCents }
  const [left, setLeft] = useState(0)
  const triggerRef = useRef(null)
  const dialogRef = useRef(null)
  const keepBtnRef = useRef(null)
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (!pending || left <= 0) return undefined
    const t = setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => clearTimeout(t)
  }, [pending, left])
  useEffect(() => {
    if (pending && !wasOpenRef.current) {
      keepBtnRef.current?.focus()
    } else if (!pending && wasOpenRef.current) {
      triggerRef.current?.focus()
    }
    wasOpenRef.current = Boolean(pending)
  }, [pending])
  const pnlAt = (v) => Math.round((v - pos.buy) * pos.openQty * 100)
  const submit = (v) => {
    if (!(v > 0) || v === Number(stop)) return
    if (v < Number(stop)) { setPending({ stop: v, pnlCents: pnlAt(v) }); setLeft(WIDEN_PAUSE_S); return }
    run(async () => { await actions.moveStop(event.id, { stopPrice: v }); setText('') })
  }
  const onDialogKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setPending(null)
      return
    }
    if (e.key === 'Tab' && dialogRef.current) {
      const focusable = [...dialogRef.current.querySelectorAll('button:not(:disabled)')]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }
  if (pending) {
    const curPnl = pnlAt(Number(stop))
    return (
      <div ref={dialogRef} className="widen-pause" role="alertdialog" aria-label="Widen the stop?" onKeyDown={onDialogKeyDown}>
        {pending.pnlCents >= 0 ? (
          <p>Lowering your stop to <strong>{px(pending.stop)}</strong> keeps <strong>{money(pending.pnlCents)}</strong> locked in (now {money(curPnl)} locked in).</p>
        ) : curPnl > 0 ? (
          <p>Lowering your stop to <strong>{px(pending.stop)}</strong> puts <strong>{money(Math.abs(pending.pnlCents))}</strong> at stake (now {money(curPnl)} locked in).</p>
        ) : (
          <p>Widening your stop to <strong>{px(pending.stop)}</strong> puts <strong>{money(Math.abs(pending.pnlCents))}</strong> at stake (now {money(Math.abs(curPnl))}).</p>
        )}
        <p className="muted small">
          {left > 0 ? `Confirmation unlocks in ${left}s.` : 'Confirm the widened stop below, or keep the existing level.'}
          {left === 0 && <span className="sr-only" aria-live="polite">Confirmation unlocked.</span>}
        </p>
        <div className="row-actions">
          <button ref={keepBtnRef} type="button" className="btn ghost small" onClick={() => setPending(null)}>Keep {px(stop)}</button>
          <button type="button" className="btn outline small" disabled={left > 0 || busy}
            onClick={() => run(async () => { await actions.moveStop(event.id, { stopPrice: pending.stop, confirmWiden: true }); setPending(null); setText('') })}>Widen to {px(pending.stop)}</button>
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    )
  }
  const even = Math.round(pos.buy * 100) / 100
  return (
    <form className="move-stop" onSubmit={(e) => { e.preventDefault(); submit(Number(text)) }}>
      <label><span>Move stop to</span><input ref={triggerRef} inputMode="decimal" aria-label="Move stop to" value={text} placeholder={Number(stop).toFixed(2)} onChange={(e) => setText(cleanPrice(e.target.value))} /></label>
      <button type="submit" className="btn outline small" disabled={busy || !(Number(text) > 0)}>Move</button>
      {Number(stop) < even && <button type="button" className="btn ghost small" disabled={busy} onClick={() => submit(even)}>Break-even {px(even)}</button>}
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  )
}

/** "Check this match": move the block's broker fills to the block they belong to (writes an audit row). */
function ReassignFill({ event, day, actions }) {
  const { busy, error, run } = useAction()
  const targets = reassignTargets(day, event)
  const [target, setTarget] = useState('')
  const moving = (event.fills ?? []).filter((f) => f.source === 'broker' && ['ambiguous', 'unplanned', 'auto'].includes(f.matchStatus))
  if (!targets.length || !moving.length) return null
  const label = (x) => `${x.title ?? x.symbol}${x.current?.windowStartAt ? ` · ${ctTime(x.current.windowStartAt)} ${zoneLabel()}` : ''}`
  return (
    <form className="reassign-fill" onSubmit={(e) => { e.preventDefault(); if (target) run(async () => { for (const f of moving) await actions.reassignFill(f.id, target) }) }}>
      <label><span className="small">Belongs to another block?</span>
        <select aria-label="Move broker fill to" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Pick a block…</option>
          {targets.map((x) => <option key={x.id} value={x.id}>{label(x)}</option>)}
        </select>
      </label>
      <button type="submit" className="btn outline small" disabled={busy || !target}>Move fill</button>
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  )
}

/** With a broker connected, hand entry is a fallback (a fill at another broker), folded away. */
function ManualFills({ connected, children }) {
  if (!connected) return children
  return (
    <details className="manual-fills">
      <summary className="small">Record a fill by hand (another broker)</summary>
      {children}
    </details>
  )
}

export function TradeSection({ event, input, day, actions, flash, cautions = [] }) {
  const { busy, error, run } = useAction()
  const fillsCount = (event?.fills ?? []).length
  const undoKey = `${event?.id ?? ''}:${fillsCount}`
  const [confirmUndoFor, setConfirmUndoFor] = useState(null)
  const [confirmPaper, setConfirmPaper] = useState(false)
  const confirmUndo = confirmUndoFor === undoKey
  if (!event || event.kind !== 'trade') return null
  const today = day?.session === day?.today
  const pos = positionOf(event.fills ?? [], Number(input.entry), Number(input.riskStop ?? input.stop))
  const ticket = orderTicket(input)
  const practiceOnly = Boolean(event.current?.sizingInputs?.practiceOnly)
  const canBuy = today && !pos && ['planned', 'watching', 'done'].includes(event.state)
  const livePrice = input.live?.state === 'LIVE' ? input.live.price : null
  const cooldownText = stepBackText(day?.risk, day?.now)
  const lockBanner = day?.risk?.locked
    ? `${budgetText(day.risk)} — daily rule lock is active; do not place new orders.`
    : cooldownText
      ? `${cooldownText} — pause before placing a new order.`
      : null
  const lastFill = (event.fills ?? []).at(-1)
  const lastSide = lastFill?.side === 'sell' ? 'sale' : 'buy'
  const undoLabel = `Undo ${lastSide} fill`
  const undo = fillsCount > 0 && today && lastFill?.source !== 'broker' && (confirmUndo ? (
    <div className="inline-confirm" role="group" aria-label={`Confirm ${undoLabel.toLowerCase()}`}>
      <span className="small">Remove last {lastSide} fill ({lastFill?.qty} at {px(lastFill?.price)})?</span>
      <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmUndoFor(null)}>Keep</button>
      <button type="button" className="btn outline small" disabled={busy} onClick={() => run(async () => { await actions.undoFill(event.id); setConfirmUndoFor(null) })}>Remove fill</button>
    </div>
  ) : (
    <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmUndoFor(undoKey)}>{undoLabel}</button>
  ))
  const sync = syncBadge(event)
  const verify = verificationBadge(event)
  const showVerify = Boolean(verify && (!sync || verify.key === 'partially_confirmed'))
  const connected = Boolean(day?.broker?.connected)
  const paperOrder = (day?.broker?.paperOrders ?? []).find((o) => o.planId === event.id && Number(o.planVersion) === Number(event.current?.version)) ?? null
  const paperReady = Boolean(
    connected
    && day?.broker?.environment === 'alpaca_paper'
    && day?.broker?.paperExecutionEnabled
    && event.state === 'watching'
    && !practiceOnly
    && !lockBanner
    && actions?.submitPaperOrder,
  )
  if (!canBuy && !pos && !sync && !verify) return null
  return (
    <section id="sheet-trade" className={`card trade-card${flash === 'trade' ? ' flash' : ''}`} aria-label="Your trade">
      <h3>
        Your trade
        {sync && <span className={`sync-badge sync-${sync.key}`}>{sync.text}</span>}
        {showVerify && <span className={`verify-pill verify-${verify.key}`}>{verify.text}</span>}
      </h3>
      <BrokerBanner position={event.brokerPosition} actions={actions} />
      {(event.fills ?? []).some((f) => f.paperIsolated) && (
        <p className="muted small" role="note">Paper test fill — excluded from your live daily loss limit and trade count.</p>
      )}
      {event.shortUntracked && <p className="budget-warn small" role="note">{SHORT_CAVEAT}</p>}
      {sync?.key === 'untracked' && <p className="muted small" role="note">{UNTRACKED_EXIT}</p>}
      {sync?.key === 'check' && <p className="small">Your broker fill fit more than one block. It’s on this one — move it if that’s wrong.</p>}
      {(sync?.key === 'check' || sync?.key === 'unplanned') && <ReassignFill event={event} day={day} actions={actions} />}
      {canBuy && (
        <>
          {ticket && livePrice != null && (() => {
            const chase = chaseCheck({ entry: input.entry, stop: input.stop, goal: input.goal, livePrice })
            return chase ? <p className="chase-line" role="note">{chase.text}</p> : null
          })()}
          {practiceOnly && <p className="muted small practice-note">Practice only — Long Shot ideas stay off your broker. Record a practice buy here if you want to follow it.</p>}
          {lockBanner && <p className="budget-warn small" role="alert">{lockBanner}</p>}
          {cautions.length > 0 && (
            <ul className="caution-banner" aria-label="Cautions before ordering">
              {cautions.map((c) => (
                <li key={c.key} className={`caution-line caution-${c.level}`}>
                  <span className="caution-source">{sourceLabel(c.source)}</span>{' '}
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
          )}
          {ticket && !practiceOnly && (
            <div className="ticket">
              <pre>{ticket.text}</pre>
              <div className="ticket-actions">
                <CopyButton text={ticket.text} label="Copy order" className={lockBanner ? 'btn ghost small' : 'btn outline small'} />
                {paperOrder ? (
                  <span className="paper-order-status" role="status">
                    Paper order · {paperOrder.status}
                    {['ACCEPTED', 'WORKING', 'SUBMITTING'].includes(paperOrder.status) && paperOrder.brokerOrderId && actions?.cancelPaperOrder && (
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={busy}
                        onClick={() => run(() => actions.cancelPaperOrder(paperOrder.brokerOrderId))}
                      >
                        Cancel paper order
                      </button>
                    )}
                  </span>
                ) : paperReady ? (
                  confirmPaper ? (
                    <div className="inline-confirm paper-order-confirm" role="group" aria-label="Confirm Alpaca Paper order">
                      <span className="small">Paper bracket: BUY {event.current?.sizedQty} {input.symbol} · Stop {px(input.stop)} · Target {px(input.goal)}</span>
                      <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmPaper(false)}>Cancel</button>
                      <button
                        type="button"
                        className="btn go small"
                        disabled={busy}
                        onClick={() => run(async () => { await actions.submitPaperOrder(event.id, Number(event.current?.version ?? 1)); setConfirmPaper(false) })}
                      >
                        Confirm Paper order
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn go small" disabled={busy} onClick={() => setConfirmPaper(true)}>Send to Alpaca Paper</button>
                  )
                ) : (
                  <button type="button" className="btn ghost small btn-broker-disabled" disabled title="Alpaca & Schwab live order routing is disabled during beta">Send to broker · Soon</button>
                )}
              </div>
              <p className="muted tiny ticket-hint">1. Place at your broker → 2. Tap <strong>Log buy fill</strong> below.</p>
            </div>
          )}
          {connected && <p className="muted small">Your connected brokerage account confirms completed trades automatically.</p>}
          <ManualFills connected={connected}>
            <FillForm key={`buy:${event.id}:${event.current?.id ?? ''}:${event.current?.sizedQty ?? ''}:${input.entry ?? ''}`}
              label="Entry price" button="Log buy fill" defaultPrice={input.entry} defaultQty={event.current?.sizedQty} livePrice={livePrice} qtyEditable busy={busy}
              onSubmit={(b) => run(() => actions.fill(event.id, { side: 'buy', ...b }))} />
          </ManualFills>
        </>
      )}
      {pos && pos.openQty > 0 && (
        <>
          <p><strong>Holding {pos.openQty} shares at {px(pos.buy)}{pos.buys.length > 1 ? ' average' : ''}</strong>{livePrice != null && <> · now {money(Math.round((livePrice - pos.buy) * pos.openQty * 100), { signed: true })}</>}</p>
          {pos.soldQty > 0 && (
            <p className="small partial-line">Sold {pos.soldQty} of {pos.qty} at {px(pos.avgSell)}{pos.sells.length > 1 ? ' average' : ''} · {money(pos.realizedCents, { signed: true })} · {pos.openQty} still open</p>
          )}
          {input.stop == null
            ? <p className="muted small">This trade wasn’t on your plan, so it has no stop yet. Set one below to track its risk.</p>
            : <p className="muted small">Your stop is {px(input.stop)} and the target is {px(input.goal)}. Alerts fire while the feed reads LIVE — always monitor open orders at your broker.</p>}
          {today && <MoveStop event={event} pos={pos} stop={input.stop} actions={actions} />}
          <ManualFills connected={connected}>
            <FillForm key={`sell:${event.id}:${pos.openQty}`}
              label="Exit price" button="Log exit fill" defaultPrice={livePrice} defaultQty={pos.openQty} livePrice={livePrice}
              presets={[
                input.goal != null ? { label: 'Target', price: input.goal } : null,
                input.stop != null ? { label: 'Stop', price: input.stop } : null,
                livePrice != null ? { label: 'Live', price: livePrice } : null,
              ].filter(Boolean)}
              qtyEditable maxQty={pos.openQty} shortcuts busy={busy}
              onSubmit={(b) => run(() => actions.fill(event.id, { side: 'sell', ...b }))} />
          </ManualFills>
          {!practiceOnly && (
            <button type="button" className="btn ghost small btn-broker-disabled" disabled title="Alpaca & Schwab live order routing is disabled during beta">Close at broker · Soon</button>
          )}
          {today && !connected && pos.soldQty === 0 && pos.qty < (event.current?.sizedQty ?? 0) && (
            <details className="split-fill">
              <summary className="small">Your order filled in pieces? Record another buy fill</summary>
              <FillForm key={`buy-${pos.qty}`} label="Another fill at" button="Record buy fill" defaultPrice={input.entry} defaultQty={event.current.sizedQty - pos.qty} qtyEditable
                maxQty={event.current.sizedQty - pos.qty} busy={busy} onSubmit={(b) => run(() => actions.fill(event.id, { side: 'buy', ...b }))} />
            </details>
          )}
          {undo}
        </>
      )}
      {pos && pos.sell != null && (
        <>
          <p className="muted small">Sold {pos.qty} at {px(pos.sell)}{pos.sells.length > 1 ? ` average, in ${pos.sells.length} parts` : ''} · {money(pos.pnlCents, { signed: true })}. The review has the details.</p>
          {undo}
        </>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  )
}
