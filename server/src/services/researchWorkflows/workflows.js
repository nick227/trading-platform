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
 *   peers:     other agents' open theses (skeptic)
 */
export const WORKFLOWS = Object.freeze({
  evelyn: {
    id: 'trend_confirmation',
    days: ['mon', 'thu'],
    evidence: (u, s) => ({
      knowledge: [{ category: 'directional_hypothesis' }],
      regime: ['SPY', 'QQQ', ...rotate(u.filter(x => !['SPY', 'QQQ'].includes(x)), s, 2, 'evelyn')],
      context: ['SPY']
    }),
    steps: [
      'Check whether the index trend (SPY, QQQ) is confirmed: regime, how long it has held, and the recent regime history.',
      'Compare with what the engine has tested about trend and momentum ideas, and say plainly what that evidence does and does not support.',
      'Keep one core-allocation thesis current: target exposure, the evidence for it, and the specific break that would lower it.',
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
      context: ['SPY']
    }),
    steps: [
      'Name the current macro regime from the regime and market-state evidence (VIX level, VIX/VIX3M term ratio, SPY realized volatility, trend states of equities, bonds and gold).',
      'List the specific signals that would change the regime call.',
      'Track upcoming macro releases (CPI, jobs, FOMC) as watch items; their dates are your estimates and are labeled estimated.',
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
      context: rotate(u, s, 1, 'julian-ctx')
    }),
    steps: [
      'Turn each momentum or catalyst idea into a forward test: a dated question with what result would count as confirmation and what as failure.',
      'Before proposing any idea, check the engine registry: if a similar hypothesis was already tested and rejected, cite it and either drop the idea or say what is different.',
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
      filings: rotate(u, s, 2, 'claire')
    }),
    steps: [
      'For each company in focus, write down in advance the entry level you would accept, anchored to the engine\'s 21-session 80% range (for example near its lower bound), and why.',
      'Use the historical base rates to state how often similar situations moved meaningfully; do not claim direction the engine has not validated.',
      'Note new filings and open a question when one could change your view of the business; you have filing dates and types, not their contents.'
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
      context: rotate(u, s, 2, 'adrian-ctx')
    }),
    steps: [
      'For high-beta names in focus, describe the trend (regime) and the size of normal moves (5- and 21-session ranges).',
      'Every growth thesis must state its exit before entry: the range bound or regime break that ends it.',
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
      filings: rotate(u, s, 3, 'maya')
    }),
    steps: [
      'Keep a forward calendar: each company in focus needs an upcoming earnings watch item. Dates are your estimates from the company\'s usual reporting pattern and are always labeled estimated.',
      'Before each event, write the expectation in measurable terms relative to the engine\'s range (for example: the 5-session move stays inside the 80% range) and the planned response.',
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
      regime: rotate(u, s, 2, 'marcus')
    }),
    steps: [
      'Read the other agents\' open theses and pick the one or two weakest: thin evidence, missing invalidation, or a claim the engine registry already rejected.',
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
      context: rotate(u, s, 2, 'eleanor')
    }),
    steps: [
      'List the new filings for companies in focus (type and date). You see filing metadata, not the text: say what each filing could reveal and open a question about it.',
      'Keep one ownership thesis per company: why the business is worth owning and which filing result would break that case.',
      'Use base rates and ranges only for context on how much prices usually move, never as a reason to own a business.'
    ],
    finding: 'Publish which new filing matters for an ownership thesis and the specific question it raises.',
    must: 'Do not claim knowledge of filing contents; questions about filings must say what would be checked.'
  }
})

export function workflowFor(handle) {
  return WORKFLOWS[String(handle ?? '').toLowerCase()] ?? null
}
