import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { strategyDisplayName } from '../../ui/strategyPresentation'
import { DASH, ago, listJoin, moneyWhole, plural, sessionDate } from '../../ui/format'
import { strategyCategoryMeta } from '../strategies/strategyCatalogCopy'
import { listPath, profilePath } from './paths'
import { isAnalystProfile } from './communityApi'
import { AnalystMark } from '../../ui/research/kit'

const RULE_MECHANISMS = Object.freeze({
  tmpl_momentum_buy: 'Price trigger buy',
  tmpl_dca_accumulator: 'Recurring fixed buy',
  tmpl_momentum_sell: 'Momentum + exit rule',
  tmpl_loss_guard: 'Recurring buy + 10% stop',
  tmpl_spy_trend_filter: 'Uptrend regime hold',
  tmpl_take_profit_rebuy: 'Take profit + rebuy'
})

const PERSONAL_AGENT_SYMBOLS = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'JPM', 'XOM', 'META']

const FREQUENCY_RANK = Object.freeze({
  'Market hours': 1,
  Hourly: 2,
  Daily: 3,
  Weekly: 4,
  'At most weekly': 4,
  Monthly: 5,
  'Every 30 days': 5,
  Scheduled: 6,
  'One-time': 7
})

const COLUMNS = [
  { id: 'name', label: 'Name', colClass: 'tl-community-col--name', numeric: false, value: row => row.name },
  { id: 'securities', label: 'Securities', colClass: 'tl-community-col--securities', numeric: false, value: row => row.securitiesSort },
  { id: 'amount', label: 'Amount', colClass: 'tl-community-col--amount', numeric: true, value: row => row.amountSort },
  { id: 'frequency', label: 'Frequency', colClass: 'tl-community-col--frequency', numeric: true, value: row => row.frequencySort },
  { id: 'trades', label: 'Trades', colClass: 'tl-community-col--trades', numeric: true, value: row => row.tradesSort },
  { id: 'lastActivity', label: 'Last activity', colClass: 'tl-community-col--activity', numeric: true, value: row => row.activitySort }
]

// Each content type gets its own shape: analysts are people to recognise, strategies are
// compared side by side, lists are read. Members keep the full comparison table.
const STRATEGY_COLUMNS = COLUMNS.filter(c => c.id !== 'lastActivity')

function frequencyRank(label) {
  return label ? (FREQUENCY_RANK[label] ?? 99) : null
}

function sortCommunityRows(rows, columns, sort) {
  const column = columns.find(col => col.id === sort.column)
  if (!column) return rows
  const dir = sort.direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const av = column.value ? column.value(a) : a[column.id]
    const bv = column.value ? column.value(b) : b[column.id]
    const aMissing = av == null || av === ''
    const bMissing = bv == null || bv === ''
    if (aMissing && !bMissing) return 1
    if (bMissing && !aMissing) return -1
    if (!aMissing && !bMissing) {
      const comparison = column.numeric ? Number(av) - Number(bv) : String(av).localeCompare(String(bv))
      if (comparison !== 0) return comparison * dir
    }
    const aAct = a.activitySort
    const bAct = b.activitySort
    if (aAct == null && bAct != null) return 1
    if (bAct == null && aAct != null) return -1
    if (aAct != null && bAct != null && aAct !== bAct) return bAct - aAct
    return a.name.localeCompare(b.name)
  })
}

function avatarMonogram(displayName, handle) {
  const source = String(displayName || handle || '').trim()
  const parts = source.split(/\s+/).slice(0, 2)
  return parts.map(part => part[0] || '').join('').toUpperCase() || '•'
}

