import { useCallback, useEffect, useRef, useState } from 'react'
import { get, post } from '../../../api/client.js'
import { useAuth } from '../../../app/AuthProvider'
import OrderTicket from './OrderTicket.jsx'

const TERMINAL = new Set(['filled', 'cancelled', 'failed', 'refused'])
const notify = (callback, value) => { try { callback?.(value) } catch (error) { console.error('Paper order callback failed', error) } }
const readRecovery = key => { try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null } }
const saveRecovery = (key, value) => { try { value ? sessionStorage.setItem(key, JSON.stringify(value)) : sessionStorage.removeItem(key) } catch { /* Memory identity remains valid in restricted browsers. */ } }

/** Public contract: docs/contracts/ORDER_COMPONENT_CONTRACT.md. */
export default function PaperOrderTicket(props) {
  const auth = useAuth()
  const symbol = String(props.symbol ?? '').trim().toUpperCase()
  const identity = `${auth?.user?.id ?? 'session'}:${props.portfolioId ?? 'default-paper'}:${symbol}`
  return <PaperOrderSession key={identity} {...props} symbol={symbol} identity={identity} />
}

function PaperOrderSession({ symbol, name, portfolioId, initialSide = 'buy', initialMode = 'immediate', onRecorded, onStatusChange, onClose, className = '', identity }) {
  const recoveryKey = `paper-order:${identity}`
  const [context, setContext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [draft, setDraft] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(() => Boolean(readRecovery(recoveryKey)))
  const request = useRef(readRecovery(recoveryKey))
  const mounted = useRef(true)
  const submitting = useRef(false)
  const callbacks = useRef({ onRecorded, onStatusChange })
  callbacks.current = { onRecorded, onStatusChange }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const load = useCallback(async () => {
    setLoading(true)
    setContext(null)
    setError(null)
    try {
      const data = await get('/orders/context', { ticker: symbol, portfolioId })
      if (mounted.current) setContext(data)
    } catch (e) { if (mounted.current) setError(e.serverMessage || e.message) }
    finally { if (mounted.current) setLoading(false) }
  }, [symbol, portfolioId])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!receipt?.id || TERMINAL.has(receipt.status)) return
    let cancelled = false
    let timer
    const poll = async () => {
      try {
        const next = await get(`/executions/${encodeURIComponent(receipt.id)}`)
        if (cancelled) return
        if (next.status !== receipt.status || next.filledQuantity !== receipt.filledQuantity || next.cancelRequestedAt !== receipt.cancelRequestedAt) {
          setReceipt(next)
          notify(callbacks.current.onStatusChange, next)
        }
        setError(null)
      } catch { if (!cancelled) setError('Status is temporarily unavailable. The recorded order is still being tracked.') }
      if (!cancelled) timer = setTimeout(poll, 2000)
    }
    timer = setTimeout(poll, 1000)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [receipt?.id, receipt?.status, receipt?.filledQuantity, receipt?.cancelRequestedAt])

  const submit = async () => {
    if (submitting.current) return
    if (!request.current && (!draft || !context)) return
    submitting.current = true
    setBusy(true)
    setError(null)
    if (!request.current) {
      request.current = { portfolioId: context.portfolio.id, ticker: symbol, direction: draft.side, quantity: draft.quantity, price: context.observation.price, requestId: crypto.randomUUID() }
      saveRecovery(recoveryKey, request.current)
    }
    try {
      const recorded = await post('/executions', request.current)
      if (!mounted.current) return
      setReceipt(recorded)
      setUncertain(false)
      saveRecovery(recoveryKey, null)
      notify(callbacks.current.onRecorded, recorded)
    } catch (e) {
      if (!mounted.current) return
      const definitive = !uncertain && e.status >= 400 && e.status < 500
      setUncertain(!definitive)
      if (definitive) { request.current = null; saveRecovery(recoveryKey, null); setDraft(null) }
      setError(e.serverMessage || 'The outcome is unknown. Retry this same request to recover its recorded status.')
    } finally {
      submitting.current = false
      if (mounted.current) setBusy(false)
    }
  }
  const cancel = async () => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    try {
      const next = await post(`/executions/${encodeURIComponent(receipt.id)}/cancel`)
      if (mounted.current) { setReceipt(next); notify(callbacks.current.onStatusChange, next) }
    } catch (e) { if (mounted.current) setError(e.serverMessage || 'Cancellation could not be confirmed. Check recorded status.') }
    finally { submitting.current = false; if (mounted.current) setBusy(false) }
  }
  const ready = context?.portfolio?.environment === 'internal_sim' && context?.portfolio?.status === 'active' && context?.observation && Number.isFinite(context.availableCash)
  return <article className={`card card-pad-sm paper-order-ticket ${className}`} aria-label={`Paper order for ${symbol}`}>
    <div className="panel-header"><h3 className="panel-title">Paper transaction · {symbol}</h3>{onClose && <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>}</div>
    {name && <p>{name}</p>}
    <p>Internal simulation · no real money</p>
    {context && <p>{context.portfolio.name} · {context.portfolio.id}</p>}
    {context?.observation && <p>Session close: ${context.observation.price.toFixed(2)} · {context.observation.session}. Reservation estimate only. Fills use a future eligible opening and are confirmed after verified daily data arrives.</p>}
    {loading && <p role="status">Loading paper account…</p>}
    {error && <p role="alert">{error}</p>}
    {receipt ? <section aria-label="Recorded transaction" aria-live="polite">
      <h4>Recorded: {receipt.status.replaceAll('_', ' ')}</h4>
      <p>{receipt.direction} {receipt.quantity} {receipt.ticker} · {receipt.id}</p>
      {receipt.status === 'queued' && <p>Pending for an eligible session and verified daily data. No fill has been recorded.</p>}
      {Number(receipt.filledQuantity) > 0 && <p>Filled {receipt.filledQuantity} shares at ${Number(receipt.filledPrice).toFixed(2)}</p>}
      {receipt.cancelReason && <p>{receipt.cancelReason}</p>}
      {receipt.cancelRequestedAt && receipt.status !== 'cancelled' && <p>Cancellation requested; awaiting recorded outcome.</p>}
      {!TERMINAL.has(receipt.status) && <button type="button" className="btn btn-ghost" disabled={busy || Boolean(receipt.cancelRequestedAt)} onClick={cancel}>Request cancellation</button>}
      {TERMINAL.has(receipt.status) && <button type="button" className="btn btn-primary" onClick={() => { setReceipt(null); setDraft(null); request.current = null; load() }}>New transaction</button>}
    </section> : uncertain ? <section>
      <p>A submission needs recovery. Retry uses the same request ID and cannot create a duplicate.</p>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Recovering…' : 'Recover recorded order'}</button>
    </section> : !loading && !ready ? <section>
      <p role="alert">{context?.priceError || (context ? 'This paper account is not active.' : 'Paper account unavailable.')}</p>
      <button type="button" className="btn btn-ghost" onClick={load}>Refresh account</button>
    </section> : !loading && draft ? <section aria-label="Order preview">
      <h4>Review simulated {draft.side}</h4>
      <p>{draft.quantity} {symbol} · estimated value ${(draft.quantity * context.observation.price).toFixed(2)}</p>
      <p>Available cash: ${context.availableCash.toFixed(2)} · Sellable manual shares: {context.sellableShares}</p>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? 'Recording…' : 'Confirm simulated transaction'}</button>
      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDraft(null)}>Edit</button>
    </section> : !loading && ready && <>
      <OrderTicket selectedStock={{ symbol, name, price: context.observation.price }} bankBalance={context.availableCash} currentShares={context.sellableShares} initialSide={initialSide} initialMode={initialMode} supportedModes={context.supportedModes} onSubmit={setDraft} />
      <button type="button" className="btn btn-ghost" onClick={load}>Refresh account</button>
    </>}
  </article>
}
