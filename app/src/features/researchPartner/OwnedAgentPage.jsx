import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import SmartBack from '../../ui/SmartBack'
import { ASSETS, METHODS, SOURCES, assetLabel, symbolsFor, toolsFor } from '../community/agentStart'
import { createResearchSession, getResearchPartner, listResearchActivity, listResearchSessions, reviseAgentConfiguration } from './researchPartnerApi'

const SIMULATED = new Set(['strategy', 'strategy_approved', 'backtest', 'paper_activation', 'paper_cycle'])

export default function OwnedAgentPage() {
  const { id } = useParams()
  const [partner, setPartner] = useState(null)
  const [sessions, setSessions] = useState([])
  const [activity, setActivity] = useState([])
  const [form, setForm] = useState(null)
  const [question, setQuestion] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Latest load wins: an answer for a previous partner (or an older reload) never seeds the form.
  const loadSeq = useRef(0)
  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    const [next, history, feed] = await Promise.all([
      getResearchPartner(id), listResearchSessions(id), listResearchActivity(id)
    ])
    if (seq !== loadSeq.current) return
    const content = next.configuration?.content || {}
    setPartner(next)
    setSessions(Array.isArray(history) ? history : [])
    setActivity(Array.isArray(feed) ? feed.filter(item => SIMULATED.has(item.kind)) : [])
    setForm({
      asset: content.assets?.kind || 'spy',
      symbols: content.assets?.kind === 'stocks' ? (content.assets.symbols || []).join(', ') : '',
      aggressiveness: content.aggressiveness ?? 5,
      risk: content.riskTolerance ?? 3,
      method: content.methodology || 'evidence_first',
      sources: content.sources || ['price_history']
    })
  }, [id])

  useEffect(() => { load().catch(err => setError(err.serverMessage || err.message || 'This Research Partner could not be loaded.')) }, [load])

  const save = async event => {
    event.preventDefault()
    const chosen = symbolsFor(form.asset, form.symbols)
    if (!chosen.length || !form.sources.length) return
    setBusy(true)
    setError('')
    try {
      const content = partner.configuration.content
      const configuration = {
        sources: form.sources,
        tools: toolsFor(form.sources),
        methodology: form.method,
        starter: content.starter,
        assets: { kind: form.asset, symbols: chosen },
        aggressiveness: form.aggressiveness,
        riskTolerance: form.risk
      }
      if (form.method === content.methodology) configuration.personality = content.personality
      await reviseAgentConfiguration(partner.id, {
        expectedVersion: partner.configuration.version,
        configuration
      })
      await load()
    } catch (err) {
      setError(err.serverMessage || err.message || 'The configuration could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const ask = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const session = await createResearchSession(partner.id, question)
      setSessions(current => [session, ...current])
      setQuestion('')
    } catch (err) {
      setError(err.serverMessage || err.message || 'The message could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const content = partner?.configuration?.content
  const simulated = activity

  return (
    <main className="tl-page" data-testid="owned-agent-page">
      <SmartBack href="/profile/bots" label="Bots" />
      {error && <p role="alert">{error}</p>}
      {!partner && !error && <p role="status">Loading Research Partner…</p>}
      {partner && content && form && <>
        <header className="tl-add__heading"><h1>{partner.name}</h1></header>
        <p className="tl-add__lead">Configuration v{partner.configuration.version}. Paper only.</p>
        <section aria-labelledby="agent-configuration-title">
          <h2 id="agent-configuration-title">Configuration</h2>
          {content.starter ? (
            <p>Saved: {assetLabel(content.assets)}. Aggressiveness {content.aggressiveness}. Risk tolerance {content.riskTolerance}. {METHODS.find(item => item.id === content.methodology)?.label}. {(content.sources || []).map(sourceId => SOURCES.find(item => item.id === sourceId)?.label || sourceId).join(', ')}.</p>
          ) : <p>{METHODS.find(item => item.id === content.methodology)?.label}. {(content.sources || []).join(', ')}.</p>}
          {content.starter && (<form className="tl-studio-form" onSubmit={save}>
            <fieldset className="tl-segment" aria-label="Asset type">
              {ASSETS.map(item => (
                <button key={item.id} type="button" aria-pressed={form.asset === item.id} onClick={() => setForm(current => ({ ...current, asset: item.id }))}>{item.label}</button>
              ))}
            </fieldset>
            {form.asset === 'stocks' && (
              <label className="tl-studio-field">Stocks
                <input value={form.symbols} onChange={event => setForm(current => ({ ...current, symbols: event.target.value.toUpperCase() }))} />
              </label>
            )}
            <label className="tl-studio-field">Aggressiveness {form.aggressiveness}
              <input type="range" min="1" max="9" value={form.aggressiveness} onChange={event => setForm(current => ({ ...current, aggressiveness: Number(event.target.value) }))} />
            </label>
            <label className="tl-studio-field">Risk tolerance {form.risk}
              <input type="range" min="1" max="9" value={form.risk} onChange={event => setForm(current => ({ ...current, risk: Number(event.target.value) }))} />
            </label>
            <div className="tl-segment" aria-label="Method">
              {METHODS.map(item => (
                <button key={item.id} type="button" aria-pressed={form.method === item.id} onClick={() => setForm(current => ({ ...current, method: item.id }))}>{item.label}</button>
              ))}
            </div>
            <div className="tl-segment" aria-label="Sources">
              {SOURCES.map(item => (
                <button key={item.id} type="button" aria-pressed={form.sources.includes(item.id)} onClick={() => setForm(current => ({
                  ...current,
                  sources: current.sources.includes(item.id) ? current.sources.filter(id => id !== item.id) : [...current.sources, item.id]
                }))}>{item.label}</button>
              ))}
            </div>
            <button type="submit" className="tl-btn tl-btn--primary tl-btn--sm" disabled={busy}>Save configuration</button>
          </form>)}
        </section>
        <section aria-labelledby="agent-conversation-title">
          <h2 id="agent-conversation-title">Conversation</h2>
          <form className="tl-studio-form" onSubmit={ask}>
            <label className="tl-studio-field">Ask {partner.name}
              <textarea value={question} onChange={event => setQuestion(event.target.value)} rows={3} required />
            </label>
            <button type="submit" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busy || !question.trim()}>Save question</button>
          </form>
          {sessions.length === 0 ? <p className="tl-muted">No conversation yet.</p> : (
            <ul>{sessions.map(session => <li key={session.id}>{session.question}</li>)}</ul>
          )}
        </section>
        <section aria-labelledby="agent-activity-title">
          <h2 id="agent-activity-title">Simulated activity</h2>
          {simulated.length === 0 ? <p className="tl-muted">No simulated activity yet.</p> : (
            <ul>{simulated.map(item => <li key={item.id}>{item.title}{item.detail ? ` · ${item.detail}` : ''}</li>)}</ul>
          )}
        </section>
      </>}
    </main>
  )
}
