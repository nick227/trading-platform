import { useEffect, useRef, useState } from 'react'
import { PageHeader, FeedbackNote } from '../../shell/ShellPrimitives.jsx'
import { SymbolSearch } from '../../v2/components/SymbolSearch.jsx'
import { connectAlpacaKeys, listConnections, startConnectionOAuth, syncConnectionNow } from '../../api/shellClient.js'
import { getV2 } from '../../v2/api.js'
import { parseHoldingsCsv } from './onboardingUtils.js'

/** Connect a broker here (not in Settings) and show what it holds. */
function BrokerConnect({ onHoldings, setError }) {
  const [status, setStatus] = useState({ loading: true, alpaca: null, schwabEnabled: false, schwab: null })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ apiKey: '', apiSecret: '' })
  const [busy, setBusy] = useState(false)

  async function loadHoldings() {
    try {
      const p = await getV2('/v2/portfolio')
      onHoldings((p?.positions ?? []).map((x) => ({ symbol: x.symbol, qty: x.qty ?? null, avg: x.avgEntryPrice ?? null, source: 'broker' })))
    } catch { /* holdings are a bonus here */ }
  }

  async function refresh() {
    try {
      const res = await listConnections()
      const conns = res?.connections ?? []
      const alpaca = conns.find((c) => c.provider === 'alpaca' && c.status === 'active') ?? null
      const schwab = conns.find((c) => c.provider === 'schwab' && c.status === 'active') ?? null
      const schwabEnabled = Boolean((res?.providers ?? []).find((p) => p.id === 'schwab')?.enabled)
      setStatus({ loading: false, alpaca, schwab, schwabEnabled })
      if (alpaca || schwab) loadHoldings()
    } catch {
      setStatus((s) => ({ ...s, loading: false }))
    }
  }
  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function connect(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const res = await connectAlpacaKeys({ ...form, environment: 'alpaca_paper' })
      const id = res?.connectedId ?? null
      if (id) await syncConnectionNow(id).catch(() => {})
      setOpen(false); setForm({ apiKey: '', apiSecret: '' })
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function schwab() {
    setError(null)
    try {
      const res = await startConnectionOAuth('schwab', { returnTo: '/onboarding' })
      if (res?.authorizeUrl) window.location.assign(res.authorizeUrl)
    } catch (err) { setError(err.message) }
  }

  if (status.loading) return <div className="onboard-card cd-small cd-muted">Checking your broker connections…</div>
  const connected = status.alpaca || status.schwab
  return (
    <div className="onboard-card cd-stack-3">
      <div className="cd-row-between">
        <strong>Connect your broker</strong>
        {connected && <span className="cd-small">Connected: {[status.alpaca && 'Alpaca Paper', status.schwab && 'Charles Schwab'].filter(Boolean).join(', ')}</span>}
      </div>
      {!connected && <p className="cd-small cd-muted">See your current holdings and sync your trades. We only read from your account.</p>}
      {!open && (
        <div className="cd-row">
          {!status.alpaca && <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => setOpen(true)}>Connect Alpaca Paper</button>}
          {status.schwabEnabled && !status.schwab && <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={schwab}>Connect Charles Schwab</button>}
        </div>
      )}
      {open && (
        <form className="cd-stack-3" onSubmit={connect} aria-label="Connect Alpaca Paper">
          <label className="cd-stack-1"><span className="cd-small">API key</span>
            <input className="cd-input" autoComplete="off" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value.trim() })} required />
          </label>
          <label className="cd-stack-1"><span className="cd-small">Secret key</span>
            <input className="cd-input" type="password" autoComplete="off" value={form.apiSecret} onChange={(e) => setForm({ ...form, apiSecret: e.target.value.trim() })} required />
          </label>
          <div className="cd-row">
            <button type="submit" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
            <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  )
}

