import { describeAction, describeGuards } from '../../ui/describeBot'
import { uniqueStatements } from '../../ui/contentPresentation'
import { listJoin, money, moneyWhole, plural, sessionDate, tone } from '../../ui/format'
import { explainActivity, historyNote, STATUS_LABEL } from '../platformBots/platformBotsApi'
import { pctText } from './strategiesApi'
import { STRATEGY_EXPLANATIONS, catalogOverview } from './strategyCatalogCopy'

const isPos = (n) => Number.isFinite(Number(n)) && Number(n) > 0

export const AUTOMATION_PURPOSES = Object.freeze({
  tmpl_ai_catalyst_momentum: 'Uses AI after each market close to review 10 major stocks and propose paper buys and sells.',
  tmpl_alpha_research: 'Buys and sells SPY automatically only when TradeLoom’s Alpha Engine spots a strong, verified signal.',
  tmpl_dca_accumulator: 'Invests $1,000 into SPY every 30 days automatically — no timing required.',
  tmpl_loss_guard: 'Buys $2,000 every 30 days and automatically sells if the price drops 10% below your cost.',
  tmpl_momentum_buy: 'Buys automatically whenever a stock rises above your target price.',
  tmpl_momentum_sell: 'Buys after a 5% rally and sells automatically on a 5% drop or 8% stop.',
  tmpl_spy_trend_filter: 'Buys SPY when the market is trending up and moves to cash when the trend turns down.',
})

function normalizeRules(rules) {
  if (Array.isArray(rules)) return rules
  return rules ? [rules] : []
}

function findRule(rules, type) {
  return rules.find((r) => r?.type === type && r.enabled !== false) ?? null
}

function cooldownHours(rule) {
  const c = rule?.config
  if (!c) return null
  if (isPos(c.cooldownHours)) return Number(c.cooldownHours)
  if (isPos(c.windowMs)) return Number(c.windowMs) / 3_600_000
  if (isPos(c.minutes)) return Number(c.minutes) / 60
  return null
}

export function isAiProgram(strategy) {
  const tags = Array.isArray(strategy?.tags) ? strategy.tags : []
  return Boolean(
    tags.includes('ai') ||
    strategy?.templateId === 'tmpl_ai_catalyst_momentum' ||
    strategy?.defaults?.botType === 'strategy_based'
  )
}

export function isResearchProgram(strategy) {
  const tags = Array.isArray(strategy?.tags) ? strategy.tags : []
  return Boolean(
    tags.includes('research') ||
    strategy?.templateId === 'tmpl_alpha_research' ||
    strategy?.definition?.config?.signalSource === 'alpha_research'
  )
}

export function linkedPersonalityPath(templateId) {
  if (templateId === 'tmpl_ai_catalyst_momentum') return '/u/julian'
  return null
}

export function programMeta(strategy) {
  const isAi = isAiProgram(strategy)
  const isResearch = isResearchProgram(strategy)
  const id = strategy?.templateId
  const hasAutomationCopy = Object.prototype.hasOwnProperty.call(AUTOMATION_PURPOSES, id)
  const hasCurated = Object.prototype.hasOwnProperty.call(STRATEGY_EXPLANATIONS, id)
  const published = String(strategy?.description || strategy?.design?.objective || '').trim()
  const purpose = hasAutomationCopy
    ? AUTOMATION_PURPOSES[id]
    : hasCurated || published
      ? catalogOverview(strategy)
      : 'A complete explanation of this strategy’s approach has not been published yet.'
  return {
    typeLabel: isAi ? 'AI strategy' : 'Rule strategy',
    author: 'TradeLoom',
    purpose,
    isAi,
    isResearch,
  }
}

