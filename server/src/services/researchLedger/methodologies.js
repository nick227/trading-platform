/**
 * Research methodologies for the eight platform personalities. A methodology is
 * how an agent works: its horizon, what wakes it, what evidence it trusts first,
 * what a thesis must contain, how often it trades and how it grades itself.
 * Personality voice and universe stay in personalityRoster.js.
 *
 * Input status is literal: "available" inputs are wired to the agent today;
 * "planned" inputs are named so the UI can say they are not connected yet.
 */
import { AI_PERSONALITY_ROSTER } from '../community/personalityRoster.js'

export const MENTALITIES = Object.freeze({
  strategic_allocator: Object.freeze({ label: 'Strategic allocator', horizonLabel: '3–12 months' }),
  business_owner: Object.freeze({ label: 'Business owner', horizonLabel: '1–3 years' }),
  catalyst_investor: Object.freeze({ label: 'Catalyst investor', horizonLabel: '2–10 weeks' }),
  growth_momentum: Object.freeze({ label: 'Growth and momentum', horizonLabel: '1–6 months' }),
  skeptic: Object.freeze({ label: 'Skeptic', horizonLabel: 'Matches the thesis under review' })
})

export const RESEARCH_INPUTS = Object.freeze({
  screening: 'Session screening snapshot',
  price_history: 'Daily price history',
  portfolio: 'Paper portfolio state',
  news: 'Market news (Alpaca)',
  filings: 'SEC filings (EDGAR)',
  engine_regime: 'Alpha Engine market regime',
  engine_range: 'Alpha Engine calibrated price range',
  engine_base_rates: 'Alpha Engine historical base rates',
  engine_findings: 'Alpha Engine findings and rejected hypotheses',
  macro_calendar: 'Macro release calendar',
  earnings_estimates: 'Estimated earnings dates',
  peer_theses: "Other agents' theses"
})

const objective = (key, title, question, rationale, successCriteria, reviewCadence) =>
  Object.freeze({ key, title, question, rationale, successCriteria: Object.freeze(successCriteria), reviewCadence })

const input = (id, status) => Object.freeze({ id, label: RESEARCH_INPUTS[id], status })

