/**
 * Eight research workflows, one per platform personality. They differ in what evidence they
 * gather, which open work they attend to, when they run, and what they must produce. All of
 * them read Alpha Engine only through the consolidated evidence gateway and write only to the
 * research ledger. None of them places, sizes or schedules trades.
 */
import { createHash } from 'node:crypto'

const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/** Deterministic rotation: which `count` symbols get attention this session. */
export function rotate(symbols, session, count, salt = '') {
  if (symbols.length <= count) return [...symbols]
  const start = parseInt(createHash('sha256').update(`${salt}:${session}`).digest('hex').slice(0, 8), 16) % symbols.length
  return Array.from({ length: count }, (_, i) => symbols[(start + i) % symbols.length])
}

export function weekday(session) {
  return DAY[new Date(`${session}T12:00:00Z`).getUTCDay()]
}

/**
 * Evidence requests:
 *   knowledge: registry filters (category/status) for findings and rejected hypotheses
 *   regime:    symbols whose dated regime + market state is read
 *   context:   symbols whose calibrated ranges + base rates are read
 *   filings:   symbols whose recent SEC filing metadata is read
 *   fundamentals: symbols whose company file is read (Alpha Engine's dossier: SEC figures, sector rank,
 *              recent behaviour, applicable studies), or the plain reported figures where there is none
 *   syntheses: Alpha Engine research-synthesis topics (its plain summary of everything it knows on one topic)
 *   contradictions: { tickers, sectors, kinds, limit } Alpha Engine results that disagree with each other
 *   analogs:   { mode: macro|ticker, symbol, horizon } historical analogs (what followed similar states)
 *   horizons:  symbols whose return distribution by holding period (one session to one year) is read
 *   macro:     { asset, horizon } returns by macro regime, with which differences survived testing
 *   peers:     other agents' open theses (skeptic)
 */