export function resolvePublishedDefaults(strategy, bot) {
  const def = strategy?.definition ?? {}
  const cfg = def.config ?? {}
  const rules = normalizeRules(def.rules)
  const isAi = isAiProgram(strategy)

  const rawTickers = strategy?.defaults?.tickers?.length
    ? strategy.defaults.tickers
    : (cfg.tickers?.length ? cfg.tickers : (bot?.configuration?.symbols ?? []))
  const tickers = [...new Set(rawTickers.map((t) => String(t || '').trim().toUpperCase()).filter(Boolean))]

  const allocatedAmount = isPos(strategy?.defaults?.allocatedAmount)
    ? Number(strategy.defaults.allocatedAmount)
    : isPos(bot?.configuration?.capital)
      ? Number(bot.configuration.capital)
      : isPos(cfg.allocatedAmount)
        ? Number(cfg.allocatedAmount)
        : null

  const maxOrderNotional = isPos(strategy?.defaults?.maxOrderNotional)
    ? Number(strategy.defaults.maxOrderNotional)
    : isPos(cfg.maxOrderNotional)
      ? Number(cfg.maxOrderNotional)
      : isPos(bot?.configuration?.maxOrderNotional)
        ? Number(bot.configuration.maxOrderNotional)
        : null

  const cdHours = cooldownHours(findRule(rules, 'cooldown') ?? findRule(normalizeRules(bot?.configuration?.rules), 'cooldown'))
  const hasTrend = strategy?.templateId === 'tmpl_spy_trend_filter' || Boolean(findRule(rules, 'trend_filter'))

  let cadence = 'Regular market hours'
  let cadenceShort = 'Market hours'
  if (isAi) {
    cadence = 'Daily, after market close'
    cadenceShort = 'Daily after close'
  } else if (hasTrend) {
    cadence = 'Daily, at market close'
    cadenceShort = 'Daily at close'
  } else if (cdHours !== null && cdHours >= 720) {
    cadence = 'Every 30 days, regular market hours'
    cadenceShort = 'Every 30 days'
  } else if (cdHours !== null && cdHours >= 120) {
    cadence = 'Up to once a week, regular market hours'
    cadenceShort = 'Up to weekly'
  } else if (cdHours !== null && cdHours >= 24) {
    cadence = 'Daily, regular market hours'
    cadenceShort = 'Daily'
  } else if (cdHours !== null && cdHours === 1) {
    cadence = 'Up to hourly, regular market hours'
    cadenceShort = 'Up to hourly'
  } else if (strategy?.defaults?.evaluationCadence?.label && strategy?.defaults?.evaluationCadence?.detail) {
    cadence = `${strategy.defaults.evaluationCadence.label}, ${strategy.defaults.evaluationCadence.detail.toLowerCase()}`
    cadenceShort = strategy.defaults.evaluationCadence.label
  }

  return { tickers, allocatedAmount, maxOrderNotional, cadence, cadenceShort }
}

function describeSignalInput(rules, { isAi, isResearch }) {
  if (isAi) return 'AI analysis (price trends, volume, portfolio state)'
  if (isResearch) return 'Alpha Engine verified predictions'
  if (findRule(rules, 'trend_filter')) return 'SPY market trend regime'
  if (findRule(rules, 'price_threshold')) return 'Stock price vs trigger level'
  if (findRule(rules, 'price_change')) return 'Multi-session price movement'
  return 'Fixed calendar schedule'
}

function describeTradeActions(cfg, { isAi, isResearch }) {
  if (isAi || isResearch || (Array.isArray(cfg.exit?.rules) && cfg.exit.rules.length > 0)) {
    return 'Buys and sells shares held'
  }
  if (cfg.direction === 'sell') return 'Sells shares held'
  return 'Buys only (does not sell)'
}

