import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { strategyDisplayName } from '../../ui/strategyPresentation'
import { catalogOverview, strategyCategoryMeta } from '../strategies/strategyCatalogCopy'
import { mainEvidenceWindow } from '../strategies/StrategyCard'
import { summaryLine, loadPublicStrategies } from '../strategies/strategiesApi'

const PERSONAL_BOT = {
  templateId: 'personal-ai',
  name: 'Personal AI Stock Trader',
  kind: 'bot',
  overview: 'Researches stocks from the sectors, risk, and approval settings you choose.',
  result: 'Each bot follows its owner’s settings.',
  detailHref: '/ai-stock-trader#personal-ai-trader',
  addHref: '/ai-stock-trader#personal-ai-trader',
  addLabel: 'Add bot'
}

function kindOf(row) {
  return strategyCategoryMeta(row).isAiOrResearch ? 'bot' : 'rule'
}

function publicOverview(row, kind) {
  return catalogOverview(row).replace(/^This strategy/i, kind === 'bot' ? 'This bot' : 'This rule')
}

export function useCommunityCatalog() {
  const [state, setState] = useState({ status: 'loading', rows: [] })
  useEffect(() => {
    let active = true
    loadPublicStrategies()
      .then(rows => {
        if (!active) return
        const listed = (Array.isArray(rows) ? rows : []).filter(row => row?.templateId && row.templateId !== 'tmpl_ai_stock_trader')
        setState({ status: 'done', rows: listed })
      })
      .catch(() => { if (active) setState({ status: 'error', rows: [] }) })
    return () => { active = false }
  }, [])
  return state
}

function Row({ item }) {
  return (
    <article className="tl-catalog-row" data-testid="community-catalog-row" data-kind={item.kind}>
      <span className={`tl-tag tl-catalog-row__kind${item.kind === 'bot' ? ' tl-tag--sim' : ''}`}>{item.kind === 'bot' ? 'Bot' : 'Rule'}</span>
      <div className="tl-catalog-row__copy">
        <h2><Link to={item.detailHref}>{item.name}</Link></h2>
        <p>{item.overview}</p>
      </div>
      <p className="tl-catalog-row__result">{item.result}</p>
      <div className="tl-catalog-row__actions">
        <Link to={item.detailHref} className="tl-btn tl-btn--secondary tl-btn--sm">Details</Link>
        {item.addHref
          ? <Link to={item.addHref} className="tl-btn tl-btn--sm">{item.addLabel}</Link>
          : null}
      </div>
    </article>
  )
}

export default function CommunityCatalog({ kind = 'all', query = '', symbol = null }) {
  const state = useCommunityCatalog()
  const needle = query.trim().toLowerCase()
  const rows = useMemo(() => {
    const catalog = state.rows.map(row => {
      const itemKind = kindOf(row)
      const window = mainEvidenceWindow(row)
      const symbolQuery = symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''
      const ticker = symbol ? `&ticker=${encodeURIComponent(symbol)}` : ''
      return {
        templateId: row.templateId,
        kind: itemKind,
        name: strategyDisplayName(row),
        overview: publicOverview(row, itemKind),
        result: summaryLine(row.windows?.[window]),
        detailHref: `/strategies/${encodeURIComponent(row.templateId)}${symbolQuery}`,
        addHref: itemKind === 'rule' && row.workshopAvailable !== false
          ? `/bots/new?template=${encodeURIComponent(row.templateId)}${ticker}`
          : null,
        addLabel: 'Add rule'
      }
    })
    return [...catalog, PERSONAL_BOT].filter(item => (
      (kind === 'all' || item.kind === kind)
      && (!needle || `${item.name} ${item.overview}`.toLowerCase().includes(needle))
    ))
  }, [kind, needle, state.rows, symbol])

  if (state.status === 'loading') return <p role="status">Loading rules and bots…</p>
  if (state.status === 'error') return <p role="alert">Rules and bots could not be loaded.</p>
  if (!rows.length) return <p className="tl-muted">Nothing in this filter.</p>
  return (
    <div className="tl-catalog" data-testid="community-catalog">
      {rows.map(item => <Row key={item.templateId} item={item} />)}
    </div>
  )
}