export const WORKFLOWS = Object.freeze({
  evelyn: {
    id: 'trend_confirmation',
    days: ['mon', 'thu'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'directional_hypothesis' }],
      regime: ['SPY', 'QQQ', ...rotate(u.filter(x => !['SPY', 'QQQ'].includes(x)), s, 2, 'evelyn')],
      context: ['SPY'],
      horizons: ['SPY', 'QQQ'],
      analogs: [{ mode: 'macro', symbol: 'SPY', horizon: 63 }],
      syntheses: ['Time Horizons'],
      contradictions: { tickers: ['SPY', 'QQQ'], kinds: ['horizon_divergence'], limit: 1 }
    }),
    steps: [
      'Check whether the index trend (SPY, QQQ) is confirmed: regime, how long it has held, and the recent regime history.',
      'Compare with what the engine has tested about trend and momentum ideas, and say plainly what that evidence does and does not support.',
      'Keep one core-allocation thesis current: target exposure, the evidence for it, and the specific break that would lower it.',
      'Size what a confirmed trend has historically delivered from the holding-period statistics (out to a year, where the sample allows), and check the quarter-ahead historical analogs: say plainly when they disagree with the trend.',
      'Read Alpha Engine\'s synthesis on time horizons and any contradiction about how indexes behave over months versus a year; a core-allocation thesis must be consistent with the horizon it claims.',
      'Raise or answer a question when a blue chip diverges from the index trend.'
    ],
    finding: 'Publish what the regime and registry evidence say about whether the index trend is confirmed, and what that means for core exposure.',
    must: 'Maintain exactly one open core-allocation thesis with invalidation conditions tied to regime evidence.'
  },
  victor: {
    id: 'macro_regime',
    days: ['mon', 'wed', 'fri'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'price_range' }],
      regime: ['SPY', 'TLT', 'GLD', ...rotate(u.filter(x => !['SPY', 'TLT', 'GLD'].includes(x)), s, 2, 'victor')],
      context: ['SPY'],
      macro: [{ asset: 'SPY', horizon: 21 }],
      analogs: [{ mode: 'macro', symbol: 'SPY', horizon: 21 }],
      syntheses: ['Macroeconomic Regimes'],
      contradictions: { tickers: ['SPY', 'TLT', 'GLD', 'QQQ'], kinds: ['regime_divergence'], limit: 2 }
    }),
    steps: [
      'Name the current macro regime from the regime and market-state evidence (VIX level, VIX/VIX3M term ratio, SPY realized volatility, trend states of equities, bonds and gold).',
      'List the specific signals that would change the regime call.',
      'Check the call against the macro regime tables and the historical analogs: say which regime differences survived testing and which did not, and never present an untested difference as an edge.',
      'Track upcoming macro releases (CPI, jobs, FOMC) as watch items; their dates are your estimates and are labeled estimated.',
      'Weigh Alpha Engine\'s macro-regimes synthesis and any regime contradiction before naming the regime: say which side of a contradiction applies today and why.',
      'Keep one regime thesis and one allocation thesis consistent with each other.'
    ],
    finding: 'Publish the regime call as a finding: the state, the measured signals behind it (cite them) and what would change it.',
    must: 'State the regime call and what would change it; do not rotate the allocation unless the regime evidence changed.'
  },
  julian: {
    id: 'forward_tests',
    days: ['mon', 'wed', 'fri'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'directional_hypothesis' }, { category: 'forward_strategy' }],
      regime: rotate(u, s, 3, 'julian'),
      context: rotate(u, s, 1, 'julian-ctx'),
      analogs: rotate(u, s, 1, 'julian-analog').map(symbol => ({ mode: 'ticker', symbol, horizon: 21 })),
      syntheses: ['Directional Signals'],
      contradictions: { tickers: u, kinds: ['methodological_disagreement'], limit: 1 }
    }),
    steps: [
      'Turn each momentum or catalyst idea into a forward test: a dated question with what result would count as confirmation and what as failure.',
      'Before proposing any idea, check the engine registry and Alpha Engine\'s synthesis on why short-term signals fail: if a similar hypothesis was already tested and rejected, cite it and either drop the idea or say what is different.',
      'Before setting a forward test\'s success threshold, check what followed the most similar past states (historical analogs), so the test does not count something that happens most of the time anyway.',
      'Resolve forward tests whose date has arrived using only the evidence provided, and publish a finding for each resolved test, including failures.',
      'When an idea differs from what the registry already rejected, commission it as an Alpha Engine laboratory experiment (pre-registered, screened without the holdout) instead of arguing for it: keep one experiment running when you have an untested idea.'
    ],
    finding: 'Publish which of your momentum or catalyst ideas the engine registry has already tested and rejected (cite each), and what you will forward-test instead.',
    must: 'Every new idea must be a question with a due date and explicit confirm/fail criteria; cite registry results when they apply.'
  },
  claire: {
    id: 'disciplined_entry',
    days: ['tue', 'fri'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'directional_hypothesis', status: 'unsupported' }],
      context: rotate(u, s, 2, 'claire'),
      filings: rotate(u, s, 2, 'claire'),
      fundamentals: rotate(u, s, 2, 'claire'),
      syntheses: ['Corporate Fundamentals']
    }),
    steps: [
      'For each company in focus, write down in advance the entry level you would accept, anchored to the engine\'s 21-session 80% range (for example near its lower bound), and why.',
      'Use the historical base rates to state how often similar situations moved meaningfully; do not claim direction the engine has not validated.',
      'Judge business quality from the company file: margins and growth, their trend over recent quarters, and where the company ranks among sector peers. Alpha Engine\'s fundamentals synthesis says what filing figures do and do not predict; respect it.',
      'Note new filings and open a question when one could change your view of the business; you have filing dates, types and the reported figures, not the filing text.'
    ],
    finding: 'Publish, for a company in focus with range evidence, the entry level you would accept and how it relates to the cited range.',
    must: 'Each company thesis must carry a written entry discipline tied to a cited range, and say what would invalidate the business case.'
  },
  adrian: {
    id: 'planned_exits',
    days: ['mon', 'tue', 'wed', 'thu', 'fri'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'price_range' }],
      regime: rotate(u, s, 2, 'adrian'),
      context: rotate(u, s, 2, 'adrian-ctx'),
      analogs: rotate(u, s, 1, 'adrian-ctx').map(symbol => ({ mode: 'ticker', symbol, horizon: 21 })),
      horizons: rotate(u, s, 1, 'adrian-ctx'),
      fundamentals: rotate(u, s, 1, 'adrian-ctx'),
      syntheses: ['Uncertainty & Volatility']
    }),
    steps: [
      'For high-beta names in focus, describe the trend (regime) and the size of normal moves (5- and 21-session ranges).',
      'Every growth thesis must state its exit before entry: the range bound or regime break that ends it.',
      'Before setting an exit, compare the normal move with what followed similar past setups for the same name (historical analogs) and with its longer holding-period ranges.',
      'Check the growth claim against the company file (is revenue growth real, and how does it rank among peers), and size exits with Alpha Engine\'s synthesis on how reliable price ranges are.',
      'Review open theses whose exit conditions are now met, and close them honestly.'
    ],
    finding: 'Publish, for a name in focus, the normal move size (cited range) and the exit level it implies.',
    must: 'No thesis without an exit condition taken from cited range or regime evidence.'
  },
  maya: {
    id: 'catalyst_calendar',
    days: ['mon', 'tue', 'wed', 'thu', 'fri'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'base_rates' }, { category: 'price_range' }],
      context: rotate(u, s, 3, 'maya'),
      filings: rotate(u, s, 3, 'maya'),
      fundamentals: rotate(u, s, 2, 'maya'),
      contradictions: { tickers: u, limit: 1 }
    }),
    steps: [
      'Keep a forward calendar: each company in focus needs an upcoming earnings watch item. Dates are your estimates from the company\'s usual reporting pattern and are always labeled estimated.',
      'Before each event, write the expectation in measurable terms relative to the engine\'s range (for example: the 5-session move stays inside the 80% range) and the planned response.',
      'When reported fundamentals are cited, an earnings expectation can also be about the number itself (revenue growth or operating margin against the recent quarters), with a fundamental check so Alpha Engine grades it from the next filing.',
      'After an event has occurred, review it: compare the frozen expectation with the evidence and grade it (yes, partly, no, unclear).'
    ],
    finding: 'Publish, for an upcoming report, the measurable pre-event expectation tied to the cited range, or grade an event that occurred.',
    must: 'Expectations must be measurable against cited range evidence and written before the event.'
  },
  marcus: {
    id: 'red_team',
    days: ['wed', 'fri'],
    evidence: (u, s) => ({
      knowledge: [{ status: 'unsupported' }, { category: 'closed_path' }],
      peers: true,
      regime: rotate(u, s, 2, 'marcus'),
      analogs: [{ mode: 'macro', symbol: 'SPY', horizon: 21 }],
      macro: [{ asset: 'SPY', horizon: 21 }],
      syntheses: ['Open Questions & Conflicts'],
      contradictions: { tickers: u, kinds: ['methodological_disagreement', 'horizon_divergence', 'regime_divergence', 'subgroup_divergence'], limit: 3 }
    }),
    steps: [
      'Read the other agents\' open theses and pick the one or two weakest: thin evidence, missing invalidation, or a claim the engine registry already rejected.',
      'Test regime and trend claims against what actually followed similar conditions (historical analogs) and against which macro regime differences survived testing.',
      'Use Alpha Engine\'s own documented contradictions: a peer thesis that relies on one side of a contradiction without addressing the other is a fair target.',
      'Challenge them with cited evidence: say exactly what is unsupported and what would make you withdraw the challenge.',
      'Publish a finding when a challenge shows a claim rests on a rejected or untested idea.'
    ],
    finding: 'Publish what your challenge shows: which peer claim rests on an idea the engine rejected or never tested.',
    must: 'Challenges must target a listed peer thesis by its id and cite at least one evidence item.'
  },
  eleanor: {
    id: 'filings_review',
    days: ['tue', 'thu'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'base_rates' }],
      filings: rotate(u, s, 3, 'eleanor'),
      fundamentals: rotate(u, s, 3, 'eleanor'),
      context: rotate(u, s, 2, 'eleanor'),
      syntheses: ['Corporate Fundamentals'],
      contradictions: { tickers: u, kinds: ['subgroup_divergence'], limit: 1 }
    }),
    steps: [
      'List the new filings for companies in focus (type and date). You see filing metadata and the figures Alpha Engine extracted from them (revenue, margins, EPS, balance sheet, sector rank), not the filing text.',
      'Read the business from those reported figures: is revenue growing, are margins holding, how does the company rank in its sector, and what in the next filing would break the ownership case. That expectation can carry a fundamental check so Alpha Engine grades it from the filing.',
      'Keep one ownership thesis per company: why the business is worth owning and which filing result would break that case.',
      'Use base rates and ranges only for context on how much prices usually move, never as a reason to own a business.'
    ],
    finding: 'Publish which new filing matters for an ownership thesis and the specific question it raises.',
    must: 'Cite reported figures by filing and date; do not claim knowledge of filing text beyond them. Questions about filings must say what would be checked.'
  }
})

export function workflowFor(handle) {
  return WORKFLOWS[String(handle ?? '').toLowerCase()] ?? null
}