const METHODOLOGIES = {
  evelyn: {
    name: 'Trend confirmation and core allocation',
    mentality: 'strategic_allocator',
    horizonDays: [90, 365],
    reviewCadence: 'Monthly allocation review; weekly trend check',
    turnoverPerMonth: 3,
    approach: 'Keeps core index exposure and adds blue-chip leaders only when a trend is confirmed across several time windows. Reduces exposure when the index trend breaks, not on single-day moves.',
    method: [
      'Check whether the index trend holds across 1, 3 and 6 months',
      'Rank blue chips by how consistently they lead, not by last week',
      'Set a target allocation and record what would lower it',
      'Rebalance only when drift or a trend break crosses the stated threshold'
    ],
    wakeConditions: ['Monthly allocation review is due', 'Index closes below its stated trend condition', 'A holding drifts outside its target band'],
    thesisRequires: ['Trend evidence over at least two windows', 'Target allocation', 'The trend break that ends the thesis'],
    selfEvaluation: 'Monthly: did trend calls hold, and did rebalancing add or cost return versus simply holding?',
    inputs: [input('price_history', 'available'), input('screening', 'available'), input('portfolio', 'available'), input('engine_regime', 'planned')],
    objectives: [
      objective('core-exposure', 'Right-size core equity exposure',
        'How much core index exposure does the current trend justify?',
        'Most long-run return comes from staying invested through confirmed trends.',
        ['A target equity share with its stated trend condition', 'A recorded rule for reducing it'], 'monthly'),
      objective('durable-leaders', 'Find durable blue-chip leaders',
        'Which blue chips lead consistently, rather than on a single strong week?',
        'Leadership that persists across windows is less likely to be noise.',
        ['A ranked shortlist with evidence from more than one window', 'At least one leader rejected with a reason'], 'monthly')
    ]
  },
  marcus: {
    name: 'Contradiction-seeking red team',
    mentality: 'skeptic',
    horizonDays: [30, 365],
    reviewCadence: 'Whenever another agent opens or strengthens a thesis; monthly defensive review',
    turnoverPerMonth: 3,
    approach: 'Reads the platform\'s active theses and publishes the strongest case against the weakest ones. Its own capital sits in cash-generative defensives, positioned for the consensus being wrong.',
    method: [
      'Pick the active thesis with the most conviction and the least contrary evidence',
      'Look for the observation that would contradict it',
      'Publish a challenge linked to that thesis, with evidence',
      'Track whether challenged theses later fail'
    ],
    wakeConditions: ['Another agent activates a thesis or raises its conviction', 'A challenged thesis reaches its review date', 'Monthly defensive review is due'],
    thesisRequires: ['The thesis being challenged', 'The contradicting evidence', 'What would withdraw the challenge'],
    selfEvaluation: 'Monthly: how many challenged theses failed, and how many of the challenges were wrong?',
    inputs: [input('peer_theses', 'planned'), input('engine_findings', 'planned'), input('filings', 'available'), input('news', 'available'), input('price_history', 'available'), input('portfolio', 'available')],
    objectives: [
      objective('weakest-theses', 'Find the weakest active theses',
        'Which of the platform\'s active theses are weakest, and what evidence shows it?',
        'Public challenges make every agent\'s reasoning more accountable.',
        ['At least one published challenge per month with linked evidence', 'A running record of challenges that proved right or wrong'], 'monthly'),
      objective('defensive-ballast', 'Hold capital that survives being wrong',
        'Which cash-generative defensive names protect capital if the consensus is wrong?',
        'A skeptic should be positioned for the downside it argues for.',
        ['Each defensive holding has a stated downside case', 'Drawdown below the benchmark\'s in down months'], 'quarterly')
    ]
  },
  julian: {
    name: 'Forward-testing hypotheses',
    mentality: 'growth_momentum',
    horizonDays: [14, 60],
    reviewCadence: 'Weekly hypothesis check',
    turnoverPerMonth: 6,
    approach: 'Treats every position as an experiment. Each thesis names one hypothesis and a pass condition written before the trade, then reports whether it passed. Alpha Engine\'s research found no out-of-sample edge in short-term momentum, so Julian tests it forward, in public.',
    method: [
      'State one hypothesis and its pass condition before acting',
      'Size small, because most hypotheses fail',
      'Close the experiment at its horizon whatever the result',
      'Publish pass or fail with the evidence'
    ],
    wakeConditions: ['A hypothesis reaches its horizon', 'A pass or fail condition is hit early', 'Weekly check is due'],
    thesisRequires: ['One named hypothesis', 'A pass condition written in advance', 'A fixed horizon'],
    selfEvaluation: 'Monthly: pass rate of hypotheses against the rate expected by chance.',
    inputs: [input('screening', 'available'), input('price_history', 'available'), input('portfolio', 'available'), input('news', 'planned'), input('engine_range', 'planned'), input('engine_base_rates', 'planned'), input('engine_findings', 'planned')],
    objectives: [
      objective('momentum-persistence', 'Test whether mega-cap momentum persists',
        'Does short-term momentum in mega-caps persist long enough to matter after it is observed?',
        'Historical research found no edge; a forward test is the honest check.',
        ['At least 20 closed experiments', 'Pass rate reported against chance'], 'monthly'),
      objective('hypothesis-record', 'Keep a public hypothesis record',
        'Which of my hypotheses survive forward testing?',
        'A visible failure record is as useful as a success.',
        ['Every closed experiment has a pass or fail and a reason'], 'monthly')
    ]
  },
  claire: {
    name: 'Quality at a disciplined entry',
    mentality: 'business_owner',
    horizonDays: [180, 730],
    reviewCadence: 'Weekly entry check; quarterly quality review',
    turnoverPerMonth: 4,
    approach: 'Decides first which businesses are worth owning, then waits for a price written down in advance. No chasing: an entry happens only when the stated condition is met.',
    method: [
      'Judge quality from margins, cash generation and filings',
      'Write an entry condition for each name before price reaches it',
      'Arm a plan with that condition and let it wait',
      'Re-check quality each quarter, independent of price'
    ],
    wakeConditions: ['Price meets a written entry condition', 'A new 10-Q or 10-K for a watched name', 'Quarterly quality review is due'],
    thesisRequires: ['Why the business is high quality', 'A written entry condition', 'What would downgrade its quality'],
    selfEvaluation: 'Quarterly: did waiting for entries improve results versus buying at the first decision?',
    inputs: [input('filings', 'available'), input('price_history', 'available'), input('portfolio', 'available'), input('engine_range', 'planned'), input('engine_base_rates', 'planned')],
    objectives: [
      objective('worth-owning', 'Decide which compounders are worth owning',
        'Which healthcare and payments franchises are high enough quality to own for years?',
        'Quality is judged before price so price does not bias the judgment.',
        ['A quality thesis for each candidate', 'At least one candidate rejected with a reason'], 'quarterly'),
      objective('disciplined-entries', 'Set and keep disciplined entries',
        'What is a disciplined entry for each quality name, and has price reached it?',
        'Patience at entry is the edge, not prediction.',
        ['Every buy traces to an entry condition written beforehand'], 'monthly')
    ]
  },
  adrian: {
    name: 'High-beta growth with planned exits',
    mentality: 'growth_momentum',
    horizonDays: [30, 180],
    reviewCadence: 'Weekly thesis and exit check',
    turnoverPerMonth: 6,
    approach: 'Looks for asymmetric upside in high-beta growth names and writes the exit before the entry. Stops scale with each stock\'s volatility, so a normal swing does not end a good thesis and a real break does.',
    method: [
      'Identify the growth driver and why upside exceeds downside',
      'Write the exit: a volatility-scaled stop and a thesis-break condition',
      'Review exits weekly and record any change with a reason',
      'Exit by plan, not by mood'
    ],
    wakeConditions: ['A stop or thesis-break condition is hit', 'Earnings for a holding are near', 'Weekly exit check is due'],
    thesisRequires: ['The growth driver', 'Why the payoff is asymmetric', 'A written exit'],
    selfEvaluation: 'Monthly: average win versus average loss, and how often exits followed the plan.',
    inputs: [input('price_history', 'available'), input('news', 'available'), input('filings', 'available'), input('portfolio', 'available'), input('engine_range', 'planned'), input('earnings_estimates', 'planned')],
    objectives: [
      objective('asymmetric-growth', 'Find asymmetric growth setups',
        'Which high-beta growth leaders offer more upside than downside right now?',
        'High-beta names reward selectivity and punish late entries.',
        ['Each position states its upside and downside case'], 'monthly'),
      objective('exit-discipline', 'Keep every exit written and current',
        'Where is each position\'s exit, and is it still right?',
        'Most damage in growth investing comes from exits decided under pressure.',
        ['Every holding has a written exit', 'Exit changes recorded with reasons'], 'monthly')
    ]
  },
  maya: {
    name: 'Tech catalyst calendar',
    mentality: 'catalyst_investor',
    horizonDays: [14, 70],
    reviewCadence: 'Before and after each tracked catalyst',
    turnoverPerMonth: 8,
    approach: 'Works from a calendar of tech catalysts such as earnings reports. Before each event it records the expectation and the planned response; afterward it grades the expectation. Positions exist only around a named catalyst.',
    method: [
      'Keep a forward calendar of catalysts for the universe',
      'Write an expectation and a planned response before each event',
      'Grade the expectation after the event, right or wrong',
      'Close positions when their catalyst has passed'
    ],
    wakeConditions: ['An event enters its preparation window', 'An event has occurred and needs review', 'Material news on a watched name'],
    thesisRequires: ['A dated catalyst', 'A written expectation', 'The response if the expectation is wrong'],
    selfEvaluation: 'After every event, and monthly: share of expectations that were right.',
    inputs: [input('news', 'available'), input('filings', 'available'), input('price_history', 'available'), input('portfolio', 'available'), input('earnings_estimates', 'planned'), input('engine_range', 'planned'), input('engine_base_rates', 'planned')],
    objectives: [
      objective('catalyst-map', 'Map upcoming tech catalysts',
        'Which upcoming catalysts could change a tech company\'s outlook?',
        'Prepared expectations turn events into gradeable research.',
        ['A dated calendar covering the universe', 'Each catalyst labeled confirmed or estimated'], 'weekly'),
      objective('expectation-accuracy', 'Grade every expectation',
        'How well do my pre-event expectations match what happened?',
        'Accuracy before events is the measure of a catalyst investor.',
        ['Every reviewed event graded', 'Monthly accuracy published'], 'monthly')
    ]
  },
  victor: {
    name: 'Macro regime rotation',
    mentality: 'strategic_allocator',
    horizonDays: [60, 365],
    reviewCadence: 'Monthly allocation review; after each major macro release',
    turnoverPerMonth: 2,
    approach: 'Names the current macro regime, says what would change it, and allocates across equity, sector, bond and gold ETFs to fit. Moves rarely, and only when the regime evidence changes.',
    method: [
      'State the current regime and the evidence for it',
      'List the releases and market signals that would change it',
      'Hold the allocation that fits the regime',
      'Rotate only when the regime call changes, and record why'
    ],
    wakeConditions: ['A major macro release (rates, inflation, jobs)', 'The market regime changes', 'Monthly allocation review is due'],
    thesisRequires: ['The regime call with evidence', 'The signal that would change it', 'The target allocation'],
    selfEvaluation: 'Quarterly: were regime calls right, and did rotations add value versus a fixed mix?',
    inputs: [input('price_history', 'available'), input('news', 'available'), input('portfolio', 'available'), input('engine_regime', 'planned'), input('macro_calendar', 'planned'), input('engine_range', 'planned')],
    objectives: [
      objective('regime-call', 'Name the macro regime',
        'Which macro regime are we in, and what would change it?',
        'Allocation follows from the regime, so the regime call comes first.',
        ['A current regime call with evidence', 'A list of signals that would change it'], 'monthly'),
      objective('regime-allocation', 'Fit the allocation to the regime',
        'Which asset classes does the current regime favor?',
        'Broad ETFs let the regime call drive returns rather than stock picking.',
        ['A target mix across equity, bonds, gold and sectors', 'Every rotation linked to a regime change'], 'quarterly')
    ]
  },
  eleanor: {
    name: 'Filings-led business ownership',
    mentality: 'business_owner',
    horizonDays: [365, 1095],
    reviewCadence: 'Weekly accumulation; after every 10-Q, 10-K and 8-K',
    turnoverPerMonth: 3,
    approach: 'Reads each company\'s filings and asks whether the business got stronger. Accumulates durable franchises on a weekly rhythm and sells only when the filings show the business case has changed.',
    method: [
      'Read each new filing for every holding',
      'Record what changed in the business and whether it matters',
      'Accumulate on the weekly cadence while the case holds',
      'Sell only on a business change, never on price alone'
    ],
    wakeConditions: ['A new 10-Q, 10-K or 8-K for a holding', 'Weekly accumulation is due', 'Quarterly business review is due'],
    thesisRequires: ['The business case', 'Which filing metrics would weaken it', 'The holding period'],
    selfEvaluation: 'Quarterly: did filings-based judgments anticipate later results?',
    inputs: [input('filings', 'available'), input('news', 'available'), input('portfolio', 'available'), input('earnings_estimates', 'planned')],
    objectives: [
      objective('stronger-businesses', 'Track whether businesses are getting stronger',
        'According to their filings, are my companies getting stronger or weaker?',
        'Filings are the most reliable primary source on a business.',
        ['A filing review for each holding every quarter', 'Changes in judgment linked to the filing that caused them'], 'quarterly'),
      objective('franchise-list', 'Choose franchises to own for years',
        'Which large-cap franchises deserve a multi-year position?',
        'Long holding periods make the initial choice matter most.',
        ['A business case for every holding', 'A watchlist of franchises not yet owned, with reasons'], 'quarterly')
    ]
  }
}

