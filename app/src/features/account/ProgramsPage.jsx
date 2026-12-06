import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadMyBots } from '../bots/botsApi'
import { listResearchPartners } from '../researchPartner/researchPartnerApi'
import { useBotControls } from '../../ui/useBotControls'
import BotRow from '../../ui/BotRow'
import { ago } from '../../ui/format'

/** Owned agents and rule programs. Their fills stay on the paper account. */
export default function ProgramsPage() {
  const [state, setState] = useState({ status: 'loading', bots: [], agents: [], error: null })
  const load = useCallback(async () => {
    setState(current => ({ ...current, status: 'loading' }))
    const [botsResult, agentsResult] = await Promise.allSettled([loadMyBots(), listResearchPartners()])
    const mine = botsResult.status === 'fulfilled' ? botsResult.value : null
    setState({
      status: 'ready',
      bots: mine?.myBots ?? [],
      agents: agentsResult.status === 'fulfilled' && Array.isArray(agentsResult.value) ? agentsResult.value : [],
      error: mine ? mine.myBotsError : 'Your bots couldn’t be loaded.'
    })
  }, [])
  useEffect(() => { load() }, [load])
  const controls = useBotControls(fn => setState(current => ({ ...current, bots: fn(current.bots) })))
  const count = state.bots.length + state.agents.length

  return (
    <main className="tl-page" data-testid="programs-page">
      <header className="tl-portfolio-header">
        <h1>Bots{count > 0 && <span className="tl-count">{count}</span>}</h1>
        <span style={{ display: 'flex', gap: 8 }}>
          <Link to="/research-partners/new" className="tl-btn tl-btn--secondary tl-btn--sm">New Research Partner</Link>
          <Link to="/bots/new" className="tl-btn tl-btn--primary tl-btn--sm">Add bot</Link>
        </span>
      </header>
      <p className="tl-muted">Your bots and Research Partners. Their paper trades appear in Portfolio.</p>
      {state.status === 'loading' && <p role="status">Loading bots…</p>}
      {state.error && <div className="tl-notice tl-notice--error" role="alert">{state.error}</div>}
      {state.status === 'ready' && count === 0 && <p>No bots yet.</p>}
      {count > 0 && (
        <ul className="tl-list tl-machine-list">
          {state.agents.map(agent => (
            <li key={agent.id} data-testid="agent-program">
              <Link to={`/research-partners/${agent.id}`}>{agent.name}</Link>
              <span className="tl-small tl-muted"> Research Partner{agent.status ? ` · ${agent.status}` : ''}{agent.updatedAt ? ` · updated ${ago(agent.updatedAt)}` : ''}</span>
            </li>
          ))}
          {state.bots.map(bot => (
            <BotRow key={bot.id} bot={bot} busy={Boolean(controls.busy[bot.id])} error={controls.errors[bot.id]} onToggle={controls.toggle} from="profile" />
          ))}
        </ul>
      )}
    </main>
  )
}