export function buildProgramSettings(strategy, bot) {
  const def = strategy?.definition ?? {}
  const cfg = def.config ?? {}
  const rules = normalizeRules(def.rules)
  const isAi = isAiProgram(strategy)
  const isResearch = isResearchProgram(strategy)
  const defaults = resolvePublishedDefaults(strategy, bot)

  const evaluates = defaults.tickers.length === 0
    ? 'Chosen at setup'
    : defaults.tickers.length <= 10
      ? defaults.tickers.join(', ')
      : listJoin(defaults.tickers, 6)

  const items = [
    { key: 'evaluates', label: 'Evaluates', value: evaluates },
    { key: 'schedule', label: 'Schedule', value: defaults.cadence },
    { key: 'signal', label: 'Signal input', value: describeSignalInput(rules, { isAi, isResearch }) },
    { key: 'actions', label: 'Trade actions', value: describeTradeActions(cfg, { isAi, isResearch }) },
  ]

  if (defaults.allocatedAmount !== null) {
    items.push({ key: 'capital', label: 'Published default capital', value: moneyWhole(defaults.allocatedAmount) })
  }
  if (defaults.maxOrderNotional !== null) {
    items.push({ key: 'maxOrder', label: 'Maximum per order', value: moneyWhole(defaults.maxOrderNotional) })
  }

  items.push({
    key: 'mode',
    label: 'Mode',
    value: isAi || isResearch
      ? 'Paper simulation only'
      : strategy?.workshopAvailable
        ? 'Paper simulation · customizable'
        : 'Paper simulation',
  })

  return items
}

function summarizeExits(cfg) {
  const exitRules = Array.isArray(cfg.exit?.rules) ? cfg.exit.rules : []
  if (!exitRules.length) {
    return cfg.direction === 'sell'
      ? 'Sells shares held when its entry rule triggers.'
      : 'Does not sell automatically; shares remain held.'
  }
  const clauses = exitRules.map((e) => {
    if (e.type === 'stop_loss') return `the price falls ${e.config?.pct}% below average cost`
    if (e.type === 'take_profit') return `the price rises ${e.config?.pct}% above average cost`
    if (e.type === 'trend_filter') return `${e.config?.symbol ?? 'SPY'}’s trend turns down`
    if (e.type === 'price_change' && e.config?.operator === 'below') return `the price drops ${e.config?.pct}% over ${e.config?.sessions} sessions`
    return 'its exit condition triggers'
  })
  const rebuy = Number(cfg.entry?.rebuyBelowSalePct)
  const rebuyText = rebuy > 0 ? ` After selling, it waits for a ${rebuy}% pullback before buying again.` : ' Can buy again when entry conditions are met.'
  return `Sells shares held if ${clauses.join(' or ')}.${rebuyText}`
}

