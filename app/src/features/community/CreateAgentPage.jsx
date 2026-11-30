import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import SmartBack from '../../ui/SmartBack'
import { syncPersonality } from './communityApi'
import './community.css'

const ASSETS = [
  { id: 'spy', label: 'S&P 500 — SPY' },
  { id: 'qqq', label: 'Nasdaq 100 — QQQ' },
  { id: 'stocks', label: 'Selected stocks' }
]

const SOURCES = [
  { id: 'prices', label: 'Prices' },
  { id: 'filings', label: 'Filings' },
  { id: 'research', label: 'Research notes' }
]

const METHODS = ['Evidence-first', 'Hypothesis-seeking', 'Contradiction-seeking']

function assetFor(universe) {
  if (universe === 'QQQ') return 'qqq'
  if (universe === 'SPY') return 'spy'
  return 'stocks'
}

export default function CreateAgentPage() {
  const [personalities, setPersonalities] = useState([])
  const [handle, setHandle] = useState('')
  const [asset, setAsset] = useState('spy')
  const [symbols, setSymbols] = useState('')
  const [aggressiveness, setAggressiveness] = useState(5)
  const [risk, setRisk] = useState(3)
  const [method, setMethod] = useState(METHODS[0])
  const [sources, setSources] = useState(['prices'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [started, setStarted] = useState(null)

  useEffect(() => {
    get('/public/profiles/starters')
      .then(data => {
        const rows = data?.personalities ?? []
        setPersonalities(rows)
        const first = rows.find(row => row.handle === 'momentum-ai') || rows[0]
        if (!first) return
        setHandle(first.handle)
        setAsset(assetFor(first.universe))
        setAggressiveness(first.aggressiveness)
        setRisk(first.riskTolerance)
        setMethod(first.methodology)
      })
      .catch(err => setError(err.serverMessage || err.message || 'Personalities could not be loaded.'))
  }, [])

  const choose = next => {
    setHandle(next.handle)
    setAsset(assetFor(next.universe))
    setAggressiveness(next.aggressiveness)
    setRisk(next.riskTolerance)
    setMethod(next.methodology)
  }

  const toggleSource = id => setSources(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])

  const start = async event => {
    event.preventDefault()
    const person = personalities.find(row => row.handle === handle)
    if (!person) return
    setBusy(true)
    setError('')
    try {
      await syncPersonality(person.handle, { aggressiveness, riskTolerance: risk })
      setStarted(person)
    } catch (err) {
      setError(err.serverMessage || err.message || 'The agent could not be started.')
    } finally {
      setBusy(false)
    }
  }

  const person = personalities.find(row => row.handle === handle)
  const assetLabel = asset === 'stocks' ? (symbols.trim() || 'Selected stocks') : ASSETS.find(item => item.id === asset)?.label

  return (
    <main className="tl-page tl-add" data-testid="create-agent-page">
      <SmartBack href="/profiles" label="Community" />
      <header className="tl-add__heading"><h1>New agent</h1></header>
      <p className="tl-add__lead">Four choices. Starting syncs the personality to your paper account. It does not place an order.</p>
      {error && <p role="alert">{error}</p>}
      {started ? (
        <section>
          <p>{started.name} is synced. Aggressiveness {aggressiveness}. Risk tolerance {risk}. Market {assetLabel}. Context {method}{sources.length ? ` · ${sources.join(', ')}` : ''}.</p>
          <p><Link to={`/u/${started.handle}`}>Open {started.name}</Link></p>
        </section>
      ) : (
        <form className="tl-studio-form" onSubmit={start}>
          <fieldset className="tl-segment" aria-label="Personality">
            {personalities.map(row => (
              <button key={row.handle} type="button" aria-pressed={handle === row.handle} onClick={() => choose(row)}>{row.name}</button>
            ))}
          </fieldset>
          {person && <p className="tl-small tl-muted">{person.personality}</p>}
          <fieldset className="tl-segment" aria-label="Asset type">
            {ASSETS.map(item => (
              <button key={item.id} type="button" aria-pressed={asset === item.id} onClick={() => setAsset(item.id)}>{item.label}</button>
            ))}
          </fieldset>
          {asset === 'stocks' && (
            <label className="tl-studio-field">Stocks
              <input value={symbols} onChange={event => setSymbols(event.target.value.toUpperCase())} placeholder="AAPL, MSFT" />
            </label>
          )}
          <label className="tl-studio-field">Aggressiveness {aggressiveness}
            <input type="range" min="1" max="9" value={aggressiveness} onChange={event => setAggressiveness(Number(event.target.value))} />
          </label>
          <label className="tl-studio-field">Risk tolerance {risk}
            <input type="range" min="1" max="9" value={risk} onChange={event => setRisk(Number(event.target.value))} />
          </label>
          <fieldset>
            <legend>Context pool</legend>
            <div className="tl-segment" aria-label="Method">
              {METHODS.map(item => (
                <button key={item} type="button" aria-pressed={method === item} onClick={() => setMethod(item)}>{item}</button>
              ))}
            </div>
            <div className="tl-segment" aria-label="Sources">
              {SOURCES.map(item => (
                <button key={item.id} type="button" aria-pressed={sources.includes(item.id)} onClick={() => toggleSource(item.id)}>{item.label}</button>
              ))}
            </div>
          </fieldset>
          <div className="tl-add__actions">
            <button type="submit" className="tl-btn tl-btn--primary" disabled={busy || !person || !sources.length}>{busy ? 'Starting…' : `Start ${person?.name || 'agent'}`}</button>
          </div>
        </form>
      )}
    </main>
  )
}