/** Import a holdings CSV (any export with a Symbol column; Quantity and Cost are read when present). */
function CsvImport({ onHoldings, setError }) {
  const ref = useRef(null)
  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    try {
      const rows = parseHoldingsCsv(await file.text())
      if (!rows.length) { setError('That file has no Symbol column we can read.'); return }
      // Keep only real, listed symbols.
      const checked = await Promise.all(rows.map(async (r) => {
        const hits = await getV2('/v2/symbols/search', { q: r.symbol }).catch(() => [])
        return hits.some((h) => h.symbol === r.symbol) ? r : null
      }))
      const good = checked.filter(Boolean)
      const bad = rows.length - good.length
      onHoldings(good.map((r) => ({ ...r, source: 'csv' })))
      if (bad) setError(`${bad} row${bad === 1 ? '' : 's'} skipped: not a listed US stock or ETF.`)
    } catch {
      setError('Could not read that file. Save it as CSV and try again.')
    }
  }
  return (
    <>
      <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => ref.current?.click()}>Import a CSV</button>
      <input ref={ref} type="file" accept=".csv,text/csv" hidden onChange={onFile} aria-label="Import holdings CSV" />
    </>
  )
}

export function StepStocks({ stocks, setStocks, maxOwn, busy, error, setError, onBack, onSubmit }) {
  const [holdings, setHoldings] = useState([])
  const mine = new Set(stocks.map((s) => s.symbol))
  const full = stocks.length >= maxOwn

  function add(row) {
    setError(null)
    if (mine.has(row.symbol)) return
    if (full) { setError(`You can add up to ${maxOwn} of your own stocks.`); return }
    setStocks([...stocks, { symbol: row.symbol, name: row.name ?? '' }])
  }
  function mergeHoldings(rows) {
    setHoldings((prev) => {
      const by = new Map(prev.map((h) => [h.symbol, h]))
      for (const r of rows) by.set(r.symbol, { ...by.get(r.symbol), ...r })
      return [...by.values()]
    })
  }

  return (
    <form className="cd-stack-6" onSubmit={onSubmit}>
      <PageHeader
        eyebrow="Step 3 of 3"
        title="Your stocks"
        description="We already watch the market's most active stocks and ETFs for you. Add the stocks you care about, or bring in what you hold. You can skip this."
        containerClassName="cd-stack-2"
      />

      <BrokerConnect onHoldings={mergeHoldings} setError={setError} />

      <div className="cd-stack-3">
        <div className="cd-row-between">
          <strong>Add stocks</strong>
          <CsvImport onHoldings={mergeHoldings} setError={setError} />
        </div>
        <SymbolSearch onPick={add} exclude={[...mine]} disabled={full} />
      </div>

      {holdings.length > 0 && (
        <div className="cd-stack-2">
          <strong>You hold</strong>
          <div className="stock-list">
            {holdings.map((h) => (
              <div key={h.symbol} className="stock-list-row">
                <strong className="tabular-nums">{h.symbol}</strong>
                <span className="stock-list-name tabular-nums">
                  {h.qty != null ? `${Number(h.qty).toLocaleString('en-US')} shares` : ''}
                  {h.avg != null ? ` at $${Number(h.avg).toFixed(2)}` : ''}
                </span>
                {mine.has(h.symbol)
                  ? <span className="cd-small cd-muted">Added</span>
                  : <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={full} onClick={() => add(h)}>Add</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {stocks.length > 0 && (
        <div className="cd-stack-2">
          <strong>Your stocks ({stocks.length} of {maxOwn})</strong>
          <div className="stock-list">
            {stocks.map((s) => (
              <div key={s.symbol} className="stock-list-row">
                <strong className="tabular-nums">{s.symbol}</strong>
                <span className="stock-list-name">{s.name}</span>
                <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Remove ${s.symbol}`}
                  onClick={() => setStocks(stocks.filter((x) => x.symbol !== s.symbol))}>Remove</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <FeedbackNote id="cd-stocks-error" tone="red" role="alert">{error}</FeedbackNote>

      <div className="cd-row-between">
        <button type="button" className="cd-btn cd-btn-secondary" onClick={onBack}>Back</button>
        <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>{busy ? 'Finishing…' : (stocks.length ? 'Finish' : 'Skip for now')}</button>
      </div>
    </form>
  )
}