function summarizeSafeguards(defaults, rules, { isAi, isResearch }) {
  const parts = []
  if (defaults.maxOrderNotional !== null) parts.push(`capped at ${moneyWhole(defaults.maxOrderNotional)} per order`)
  const pos = findRule(rules, 'position_limit')?.config
  if (pos?.maxPositions === 1) parts.push('at most one open position')
  else if (isPos(pos?.maxShares)) parts.push(`up to ${pos.maxShares} shares${defaults.tickers.length > 1 ? ' per symbol' : ''}`)
  const loss = findRule(rules, 'daily_loss')?.config
  if (isPos(loss?.maxLoss)) parts.push(`stops for the day after a ${moneyWhole(loss.maxLoss)} realized loss`)
  else if (isPos(loss?.maxDailyLossPct)) parts.push(`stops for the day after a ${loss.maxDailyLossPct}% realized loss`)
  if (isAi || isResearch) parts.push('runs in paper simulation only')
  if (!parts.length) return 'Standard paper-trading risk checks apply before any simulated order is placed.'
  const joined = parts.join('; ')
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`
}

export function buildAutomationFlow(strategy, bot) {
  const def = strategy?.definition ?? {}
  const cfg = def.config ?? {}
  const rules = normalizeRules(def.rules)
  const isAi = isAiProgram(strategy)
  const isResearch = isResearchProgram(strategy)
  const defaults = resolvePublishedDefaults(strategy, bot)

  const tickerText = defaults.tickers.length === 0
    ? 'Your chosen stock'
    : defaults.tickers.length <= 4
      ? defaults.tickers.join(', ')
      : `${listJoin(defaults.tickers, 3)} (${defaults.tickers.length} stocks)`

  const watchesText = isAi
    ? `${tickerText} — reviewed daily after close using price trends, volume, and current holdings.`
    : isResearch
      ? `${tickerText} — checked during market hours for fresh, verified Alpha Engine signals.`
      : `${tickerText} — checked ${defaults.cadence.toLowerCase()} for ${describeSignalInput(rules, { isAi, isResearch }).toLowerCase()}.`

  let tradesText
  if (isAi) {
    tradesText = 'Proposes simulated buys or sells for the next session when momentum and risk checks align.'
  } else if (isResearch) {
    tradesText = 'Buys on verified BUY research meeting confidence, age, and drift limits; sells held shares on SELL research.'
  } else {
    const entry = describeAction({ config: { ...cfg, tickers: defaults.tickers }, rules }, { template: !defaults.tickers.length })
    const exit = summarizeExits(cfg)
    tradesText = `${entry} ${exit}`
  }

  const protectsText = summarizeSafeguards(defaults, rules, { isAi, isResearch })

  return [
    { key: 'watches', step: '01', label: 'Watches', text: watchesText },
    { key: 'trades', step: '02', label: 'Trades', text: tradesText },
    { key: 'protects', step: '03', label: 'Protects', text: protectsText },
  ]
}

export function buildHowItWorks(strategy, bot) {
  const def = strategy?.definition ?? {}
  const cfg = def.config ?? {}
  const rules = normalizeRules(def.rules)
  const isAi = isAiProgram(strategy)
  const isResearch = isResearchProgram(strategy)
  const defaults = resolvePublishedDefaults(strategy, bot)

  let steps
  if (isAi) {
    steps = [
      {
        key: 'evaluation',
        label: 'Evaluation',
        text: 'After each trading day closes, evaluates its watchlist using price trends, trading volume, and current holdings, then proposes simulated buys or sells for the next session.',
      },
      {
        key: 'safeguards',
        label: 'Safeguards',
        text: summarizeSafeguards(defaults, rules, { isAi, isResearch }),
      },
    ]
  } else if (isResearch) {
    steps = [
      {
        key: 'entry',
        label: 'Entry',
        text: 'Checks its watched stock during regular market hours and buys only when Alpha Engine has a current, verified BUY prediction that passes its confidence, freshness, and price-drift checks.',
      },
      {
        key: 'exit',
        label: 'Exit',
        text: 'Sells shares it holds when Alpha Engine publishes a verified SELL prediction.',
      },
      {
        key: 'safeguards',
        label: 'Safeguards',
        text: summarizeSafeguards(defaults, rules, { isAi, isResearch }),
      },
    ]
  } else {
    const entryText = describeAction(
      { config: { ...cfg, tickers: defaults.tickers }, rules },
      { template: !defaults.tickers.length }
    )
    steps = [
      { key: 'entry', label: 'Entry', text: entryText },
      { key: 'exit', label: 'Exit', text: summarizeExits(cfg) },
      { key: 'safeguards', label: 'Safeguards', text: summarizeSafeguards(defaults, rules, { isAi, isResearch }) },
    ]
  }

  const conditions = uniqueStatements(
    describeGuards({ config: cfg, rules }, { template: true })
  )
  if (def.parameters?.triggerPrice === 'close_before_window') {
    conditions.push('Historical trigger: the last closing price before the selected test period')
  }

  return { steps, conditions }
}

export function hasRecordedPaperTrades(bot) {
  if (!bot) return false
  return bot.historyState === 'limited' || bot.historyState === 'established' || Number(bot.transactionCount ?? 0) > 0
}

export function buildHeadlineMetrics(strategy, bot) {
  const defaults = resolvePublishedDefaults(strategy, bot)

  // Priority 1: Recorded paper simulation actually has trades
  if (hasRecordedPaperTrades(bot)) {
    const benchSym = bot.benchmark?.symbol ?? 'SPY'
    const benchText = bot.benchmark?.returnPct != null
      ? `vs ${pctText(bot.benchmark.returnPct)} ${benchSym}`
      : 'Recorded paper trading'
    return {
      sourceLabel: 'Recorded paper trading',
      items: [
        {
          key: 'return',
          label: 'Recorded return',
          value: pctText(bot.returnPct),
          detail: benchText,
          tone: tone(bot.returnPct),
        },
        {
          key: 'equity',
          label: 'Paper portfolio',
          value: money(bot.equity),
          detail: `${moneyWhole(bot.startingCapital)} start · ${plural(bot.transactionCount ?? 0, 'trade')}`,
        },
        {
          key: 'drawdown',
          label: 'Largest decline',
          value: `${Number(bot.maxDrawdownPct ?? 0).toFixed(2)}%`,
          detail: `${bot.openPositions ?? bot.positions?.length ?? 0} open positions`,
        },
        {
          key: 'schedule',
          label: 'Runs',
          value: defaults.cadenceShort,
          detail: defaults.tickers.length ? listJoin(defaults.tickers, 3) : 'Paper portfolio',
        },
      ],
    }
  }

  // Priority 2: Completed standardized historical backtest (5Y preferred, then 1Y)
  const bestWin = ['5Y', '1Y'].find((w) => strategy?.summary?.[w]?.status === 'ok')
  if (bestWin) {
    const sum = strategy.summary[bestWin]
    const dd = sum.medianDrawdownPct ?? sum.worstDrawdownPct ?? null
    const ddDetail = sum.medianBuyAndHoldDrawdownPct != null
      ? `Buy & hold ${sum.medianBuyAndHoldDrawdownPct.toFixed(2)}% · smaller on ${sum.lowerDrawdownThanBuyAndHold}/${sum.symbolsTested}`
      : `Worst ${sum.worstDrawdownPct ? `${sum.worstDrawdownPct.toFixed(2)}%` : '—'}`
    return {
      sourceLabel: bestWin === '5Y' ? '5-year historical backtest' : '1-year historical backtest',
      items: [
        {
          key: 'return',
          label: 'Typical return',
          value: pctText(sum.medianReturnPct),
          detail: `vs ${pctText(sum.medianBuyAndHoldPct)} buy & hold (${sum.beatBuyAndHold}/${sum.symbolsTested} beat)`,
          tone: tone(sum.medianReturnPct),
        },
        {
          key: 'drawdown',
          label: 'Typical decline',
          value: dd != null ? `${Number(dd).toFixed(2)}%` : '—',
          detail: ddDetail,
        },
        {
          key: 'trades',
          label: 'Trades tested',
          value: String(sum.trades ?? 0),
          detail: `${plural(sum.symbolsTested, 'stock')}${sum.medianTimeInMarketPct != null ? ` · ${sum.medianTimeInMarketPct.toFixed(0)}% invested` : ''}`,
        },
        {
          key: 'live',
          label: 'Live paper bot',
          value: bot ? `${STATUS_LABEL[bot.status] ?? bot.status} · 0 trades` : 'Ready to automate',
          detail: bot
            ? `${moneyWhole(bot.startingCapital)} paper · ${defaults.tickers.length ? listJoin(defaults.tickers, 3) : '1 stock'}`
            : (defaults.allocatedAmount !== null ? `${moneyWhole(defaults.allocatedAmount)} default budget` : 'Customizable budget'),
        },
      ],
    }
  }

  // Priority 3: Neither recorded trades nor historical backtest yet
  const latest = bot?.activity?.[0] ? explainActivity(bot.activity[0]) : null
  return {
    sourceLabel: 'Paper automation snapshot',
    items: [
      {
        key: 'status',
        label: 'Status',
        value: bot ? (STATUS_LABEL[bot.status] ?? bot.status) : 'Paper simulation',
        detail: bot?.startSession ? `Watching since ${sessionDate(bot.startSession, { year: true })}` : 'Simulated account only',
      },
      {
        key: 'schedule',
        label: 'Schedule',
        value: defaults.cadenceShort,
        detail: defaults.tickers.length
          ? (defaults.tickers.length <= 3 ? defaults.tickers.join(', ') : `${defaults.tickers.length} stocks watched`)
          : 'Stock chosen at setup',
      },
      {
        key: 'budget',
        label: 'Default budget',
        value: defaults.allocatedAmount !== null ? moneyWhole(defaults.allocatedAmount) : 'Custom',
        detail: defaults.maxOrderNotional !== null ? `Up to ${moneyWhole(defaults.maxOrderNotional)} per order` : 'Configurable order size',
      },
      {
        key: 'trades',
        label: 'Recorded trades',
        value: bot ? String(bot.transactionCount ?? 0) : '0',
        detail: latest || 'Waiting for entry signal',
      },
    ],
  }
}

export function buildCompactSetup(strategy, bot) {
  const def = strategy?.definition ?? {}
  const cfg = def.config ?? {}
  const isAi = isAiProgram(strategy)
  const isResearch = isResearchProgram(strategy)
  const defaults = resolvePublishedDefaults(strategy, bot)

  const stock = defaults.tickers.length === 0
    ? { key: 'stock', label: 'Stock', value: 'You choose', detail: null }
    : defaults.tickers.length === 1
      ? { key: 'stock', label: 'Stock', value: defaults.tickers[0], detail: null }
      : defaults.tickers.length <= 3
        ? { key: 'stock', label: 'Stocks', value: defaults.tickers.join(', '), detail: null }
        : { key: 'stock', label: 'Stocks', value: `${defaults.tickers.length} US stocks`, detail: listJoin(defaults.tickers, 3) }

  const budget = defaults.allocatedAmount !== null
    ? {
        key: 'budget',
        label: 'Budget',
        value: moneyWhole(defaults.allocatedAmount),
        detail: defaults.maxOrderNotional !== null ? `Up to ${moneyWhole(defaults.maxOrderNotional)} / order` : null,
      }
    : defaults.maxOrderNotional !== null
      ? { key: 'budget', label: 'Max order', value: moneyWhole(defaults.maxOrderNotional), detail: null }
      : { key: 'budget', label: 'Budget', value: 'Custom', detail: null }

  const behavior = isAi || isResearch || (Array.isArray(cfg.exit?.rules) && cfg.exit.rules.length > 0)
    ? 'Buys & sells'
    : cfg.direction === 'sell'
      ? 'Sells only'
      : 'Buys only'

  return [
    stock,
    { key: 'runs', label: 'Runs', value: defaults.cadenceShort, detail: null },
    budget,
    { key: 'behavior', label: 'Behavior', value: behavior, detail: null },
  ]
}

export function liveStatusLine(bot) {
  if (!bot) return ''
  const statusText = bot.status === 'running'
    ? 'Paper bot running'
    : `Paper bot ${String(STATUS_LABEL[bot.status] ?? bot.status).toLowerCase()}`
  const syms = Array.isArray(bot.configuration?.symbols) ? bot.configuration.symbols : []
  const symsText = syms.length === 0
    ? 'market'
    : syms.length <= 3
      ? syms.join(', ')
      : `${syms.length} stocks`
  const since = bot.startSession ? ` since ${sessionDate(bot.startSession, { year: true })}` : ''
  const latest = bot.activity?.[0] ? explainActivity(bot.activity[0]) : null
  const reason = latest ? ` (${latest.charAt(0).toLowerCase()}${latest.slice(1)})` : ''
  return `${statusText} · Watching ${symsText}${since} · No trades yet${reason}.`
}

export function simulationContextNote(strategy, bot) {
  if (!bot) return ''
  const status = STATUS_LABEL[bot.status] ?? bot.status
  const symbols = Array.isArray(bot.configuration?.symbols) && bot.configuration.symbols.length
    ? bot.configuration.symbols
    : []
  const scopeParts = [`${moneyWhole(bot.startingCapital)} simulated portfolio`]
  if (symbols.length) {
    scopeParts.push(symbols.length <= 4 ? `watching ${symbols.join(', ')}` : `watching ${plural(symbols.length, 'symbol')}`)
  }
  const asOfText = bot.asOf ? ` Values marked as of the ${sessionDate(bot.asOf, { year: true })} close.` : ''
  const hasBacktest = Boolean(strategy?.version?.backtestable) ||
    Object.values(strategy?.summary ?? {}).some((w) => w?.status === 'ok')
  const defaultCap = resolvePublishedDefaults(strategy, bot).allocatedAmount
  const diffNote = hasBacktest && defaultCap !== null && Number(bot.startingCapital) !== 10_000
    ? ' Separate from the standardized $10,000 historical backtest.'
    : ''
  return `${status} · ${historyNote(bot)} · ${scopeParts.join(', ')}.${asOfText}${diffNote}`
}