function toTimestampMs(value) {
  if (!value) return null
  const text = String(value)
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T21:00:00Z` : text
  const ms = new Date(iso).getTime()
  return Number.isFinite(ms) ? ms : null
}

function formatActivityStamp(isoOrSession) {
  if (!isoOrSession) return DASH
  const text = String(isoOrSession)
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return sessionDate(text)
  return ago(text) || sessionDate(text) || DASH
}

function resolveProfileAmount(profile) {
  if (profile.simulatedCapital != null && Number.isFinite(Number(profile.simulatedCapital))) {
    const amount = Number(profile.simulatedCapital)
    return {
      primary: moneyWhole(amount),
      secondary: 'Simulated capital',
      sort: amount
    }
  }
  if (profile.defaultAllocation != null && Number.isFinite(Number(profile.defaultAllocation))) {
    const amount = Number(profile.defaultAllocation)
    return {
      primary: moneyWhole(amount),
      secondary: 'Default allocation',
      sort: amount
    }
  }
  return { primary: DASH, secondary: null, sort: null }
}

function resolveProfileSecurities(profile) {
  const symbols = Array.isArray(profile.symbols) ? profile.symbols : []
  if (symbols.length) {
    const open = profile.openPositions
    const secondary = open != null
      ? (open === 0 ? '0 open positions' : plural(open, 'open position'))
      : 'Configured universe'
    return {
      primary: listJoin(symbols, 3),
      secondary,
      sort: symbols.join(', ')
    }
  }
  if (profile.universeLabel) {
    return {
      primary: profile.universeLabel,
      secondary: 'Target universe',
      sort: profile.universeLabel
    }
  }
  return { primary: DASH, secondary: null, sort: '' }
}

function evaluationHeartbeatLabel(latestEvaluation) {
  if (!latestEvaluation) return 'Evaluation'
  if (latestEvaluation.reasonCode === 'cadence_not_due') return 'Checked · Weekly schedule'
  switch (latestEvaluation.outcome) {
    case 'blocked_by_risk': return 'Checked · Held by safety'
    case 'research_unavailable': return 'Checked · Research off'
    case 'provider_disabled': return 'Checked · AI paused'
    case 'budget_capped': return 'Checked · Budget cap'
    case 'skipped_stale_data': return 'Checked · Stale data'
    case 'no_qualified_signal':
    case 'no_signal':
      return 'Checked · No signal'
    case 'rule_not_met':
    case 'hold':
      return 'Checked · Watching'
    case 'paused':
      return 'Paused'
    default:
      return 'Evaluation'
  }
}

function resolveProfileActivity(profile) {
  if (profile.lastTransactionAt) {
    return {
      primary: formatActivityStamp(profile.lastTransactionAt),
      secondary: 'Paper fill',
      sort: toTimestampMs(profile.lastTransactionAt)
    }
  }
  const evalStamp = profile.latestEvaluation?.evaluatedAt || profile.lastEvaluationAt
  if (evalStamp) {
    return {
      primary: formatActivityStamp(evalStamp),
      secondary: evaluationHeartbeatLabel(profile.latestEvaluation),
      sort: toTimestampMs(evalStamp)
    }
  }
  const pubStamp = profile.latestResearch?.publishedAt || profile.latestResearch?.sessionDate
  if (pubStamp) {
    return {
      primary: formatActivityStamp(pubStamp),
      secondary: 'Published',
      sort: toTimestampMs(pubStamp)
    }
  }
  return { primary: DASH, secondary: 'No activity', sort: null }
}

function mapProfileRow(profile, isAgentTab) {
  const isPersonality = profile.profileKind === 'platform_personality'
  const isAi = isPersonality || profile.profileKind === 'agent'
  const sec = resolveProfileSecurities(profile)
  const amt = resolveProfileAmount(profile)
  const act = resolveProfileActivity(profile)
  const hasTrades = profile.hasRecordedSimulation && profile.transactionCount != null
  const tradeCount = hasTrades ? Number(profile.transactionCount) : null

  const subline = isAgentTab
    ? (profile.operatedBy?.handle ? `by @${profile.operatedBy.handle}` : `@${profile.handle}`)
    : `@${profile.handle}${profile.research?.mentalityLabel ? ` · ${profile.research.mentalityLabel}` : ''}${profile.broadcasting ? ' · Broadcasting' : ''}`

  const rc = profile.research?.counts
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  // Open research, most specific first; objectives alone when nothing else is open yet.
  const open = rc ? [rc.findings && plural(rc.findings, 'finding', 'findings'), rc.theses && plural(rc.theses, 'thesis', 'theses'), rc.questions && plural(rc.questions, 'question', 'questions'),
    rc.watching && plural(rc.watching, 'event', 'events'), rc.plans && plural(rc.plans, 'plan', 'plans')].filter(Boolean) : []
  const researchLine = isPersonality && rc
    ? (open.length ? open.join(' · ') : plural(rc.objectives, 'standing objective', 'standing objectives'))
    : null

  return {
    id: profile.id,
    kind: isPersonality ? 'personality' : isAgentTab ? 'agent' : 'person',
    researchLine,
    handle: profile.handle,
    method: profile.research?.methodologyName || null,
    isAi,
    avatarText: avatarMonogram(profile.displayName, profile.handle),
    name: profile.displayName,
    aiLabel: isPersonality ? 'AI' : null,
    subline,
    detailHref: profilePath(profile.handle),
    securitiesPrimary: sec.primary,
    securitiesSecondary: sec.secondary,
    securitiesSort: sec.sort,
    amountPrimary: amt.primary,
    amountSecondary: amt.secondary,
    amountSort: amt.sort,
    frequencyPrimary: profile.evaluationCadence?.label || DASH,
    frequencySecondary: profile.evaluationCadence?.detail || null,
    frequencySort: frequencyRank(profile.evaluationCadence?.label),
    tradesPrimary: hasTrades ? String(tradeCount) : DASH,
    tradesSecondary: hasTrades ? (tradeCount === 1 ? 'Paper fill' : 'Paper fills') : 'No public sim',
    tradesSort: tradeCount,
    activityPrimary: act.primary,
    activitySecondary: act.secondary,
    activitySort: act.sort,
    searchText: `${profile.displayName} ${profile.handle} ${profile.operatedBy?.handle || ''} ${(profile.symbols || []).join(' ')} ${profile.universeLabel || ''} ${profile.research?.methodologyName || ''} ${profile.research?.mentalityLabel || ''}`.toLowerCase()
  }
}

function mapPlatformAgentRow(strategy, bot, symbolQuery) {
  const name = strategyDisplayName(strategy)
  const tickers = strategy.defaults?.tickers?.length ? strategy.defaults.tickers : []
  const secPrimary = tickers.length ? listJoin(tickers, 3) : DASH
  const secSecondary = tickers.length ? plural(tickers.length, 'symbol') : null

  const simCap = bot?.startingCapital != null ? Number(bot.startingCapital) : null
  const defaultCap = strategy.defaults?.allocatedAmount != null ? Number(strategy.defaults.allocatedAmount) : null
  const amtValue = simCap ?? defaultCap
  const amtPrimary = amtValue != null ? moneyWhole(amtValue) : DASH
  const amtSecondary = simCap != null ? 'Simulated capital' : defaultCap != null ? 'Default allocation' : null

  const cadence = strategy.defaults?.evaluationCadence
  const freqPrimary = cadence?.label || 'Daily'
  const freqSecondary = cadence?.detail || 'Evaluated after close'

  const hasBot = Boolean(bot && bot.transactionCount != null)
  const tradeCount = hasBot ? Number(bot.transactionCount) : null

  const evalStamp = bot?.latestEvaluation?.evaluatedAt || bot?.lastEvaluationAt
  const actSource = bot?.lastTransactionAt
    ? { stamp: bot.lastTransactionAt, label: 'Paper fill' }
    : evalStamp
      ? { stamp: evalStamp, label: evaluationHeartbeatLabel(bot?.latestEvaluation) }
      : strategy.asOf
        ? { stamp: strategy.asOf, label: 'Evidence' }
        : { stamp: null, label: 'No activity' }

  return {
    id: strategy.templateId,
    kind: 'platform_agent',
    isAi: true,
    avatarText: avatarMonogram(name, strategy.templateId),
    name,
    aiLabel: null,
    subline: 'TradeLoom',
    detailHref: `/strategies/${encodeURIComponent(strategy.templateId)}${symbolQuery}`,
    securitiesPrimary: secPrimary,
    securitiesSecondary: secSecondary,
    securitiesSort: tickers.join(', '),
    amountPrimary: amtPrimary,
    amountSecondary: amtSecondary,
    amountSort: amtValue,
    frequencyPrimary: freqPrimary,
    frequencySecondary: freqSecondary,
    frequencySort: frequencyRank(freqPrimary),
    tradesPrimary: hasBot ? String(tradeCount) : DASH,
    tradesSecondary: hasBot ? (tradeCount === 1 ? 'Paper fill' : 'Paper fills') : 'No public sim',
    tradesSort: tradeCount,
    activityPrimary: formatActivityStamp(actSource.stamp),
    activitySecondary: actSource.label,
    activitySort: toTimestampMs(actSource.stamp),
    searchText: `${name} tradeloom ${tickers.join(' ')}`.toLowerCase()
  }
}

function personalAgentRow() {
  return {
    id: 'personal-ai',
    kind: 'platform_agent',
    isAi: true,
    avatarText: 'PA',
    name: 'Personal AI bot',
    aiLabel: null,
    subline: 'TradeLoom · Configurable',
    detailHref: '/analysts#personal-ai-trader',
    securitiesPrimary: listJoin(PERSONAL_AGENT_SYMBOLS, 3),
    securitiesSecondary: `${PERSONAL_AGENT_SYMBOLS.length} default symbols`,
    securitiesSort: PERSONAL_AGENT_SYMBOLS.join(', '),
    amountPrimary: moneyWhole(10000),
    amountSecondary: 'Default allocation',
    amountSort: 10000,
    frequencyPrimary: 'Daily',
    frequencySecondary: 'Evaluated after close',
    frequencySort: frequencyRank('Daily'),
    tradesPrimary: DASH,
    tradesSecondary: 'Per-user setup',
    tradesSort: null,
    activityPrimary: DASH,
    activitySecondary: 'Configurable',
    activitySort: null,
    searchText: `personal ai stock trader tradeloom ${PERSONAL_AGENT_SYMBOLS.join(' ')}`.toLowerCase()
  }
}

function mapRuleRow(strategy, bot, symbolQuery) {
  const name = strategyDisplayName(strategy)
  const tickers = strategy.defaults?.tickers?.length ? strategy.defaults.tickers : ['SPY']
  const maxOrder = strategy.defaults?.maxOrderNotional != null ? Number(strategy.defaults.maxOrderNotional) : null
  const alloc = strategy.defaults?.allocatedAmount != null ? Number(strategy.defaults.allocatedAmount) : null

  let amountPrimary = DASH
  let amountSecondary = null
  let amountSort = null
  if (maxOrder != null) {
    amountPrimary = moneyWhole(maxOrder)
    amountSecondary = alloc != null && alloc !== maxOrder
      ? `Order · ${moneyWhole(alloc)} cap`
      : 'Order amount'
    amountSort = maxOrder
  } else if (alloc != null) {
    amountPrimary = moneyWhole(alloc)
    amountSecondary = 'Default allocation'
    amountSort = alloc
  }

  const cadence = strategy.defaults?.evaluationCadence
  const hasBot = Boolean(bot && bot.transactionCount != null)
  const tradeCount = hasBot ? Number(bot.transactionCount) : null

  const evalStamp = bot?.latestEvaluation?.evaluatedAt || bot?.lastEvaluationAt
  const actSource = bot?.lastTransactionAt
    ? { stamp: bot.lastTransactionAt, label: 'Paper fill' }
    : evalStamp
      ? { stamp: evalStamp, label: evaluationHeartbeatLabel(bot?.latestEvaluation) }
      : strategy.asOf
        ? { stamp: strategy.asOf, label: 'Backtest as of' }
        : { stamp: null, label: 'No activity' }

  const mechanism = RULE_MECHANISMS[strategy.templateId] || strategyCategoryMeta(strategy).mode || 'Rule strategy'

  return {
    id: strategy.templateId,
    kind: 'rule',
    isAi: false,
    avatarText: avatarMonogram(name, strategy.templateId),
    name,
    aiLabel: null,
    subline: mechanism,
    detailHref: `/strategies/${encodeURIComponent(strategy.templateId)}${symbolQuery}`,
    securitiesPrimary: listJoin(tickers, 3),
    securitiesSecondary: 'Default · customizable',
    securitiesSort: tickers.join(', '),
    amountPrimary,
    amountSecondary,
    amountSort,
    frequencyPrimary: cadence?.label || 'Market hours',
    frequencySecondary: cadence?.detail || 'Evaluated intraday',
    frequencySort: frequencyRank(cadence?.label || 'Market hours'),
    tradesPrimary: hasBot ? String(tradeCount) : DASH,
    tradesSecondary: hasBot ? (tradeCount === 1 ? 'Paper fill' : 'Paper fills') : 'No public sim',
    tradesSort: tradeCount,
    activityPrimary: formatActivityStamp(actSource.stamp),
    activitySecondary: actSource.label,
    activitySort: toTimestampMs(actSource.stamp),
    searchText: `${name} ${mechanism} ${tickers.join(' ')}`.toLowerCase()
  }
}

function summarizeListLines(lines = []) {
  if (!lines.length) return 'No lines'
  let buys = 0
  let sells = 0
  for (const line of lines) {
    if (line.side === 'sell') sells += 1
    else buys += 1
  }
  if (buys > 0 && sells > 0) return `${buys} buy · ${sells} sell`
  if (sells > 0) return plural(sells, 'sell line')
  return plural(buys, 'buy line')
}

function mapListRow(list) {
  const lines = Array.isArray(list.lines) ? list.lines : []
  const tickers = [...new Set(lines.map(line => String(line.symbol || '').trim().toUpperCase()).filter(Boolean))]
  const total = Number(list.total)
  const hasTotal = Number.isFinite(total)
  const fills = Number(list.recordedFillCount ?? 0)

  const actSource = list.lastFilledAt || list.lastFilledSession
    ? { stamp: list.lastFilledAt || list.lastFilledSession, label: 'Paper fill' }
    : list.publishedAt
      ? { stamp: list.publishedAt, label: 'Published' }
      : { stamp: null, label: 'No activity' }

  const author = list.author || 'Member'
  const kindLabel = list.listLabel || 'Buy List'

  return {
    id: list.id,
    kind: 'list',
    isAi: false,
    avatarText: avatarMonogram(list.name, author),
    name: list.name,
    aiLabel: null,
    subline: `${author} · ${kindLabel}`,
    detailHref: listPath(list),
    securitiesPrimary: tickers.length ? listJoin(tickers, 3) : DASH,
    securitiesSecondary: summarizeListLines(lines),
    securitiesSort: tickers.join(', '),
    amountPrimary: hasTotal ? moneyWhole(total) : DASH,
    amountSecondary: hasTotal ? 'Proposed total' : null,
    amountSort: hasTotal ? total : null,
    frequencyPrimary: 'One-time',
    frequencySecondary: list.sourceKind === 'recorded_snapshot' ? 'Dated snapshot' : 'Proposal',
    frequencySort: frequencyRank('One-time'),
    tradesPrimary: String(fills),
    tradesSecondary: fills === 1 ? 'Paper fill' : 'Paper fills',
    tradesSort: fills,
    activityPrimary: formatActivityStamp(actSource.stamp),
    activitySecondary: actSource.label,
    activitySort: toTimestampMs(actSource.stamp),
    searchText: `${list.name} ${author} ${kindLabel} ${tickers.join(' ')} ${list.description || ''}`.toLowerCase()
  }
}

/** Analysts: a roster to recognise — portrait, method, open research, last activity. */
function AnalystRoster({ rows }) {
  return (
    <ul className="tl-community-roster" data-testid="community-catalog">
      {rows.map(item => (
        <li key={item.id} data-testid="community-catalog-row" data-kind={item.kind}>
          <Link to={item.detailHref} className="tl-community-roster__row">
            <AnalystMark handle={item.handle} name={item.name} size="lg" />
            <span className="tl-community-roster__id">
              <strong className="tl-community-name">{item.name}</strong>
              {item.method ? <span className="tl-community-secondary">{item.method}</span> : null}
              {item.researchLine ? <span className="tl-community-secondary tl-community-research" data-testid="community-research-line">{item.researchLine}</span> : null}
            </span>
            <span className="tl-community-roster__when">
              <span className="tl-community-primary">{item.activityPrimary}</span>
              {item.activitySecondary ? <span className="tl-community-secondary">{item.activitySecondary}</span> : null}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Lists: read like a reading list — the name, who made it, what is in it, what it adds up to. */
function ListShelf({ rows }) {
  return (
    <ul className="tl-community-roster tl-community-roster--lists" data-testid="community-catalog">
      {rows.map(item => (
        <li key={item.id} data-testid="community-catalog-row" data-kind={item.kind}>
          <Link to={item.detailHref} className="tl-community-roster__row">
            <span className="tl-community-roster__id">
              <strong className="tl-community-name">{item.name}</strong>
              <span className="tl-community-secondary">{item.subline}</span>
              <span className="tl-community-primary">{item.securitiesPrimary}{item.securitiesSecondary ? <span className="tl-community-secondary"> · {item.securitiesSecondary}</span> : null}</span>
            </span>
            <span className="tl-community-roster__when">
              <span className="tl-community-primary tl-num">{item.amountPrimary}</span>
              {item.amountSecondary ? <span className="tl-community-secondary">{item.amountSecondary}</span> : null}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function CommunityRow({ item, columns = COLUMNS }) {
  const navigate = useNavigate()

  const handleRowClick = event => {
    if (event.defaultPrevented) return
    if (event.target.closest('a, button')) return
    const selection = typeof window !== 'undefined' ? window.getSelection?.() : null
    if (selection && String(selection).trim()) return
    navigate(item.detailHref)
  }

  return (
    <tr
      className="tl-community-row"
      data-testid="community-catalog-row"
      data-kind={item.kind}
      onClick={handleRowClick}
    >
      <td>
        <div className="tl-community-identity">
          <span
            className={`tl-community-avatar${item.isAi ? ' tl-community-avatar--ai' : ''}`}
            aria-hidden="true"
          >
            {item.avatarText}
          </span>
          <div className="tl-community-identity__text">
            <div className="tl-community-title-line">
              <Link className="tl-community-name" to={item.detailHref}>{item.name}</Link>
              {item.aiLabel && (
                <span className="tl-community-ai-mark" data-testid="community-ai-mark">
                  {item.aiLabel}
                </span>
              )}
            </div>
            {item.subline && <span className="tl-community-secondary">{item.subline}</span>}
            {item.researchLine && (
              <span className="tl-community-secondary tl-community-research" data-testid="community-research-line">
                {item.researchLine}
              </span>
            )}
          </div>
        </div>
      </td>
      <td>
        <span className="tl-community-primary">{item.securitiesPrimary}</span>
        {item.securitiesSecondary && <span className="tl-community-secondary">{item.securitiesSecondary}</span>}
      </td>
      <td className="is-numeric">
        <span className="tl-community-primary">{item.amountPrimary}</span>
        {item.amountSecondary && <span className="tl-community-secondary">{item.amountSecondary}</span>}
      </td>
      <td>
        <span className="tl-community-primary">{item.frequencyPrimary}</span>
        {item.frequencySecondary && <span className="tl-community-secondary">{item.frequencySecondary}</span>}
      </td>
      <td className="is-numeric">
        <span className="tl-community-primary">{item.tradesPrimary}</span>
        {item.tradesSecondary && <span className="tl-community-secondary">{item.tradesSecondary}</span>}
      </td>
      {columns.some(c => c.id === 'lastActivity') && <td className="is-numeric">
        <span className="tl-community-primary">{item.activityPrimary}</span>
        {item.activitySecondary && <span className="tl-community-secondary">{item.activitySecondary}</span>}
      </td>}
    </tr>
  )
}

/** Each tab says what belongs there and, for members, how to add to it. */
function EmptyCatalog({ tab, filtered, signedIn }) {
  if (filtered) return <p className="tl-muted">Nothing matches this filter.</p>
  if (tab === 'members') {
    return <p className="tl-muted">No member profiles are public yet.{signedIn ? <> <Link to="/profile/public">Publish yours</Link>.</> : null}</p>
  }
  if (tab === 'lists') {
    return <p className="tl-muted">No lists have been published yet.{signedIn ? <> <Link to="/buy-lists/new">Publish one</Link>.</> : null}</p>
  }
  if (tab === 'strategies') return <p className="tl-muted">Strategies are unavailable right now.</p>
  return <p className="tl-muted">Analyst profiles are unavailable right now.</p>
}

export default function CommunityCatalog({
  tab = 'analysts',
  signedIn = false,
  query = '',
  symbol = null,
  followingOnly = false,
  profiles = [],
  strategies = [],
  platformBots = [],
  lists = [],
  followedIds = [],
  sort = { column: 'trades', direction: 'desc' },
  onSort
}) {
  const needle = query.trim().toLowerCase()
  const followed = useMemo(() => new Set(followedIds), [followedIds])
  const botsByTemplate = useMemo(
    () => new Map((platformBots ?? []).filter(b => b?.templateId).map(b => [b.templateId, b])),
    [platformBots]
  )
  const symbolQuery = symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''

  const rows = useMemo(() => {
    let items = []
    const isFollowed = p => !followingOnly || followed.has(p.id)
    if (tab === 'analysts') {
      items = (profiles ?? [])
        .filter(p => isAnalystProfile(p) && isFollowed(p))
        .map(p => mapProfileRow(p, false))
    } else if (tab === 'members') {
      // People, and the Research Partners they chose to publish.
      items = (profiles ?? [])
        .filter(p => (p.profileKind === 'member' || p.profileKind === 'agent') && isFollowed(p))
        .map(p => mapProfileRow(p, p.profileKind === 'agent'))
    } else if (tab === 'strategies') {
      const published = (strategies ?? []).filter(s => s?.templateId && s.templateId !== 'tmpl_ai_stock_trader')
      items = [
        ...published.filter(s => strategyCategoryMeta(s).isAiOrResearch)
          .map(s => mapPlatformAgentRow(s, botsByTemplate.get(s.templateId) ?? null, symbolQuery)),
        // The Personal AI bot sits with the published catalog, not in place of it.
        ...(published.length ? [personalAgentRow()] : []),
        ...published.filter(s => !strategyCategoryMeta(s).isAiOrResearch)
          .map(s => mapRuleRow(s, botsByTemplate.get(s.templateId) ?? null, symbolQuery))
      ]
    } else if (tab === 'lists') {
      items = (lists ?? []).map(mapListRow)
    }

    const filtered = needle ? items.filter(item => item.searchText.includes(needle)) : items
    // Analysts read most recent first; the other tabs follow the chosen sort.
    if (tab === 'analysts') return sortCommunityRows(filtered, COLUMNS, { column: 'lastActivity', direction: 'desc' })
    return sortCommunityRows(filtered, COLUMNS, sort)
  }, [botsByTemplate, followed, followingOnly, lists, needle, profiles, sort, strategies, symbolQuery, tab])

  if (!rows.length) {
    return <EmptyCatalog tab={tab} filtered={Boolean(needle || followingOnly)} signedIn={signedIn} />
  }

  if (tab === 'analysts') return <AnalystRoster rows={rows} />
  if (tab === 'lists') return <ListShelf rows={rows} />
  const columns = tab === 'strategies' ? STRATEGY_COLUMNS : COLUMNS

  return (
    <div className="tl-community-table-wrap">
      <table className={`tl-community-table tl-community-table--${tab}`} data-testid="community-catalog">
        <colgroup>
          {columns.map(column => <col key={column.id} className={column.colClass} />)}
        </colgroup>
        <thead>
          <tr>
            {columns.map(column => (
              <th
                key={column.id}
                scope="col"
                className={column.numeric ? 'is-numeric' : undefined}
                aria-sort={sort.column === column.id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
              >
                <button
                  type="button"
                  onClick={() => onSort?.(column.id)}
                  aria-label={`Sort by ${column.label}`}
                >
                  {column.label}
                  <span aria-hidden="true" className="tl-community-sort-mark">
                    {sort.column === column.id ? (sort.direction === 'asc' ? '↑' : '↓') : '↕'}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(item => <CommunityRow key={`${item.kind}-${item.id}`} item={item} columns={columns} />)}
        </tbody>
      </table>
    </div>
  )
}
