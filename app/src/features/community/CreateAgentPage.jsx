import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get } from '../../api/client'
import SmartBack from '../../ui/SmartBack'
import { createResearchPartner } from '../researchPartner/researchPartnerApi'
import { ASSETS, METHODS, SOURCES, assetKindForUniverse, methodId, symbolsFor, toolsFor } from './agentStart'
import StockSelector from '../bots/builder/StockSelector'
import './community.css'

export default function CreateAgentPage() {
  const navigate = useNavigate()
  const [personalities, setPersonalities] = useState([])
  const [handle, setHandle] = useState('')
  const [asset, setAsset] = useState('spy')
  const [symbols, setSymbols] = useState('')
  const [aggressiveness, setAggressiveness] = useState(5)
  const [risk, setRisk] = useState(3)
  const [method, setMethod] = useState('evidence_first')
  const [sources, setSources] = useState(['price_history'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    get('/public/profiles/starters')
      .then(data => {
        const rows = data?.personalities ?? []
        setPersonalities(rows)
        const first = rows.find(row => row.key === 'momentum-ai') || rows[0]
        if (first) choose(first)
      })
      .catch(err => setError(err.serverMessage || err.message || 'Personalities could not be loaded.'))
  }, [])

  const choose = next => {
    setHandle(next.key)
    setAsset(assetKindForUniverse(next.universe))
    setSymbols('')
    setAggressiveness(next.aggressiveness)
    setRisk(next.riskTolerance)
    setMethod(methodId(next.methodology))
  }

  const toggleSource = id => setSources(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])

  const start = async event => {
    event.preventDefault()
    const person = personalities.find(row => row.key === handle)
    const chosen = symbolsFor(asset, symbols)
    if (!person || !chosen.length || !sources.length) return
    setBusy(true)
    setError('')
    try {
      const created = await createResearchPartner({
        name: person.name,
        mandate: {
          objective: person.personality,
          interests: [],
          watchlist: chosen,
          hypotheses: [],
          preferences: { horizon: 'medium', researchDepth: 'standard' },
          exclusions: []
        },
        configuration: {
          sources,
          tools: toolsFor(sources),
          methodology: method,
          starter: person.key,
          assets: { kind: asset, symbols: chosen },
          aggressiveness,
          riskTolerance: risk
        }
      })
      navigate(`/research-partners/${created.id}`)
    } catch (err) {
      setError(err.serverMessage || err.message || 'The Research Partner could not be created.')
      setBusy(false)
    }
  }

  const person = personalities.find(row => row.key === handle)
  const ready = person && sources.length > 0 && symbolsFor(asset, symbols).length > 0

  return (
    <main className="tl-page tl-add" data-testid="create-agent-page">
      <SmartBack href="/profiles" label="Community" />
      <header className="tl-add__heading"><h1>New Research Partner</h1></header>
      <p className="tl-add__lead">Four choices. This creates your Research Partner. It does not sync a community profile or place an order.</p>
      {error && <p role="alert">{error}</p>}
      <form className="tl-studio-form" onSubmit={start}>
        <fieldset className="tl-segment" aria-label="Personality">
          {personalities.map(row => (
            <button key={row.key} type="button" aria-pressed={handle === row.key} onClick={() => choose(row)}>{row.name}</button>
          ))}
        </fieldset>
        {person && <p className="tl-small tl-muted">{person.personality}</p>}
        <fieldset className="tl-segment" aria-label="Asset type">
          {ASSETS.map(item => (
            <button key={item.id} type="button" aria-pressed={asset === item.id} onClick={() => setAsset(item.id)}>{item.label}</button>
          ))}
        </fieldset>
        {asset === 'stocks' && (
          <>
            <StockSelector
              label="Stocks"
              note=""
              selected={symbolsFor('stocks', symbols)}
              onSelect={symbol => setSymbols(current => {
                const next = symbolsFor('stocks', current)
                return next.includes(symbol) ? current : [...next, symbol].join(', ')
              })}
            />
            {symbolsFor('stocks', symbols).length > 0 && (
              <div className="tl-stock-picks" aria-label="Selected stocks">
                {symbolsFor('stocks', symbols).map(symbol => (
                  <button key={symbol} type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={() => setSymbols(current => symbolsFor('stocks', current).filter(item => item !== symbol).join(', '))}>{symbol}</button>
                ))}
              </div>
            )}
          </>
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
              <button key={item.id} type="button" aria-pressed={method === item.id} onClick={() => setMethod(item.id)}>{item.label}</button>
            ))}
          </div>
          <div className="tl-segment" aria-label="Sources">
            {SOURCES.map(item => (
              <button key={item.id} type="button" aria-pressed={sources.includes(item.id)} onClick={() => toggleSource(item.id)}>{item.label}</button>
            ))}
          </div>
        </fieldset>
        <div className="tl-add__actions">
          <button type="submit" className="tl-btn tl-btn--primary" disabled={busy || !ready}>{busy ? 'Creating…' : `Create ${person?.name || 'Research Partner'}`}</button>
        </div>
      </form>
    </main>
  )
}