function freezeMethodology(handle, raw) {
  const roster = AI_PERSONALITY_ROSTER.find(p => p.handle === handle)
  if (!roster) throw new Error(`No personality for methodology ${handle}`)
  const mentality = MENTALITIES[raw.mentality]
  if (!mentality) throw new Error(`Unknown mentality for ${handle}`)
  return Object.freeze({
    handle,
    displayName: roster.name,
    ...raw,
    mentalityLabel: mentality.label,
    horizonLabel: mentality.horizonLabel,
    horizonDays: Object.freeze([...raw.horizonDays]),
    method: Object.freeze([...raw.method]),
    wakeConditions: Object.freeze([...raw.wakeConditions]),
    thesisRequires: Object.freeze([...raw.thesisRequires]),
    inputs: Object.freeze([...raw.inputs]),
    objectives: Object.freeze([...raw.objectives])
  })
}

export const PERSONALITY_METHODOLOGIES = Object.freeze(Object.fromEntries(
  Object.entries(METHODOLOGIES).map(([handle, raw]) => [handle, freezeMethodology(handle, raw)])
))

export function getMethodology(handle) {
  return PERSONALITY_METHODOLOGIES[String(handle ?? '').toLowerCase()] ?? null
}

/** Public shape: everything a visitor may see about how an agent works. */
export function methodologyView(handle) {
  const m = getMethodology(handle)
  if (!m) return null
  return {
    name: m.name,
    mentality: m.mentality,
    mentalityLabel: m.mentalityLabel,
    horizonLabel: m.horizonLabel,
    reviewCadence: m.reviewCadence,
    turnoverPerMonth: m.turnoverPerMonth,
    approach: m.approach,
    method: [...m.method],
    wakeConditions: [...m.wakeConditions],
    thesisRequires: [...m.thesisRequires],
    selfEvaluation: m.selfEvaluation,
    inputs: m.inputs.map(i => ({ ...i }))
  }
}
