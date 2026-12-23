// Idea Lab (L6): the Unscheduled tray's generated cards in five plain tiers, and the promotion contract that
// turns a card into a normal calendar block. Generation is deterministic and uses only data available at
// `now` (prior sessions' daily bars, today's minute bars so far, the live feed). Cards never claim an edge:
// each names its source, and the only sample-based tier (Past Days) shows its count and refuses below 12.
import { macroFor } from './macro.js'
import { setupName } from './copyTokens.js'
import { evidenceLine, price, money, previousDayName } from './explain.js'

export const TIERS = Object.freeze(['sit_out', 'tested', 'price_level', 'past_days', 'long_shot']) // priority order
export const TIER_LABEL = Object.freeze({ tested: 'Tested', price_level: 'Price Level', past_days: 'Past Days', long_shot: 'Long Shot', sit_out: 'Sit Out' })
export const TIER_CAP = Object.freeze({ tested: 6, price_level: 6, past_days: 3, long_shot: 2, sit_out: 4 })
export const TRAY_CAP = 12
export const TIER_FLOOR = 2 // slots each tier is guaranteed before the rest fill by priority
export const LONG_SHOT_RISK_CAP_CENTS = 2500
export const PAST_DAYS = Object.freeze({ lookback: 252, minSessions: 60, minMatches: 12, maxDistance: 0.75, caveat: 'Past days are examples, not a forecast.' })
export const BANNED_JARGON = /\b(PDH|PDL|ORH|ORL|VWAP|ATR|R:R|1R|IQR)\b/
const PEERS = [['NVDA', 'AMD'], ['AAPL', 'MSFT'], ['META', 'AMZN']]
const MIN = 60_000
const r2 = (v) => Math.round(v * 100) / 100
const pct1 = (v) => (Math.abs(v) < 0.0005 ? 'about flat' : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`)
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const monthYear = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' })

/** A long plan with goal = entry + 2 × risk. */
function twoToOne(entry, stop) { return { entryPrice: r2(entry), stopPrice: r2(stop), goalPrice: r2(entry + 2 * (entry - stop)) } }

/** Window from minutes-after-open, starting no earlier than now (rounded up to 5 min), ending by the close-out. */
function windowFor(ctx, fromMin, toMin) {
  const open = Date.parse(ctx.openAt)
  const nowRounded = Math.ceil(ctx.now.getTime() / (5 * MIN)) * 5 * MIN
  const start = Math.max(open + fromMin * MIN, nowRounded)
  const end = Math.min(open + toMin * MIN, Date.parse(ctx.closeAt) - ctx.closeOutMin * MIN)
  if (end - start < 15 * MIN) return null
  return { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() }
}

function card(ctx, { tier, symbol, ruleId, headline, whyLines, window, levels = null, evidence, kind = 'trade', extra = {}, idSuffix = '' }) {
  const id = `il:${ctx.session}:${symbol ?? 'MKT'}:${tier}:${ruleId}${idSuffix ? `:${idSuffix}` : ''}`
  return {
    id, session: ctx.session, tier, tierLabel: TIER_LABEL[tier], kind, side: kind === 'trade' ? 'long' : null, symbol, ruleId, headline, whyLines,
    suggestedWindow: window, levels: levels ? { ...levels, dynamicLevel: null } : null,
    riskCapCents: tier === 'long_shot' ? Math.min(LONG_SHOT_RISK_CAP_CENTS, ctx.riskCents) : null,
    practiceOnly: tier === 'long_shot', pairedCardId: null, evidence, sourcePredictionId: null,
    generatedAt: ctx.now.toISOString(), expiresAt: window?.endAt ?? null, ...extra,
  }
}

/** Today's minute-bar facts for one symbol, using only bars that finished before `now`. */
function todayFacts(ctx, s) {
  const open = Date.parse(ctx.openAt)
  const bars = (s.bars ?? []).filter((b) => Date.parse(b.t) + MIN <= ctx.now.getTime())
  const within = (m) => bars.filter((b) => Date.parse(b.t) < open + m * MIN)
  const done = (m) => ctx.now.getTime() >= open + m * MIN && within(m).length > 0
  const hi = (xs) => Math.max(...xs.map((b) => b.h)); const lo = (xs) => Math.min(...xs.map((b) => b.l))
  const live = s.live?.state === 'LIVE' && s.live.price != null ? s.live.price : null
  return {
    bars, hasOpen: bars.length > 0, open: bars[0]?.o ?? null, last: live ?? bars.at(-1)?.c ?? null, live,
    or: done(5) ? { high: hi(within(5)), low: lo(within(5)) } : null,
    first15: done(15) ? { high: hi(within(15)), low: lo(within(15)) } : null,
    first30: done(30) ? { high: hi(within(30)), low: lo(within(30)) } : null,
    sessionHigh: bars.length ? hi(bars) : null, sessionLow: bars.length ? lo(bars) : null,
  }
}

// ── Price Level ─────────────────────────────────────────────────────────────────────────────────────────────
function priceLevelCards(ctx, s, f) {
  const { prevHigh: H, prevLow: L, prevClose: C, typical: T } = s
  if (H == null || L == null || C == null || !(T > 0)) return []
  const day = previousDayName(ctx.session, ctx.previousSession)
  const Day = previousDayName(ctx.session, ctx.previousSession, { capital: true })
  const daily = 'Measured from daily bars'; const minute = 'Measured from 1-minute bars'
  const out = []
  const ref = f.hasOpen ? f.last : C
  const quiet = (H - L) / T < 0.55
  if (ref != null && ref <= H && (H - ref) / H <= 0.015) {
    const w = windowFor(ctx, 30, 240)
    if (w) {
      out.push(card(ctx, {
        tier: 'price_level', symbol: s.symbol, ruleId: quiet ? 'level_range_compression' : 'level_pdh_push',
        headline: quiet ? `${s.symbol} · Quiet day ${day.replace('’s', '')} (${Math.round(((H - L) / T) * 100)}% of normal range) — watch ${price(H)}` : `${s.symbol} · Push above ${day} high, ${price(H)}`,
        whyLines: [
          { text: `${Day} high was ${price(H)}; ${f.hasOpen ? `the last price is ${price(ref)}` : `${day} close was ${price(ref)}`}, ${((H - ref) / H * 100).toFixed(1)}% below it.`, source: daily },
          ...(quiet ? [{ text: `${Day} range was ${price(H - L)}, against a typical ${price(T)}.`, source: daily }] : []),
          { text: `Get-out a quarter of a typical day below the buy (${price(T / 4)}); goal twice the risk above it.`, source: 'Rule' },
        ],
        window: w, levels: twoToOne(H, H - T / 4), evidence: { status: 'level_only', summary: 'No test record — price level only.' },
      }))
    }
  }
  if (f.hasOpen && f.sessionLow < L && f.last != null && Math.abs(f.last - L) / L <= 0.005) {
    // First bar closing back above the low after an earlier bar dipped through it: one pass, not a rescan per bar.
    let probeBack = -1
    for (let i = 1, dipped = false; i < f.bars.length; i++) {
      dipped ||= f.bars[i - 1].l <= L * (1 - 0.0015)
      if (dipped && f.bars[i].c > L) { probeBack = i; break }
    }
    const w = windowFor(ctx, 0, 240)
    if (probeBack > 0 && w) {
      const probeLow = Math.min(...f.bars.slice(0, probeBack).map((b) => b.l))
      const entry = f.bars[probeBack].h
      out.push(card(ctx, {
        tier: 'price_level', symbol: s.symbol, ruleId: 'level_failed_breakdown_long', headline: `${s.symbol} · Dipped below ${day} low and climbed back`,
        whyLines: [{ text: `Fell to ${price(probeLow)}, under ${day} low of ${price(L)}, then a 1-minute bar closed back above it.`, source: minute },
          { text: `Buy above that bar’s high, ${price(entry)}; get-out just under the dip.`, source: 'Rule' }],
        window: w, levels: twoToOne(entry, probeLow - 0.05), evidence: { status: 'level_only', summary: 'No test record — price level only.' },
      }))
    } else if (w) {
      out.push(card(ctx, {
        tier: 'price_level', symbol: s.symbol, ruleId: 'level_pdl_reclaim', headline: `${s.symbol} · Climb back above ${day} low, ${price(L)}`,
        whyLines: [{ text: `${Day} low was ${price(L)}; today traded down to ${price(f.sessionLow)} and is back within 0.5% of it.`, source: minute },
          { text: 'Get-out just under this morning’s low; goal twice the risk above the buy.', source: 'Rule' }],
        window: w, levels: twoToOne(L, f.sessionLow - 0.05), evidence: { status: 'level_only', summary: 'No test record — price level only.' },
      }))
    }
  }
  if (f.or && (f.or.high - f.or.low) / T < 0.4) {
    const w = windowFor(ctx, 5, 120)
    if (w && (f.last == null || f.last <= f.or.high)) {
      out.push(card(ctx, {
        tier: 'price_level', symbol: s.symbol, ruleId: 'level_orh_push', headline: `${s.symbol} · Push above first 5-minute high, ${price(f.or.high)}`,
        whyLines: [{ text: `First 5 minutes: high ${price(f.or.high)}, low ${price(f.or.low)} — ${Math.round(((f.or.high - f.or.low) / T) * 100)}% of a typical day.`, source: minute },
          { text: 'Get-out at the first 5-minute low; goal twice the risk above the buy.', source: 'Rule' }],
        window: w, levels: twoToOne(f.or.high, f.or.low), evidence: { status: 'level_only', summary: 'No test record — price level only.' },
      }))
    }
  }
  if (f.or) {
    const open = Date.parse(ctx.openAt)
    const after = f.bars.filter((b) => Date.parse(b.t) >= open + 5 * MIN)
    const dip = after.findIndex((b) => b.l < f.or.low)
    const back = dip >= 0 ? after.findIndex((b, i) => i > dip && b.c > f.or.low && Date.parse(b.t) - Date.parse(after[dip].t) <= 15 * MIN) : -1
    const w = windowFor(ctx, 5, 150)
    if (back > 0 && w) {
      out.push(card(ctx, {
        tier: 'price_level', symbol: s.symbol, ruleId: 'level_orl_reclaim', headline: `${s.symbol} · Climb back above first 5-minute low, ${price(f.or.low)}`,
        whyLines: [{ text: `Dipped under the first 5-minute low of ${price(f.or.low)} and closed back above it within 15 minutes.`, source: minute },
          { text: 'Get-out just under today’s low; goal twice the risk above the buy.', source: 'Rule' }],
        window: w, levels: twoToOne(f.or.low, f.sessionLow - 0.05), evidence: { status: 'level_only', summary: 'No test record — price level only.' },
      }))
    }
  }
  if (f.first15 && f.open != null) {
    const gap = (f.open - C) / C
    const risk = f.first15.high - f.first15.low
    const w = windowFor(ctx, 15, 180)
    if (gap <= -0.004 && gap >= -0.025 && risk > 0 && (C - f.first15.high) >= 1.5 * risk && w) {
      out.push(card(ctx, {
        tier: 'price_level', symbol: s.symbol, ruleId: 'level_gap_down_fill', headline: `${s.symbol} · Gap-down fill toward ${day} close, ${price(C)}`,
        whyLines: [{ text: `Opened ${price(f.open)}, ${(Math.abs(gap) * 100).toFixed(1)}% under ${day} close of ${price(C)}.`, source: minute },
          { text: `Buy above the first 15-minute high (${price(f.first15.high)}); get-out at its low; goal ${day} close.`, source: 'Rule' }],
        window: w, levels: { entryPrice: r2(f.first15.high), stopPrice: r2(f.first15.low), goalPrice: r2(C) },
        evidence: { status: 'level_only', summary: 'No test record — price level only.' },
      }))
    }
  }
  return out
}

// ── Past Days ───────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Feature rows for every past session with enough history: gap, first-15-minute range (both in typical-day
 * units), where the prior close sat in the prior range, the SPY regime, and the day's close-vs-open outcome.
 * `daily` = [{ d, o, h, l, c }] ascending; `first15` = { [d]: { h, l } }; `spyRegime` = { [d]: 'risk_on'|'risk_off' }.
 */
export function pastDayRows({ daily, first15, spyRegime }) {
  const rows = []
  for (let i = 21; i < daily.length; i++) {
    const day = daily[i]; const prior = daily[i - 1]; const f = first15[day.d]
    const typical = daily.slice(i - 20, i).reduce((a, b) => a + (b.h - b.l), 0) / 20
    if (!f || !(typical > 0) || !spyRegime[day.d]) continue
    const typPct = typical / prior.c
    rows.push({
      d: day.d, gapZ: ((day.o - prior.c) / prior.c) / typPct, orZ: ((f.h - f.l) / prior.c) / typPct,
      pos: (prior.c - prior.l) / Math.max(0.01, prior.h - prior.l), regime: spyRegime[day.d], outcome: (day.c - day.o) / day.o,
    })
  }
  return rows
}

/** Nearest past days to today's vector: standardized distance ≤ 0.75 and the same regime. */
export function pastDayMatches(history, today, { maxDistance = PAST_DAYS.maxDistance } = {}) {
  const hist = history.slice(-PAST_DAYS.lookback)
  if (hist.length < PAST_DAYS.minSessions) return { matches: [], lookback: hist.length }
  const sd = (k) => { const xs = hist.map((r) => r[k]); const m = xs.reduce((a, b) => a + b, 0) / xs.length; const v = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); return v > 1e-9 ? v : 1 } // a flat feature can't separate days
  const s = { gapZ: sd('gapZ'), orZ: sd('orZ'), pos: sd('pos') }
  const matches = hist.filter((r) => r.regime === today.regime)
    .map((r) => ({ ...r, distance: Math.sqrt(['gapZ', 'orZ', 'pos'].reduce((a, k) => a + ((r[k] - today[k]) / s[k]) ** 2, 0)) }))
    .filter((r) => r.distance <= maxDistance)
  return { matches, lookback: hist.length }
}

function pastDaysCard(ctx, s, f) {
  const h = s.history
  if (!h || !f.first15 || f.open == null || s.prevClose == null || !ctx.spyRegimeToday) return null
  const prior = h.daily.at(-1)
  const typical = h.daily.slice(-20).reduce((a, b) => a + (b.h - b.l), 0) / 20
  if (!prior || !(typical > 0)) return null
  const typPct = typical / prior.c
  const today = { gapZ: ((f.open - prior.c) / prior.c) / typPct, orZ: ((f.first15.high - f.first15.low) / prior.c) / typPct,
    pos: (prior.c - prior.l) / Math.max(0.01, prior.h - prior.l), regime: ctx.spyRegimeToday }
  const { matches, lookback } = pastDayMatches(h.rows, today)
  if (lookback < PAST_DAYS.minSessions || matches.length < PAST_DAYS.minMatches) return null
  const partial = lookback < PAST_DAYS.lookback
  const w = windowFor(ctx, 15, 240)
  if (!w || (f.last != null && f.last > f.first15.high)) return null
  const outcomes = matches.map((m) => m.outcome)
  const up = outcomes.filter((o) => o > 0).length
  const span = `${monthYear(matches[0].d)} – ${monthYear(matches.at(-1).d)}`
  const med = median(outcomes)
  return card(ctx, {
    tier: 'past_days', symbol: s.symbol, ruleId: 'analog_first15_push', headline: `${s.symbol} · ${matches.length} similar past days — push above first 15-minute high, ${price(f.first15.high)}`,
    whyLines: [
      { text: `${matches.length} of the ${partial ? `${lookback} stored` : `last ${lookback}`} sessions opened like today (gap, first 15 minutes, where the prior close sat, market mood).`, source: '1-year bar lookup' },
      { text: `On those days the close finished above the open ${up} times; median close vs open: ${pct1(med)}.`, source: '1-year bar lookup' },
      { text: 'Get-out at the first 15-minute low; goal twice the risk above the buy.', source: 'Rule' },
    ],
    window: w, levels: twoToOne(f.first15.high, f.first15.low),
    evidence: { status: 'analog_lookup',
      summary: partial ? `${matches.length} similar past days out of ${lookback} stored — partial year, not a forecast.` : `${matches.length} similar past days (${span}) · median close ${pct1(med)} · ${PAST_DAYS.caveat}`,
      matchCount: matches.length, storedSessions: lookback, partial, dateSpan: { from: matches[0].d, to: matches.at(-1).d }, medianMovePct: r2(med * 100), upDaysCount: up, caveat: PAST_DAYS.caveat },
  })
}

// ── Long Shot ───────────────────────────────────────────────────────────────────────────────────────────────
function longShotCards(ctx, bySym) {
  const out = []
  const change = (s) => (s?.facts.live != null && s.prevClose ? s.facts.live / s.prevClose - 1 : null)
  const ev = (fact) => ({ status: 'untested_spec', summary: 'Untested idea · capped at $25 · practice only.', triggerFact: fact })
  const pushHigh = (s) => {
    const entry = Math.max(s.facts.sessionHigh ?? 0, s.facts.live ?? 0) + 0.01
    return twoToOne(entry, entry - s.typical / 4)
  }
  const spy = bySym.SPY; const qqq = bySym.QQQ
  if (spy && qqq && ctx.now.getTime() >= Date.parse(ctx.openAt) + 30 * MIN) {
    const a = change(spy); const b = change(qqq)
    if (a != null && b != null && Math.abs(a - b) >= 0.004) {
      const [lag, lead] = a < b ? [spy, qqq] : [qqq, spy]
      const w = windowFor(ctx, 30, 210)
      if (w && lag.typical > 0) {
        const fact = `${lead.symbol} ${pct1(change(lead))}, ${lag.symbol} ${pct1(change(lag))} since ${previousDayName(ctx.session, ctx.previousSession)} close.`
        out.push(card(ctx, { tier: 'long_shot', symbol: lag.symbol, ruleId: 'spec_index_divergence', headline: `${lag.symbol} · Trailing ${lead.symbol} by ${(Math.abs(a - b) * 100).toFixed(1)}% this morning`,
          whyLines: [{ text: fact, source: 'Live prices (IEX)' }, { text: 'Buy a new high of the day; get-out a quarter of a typical day below.', source: 'Rule' }],
          window: w, levels: pushHigh(lag), evidence: ev(fact) }))
      }
    }
  }
  for (const [x, y] of PEERS) {
    const A = bySym[x]; const B = bySym[y]
    if (!A || !B) continue
    for (const [lead, lag] of [[A, B], [B, A]]) {
      const cl = change(lead); const cg = change(lag)
      const typPctLead = lead.typical / lead.prevClose; const typPctLag = lag.typical / lag.prevClose
      if (cl == null || cg == null || !(lag.typical > 0)) continue
      if (cl >= 1.2 * 0.5 * typPctLead && cg < 0.4 * 0.5 * typPctLag && cg > -0.5 * typPctLag) {
        const w = windowFor(ctx, 30, 210)
        if (!w) continue
        const fact = `${lead.symbol} ${pct1(cl)} today; ${lag.symbol} ${pct1(cg)}.`
        out.push(card(ctx, { tier: 'long_shot', symbol: lag.symbol, ruleId: 'spec_peer_catchup', headline: `${lag.symbol} · Peer ${lead.symbol} moved ${pct1(cl)}; ${lag.symbol} still quiet`,
          whyLines: [{ text: fact, source: 'Live prices (IEX)' }, { text: 'Buy a new high of the day; get-out a quarter of a typical day below.', source: 'Rule' }],
          window: w, levels: pushHigh(lag), evidence: ev(fact) }))
      }
    }
  }
  for (const s of Object.values(bySym)) {
    const p = s.facts.live
    if (p == null || !(s.typical > 0)) continue
    const step = p < 100 ? 5 : p <= 300 ? 10 : 50
    const round = Math.ceil(p / step) * step
    if (round > p && (round - p) / round <= 0.0035) {
      const w = windowFor(ctx, 0, 240)
      if (!w) continue
      const fact = `Last price ${price(p)}, ${price(round - p)} under ${price(round)}.`
      out.push(card(ctx, { tier: 'long_shot', symbol: s.symbol, ruleId: 'spec_round_number', headline: `${s.symbol} · Just below round mark ${price(round)}`,
        whyLines: [{ text: fact, source: 'Live prices (IEX)' }, { text: 'Buy a trade at the round mark; get-out a quarter of a typical day below.', source: 'Rule' }],
        window: w, levels: twoToOne(round, round - s.typical / 4), evidence: ev(fact) }))
    }
  }
  return out
}

// ── Sit Out ─────────────────────────────────────────────────────────────────────────────────────────────────
function sitOutCards(ctx) {
  const out = []
  for (const m of macroFor(ctx.session).items.filter((x) => x.at)) {
    const start = Date.parse(m.at); const end = start + m.sitOutMin * MIN
    if (end <= ctx.now.getTime() || (ctx.openAt && end <= Date.parse(ctx.openAt))) continue // a release fully before the open needs no block
    out.push(card(ctx, { tier: 'sit_out', kind: 'rule', symbol: null, ruleId: 'defense_macro_window', idSuffix: m.id,
      headline: `Sit out · ${m.label} at ${clockCt(m.at)}`,
      whyLines: [{ text: `${m.label} is scheduled at ${clockCt(m.at)}.${m.note ? ` ${m.note}.` : ''}`, source: m.source === 'BLS' ? 'BLS release calendar' : 'Federal Reserve calendar' }],
      window: { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() },
      evidence: { status: 'calendar_fact', summary: `${m.label} · scheduled`, sourceUrl: m.sourceUrl, cautionBeforeMin: 0, cautionAfterMin: m.sitOutMin } }))
  }
  if (ctx.cooldownUntil && Date.parse(ctx.cooldownUntil) > ctx.now.getTime()) {
    out.push(card(ctx, { tier: 'sit_out', kind: 'rule', symbol: null, ruleId: 'defense_cooldown', headline: 'Sit out · Step-back pause after loss',
      whyLines: [{ text: `Your last exit was a loss; new watching opens at ${clockCt(ctx.cooldownUntil)}.`, source: 'Your settings' }],
      window: { startAt: ctx.now.toISOString(), endAt: new Date(ctx.cooldownUntil).toISOString() },
      evidence: { status: 'session_rule', summary: 'Step-back after a losing exit', sourceUrl: null, cautionBeforeMin: 0, cautionAfterMin: 0 } }))
  }
  if (ctx.spyFirst30 && ctx.spyTypicalFirst30 > 0) {
    const ratio = ctx.spyFirst30 / ctx.spyTypicalFirst30
    const w = windowFor(ctx, 30, 90)
    if (ratio < 0.3 && w) {
      out.push(card(ctx, { tier: 'sit_out', kind: 'rule', symbol: null, ruleId: 'defense_low_vol', headline: `Sit out · SPY first 30 min is ${Math.round(ratio * 100)}% of normal range`,
        whyLines: [{ text: `SPY’s first 30 minutes moved ${price(ctx.spyFirst30)}, against a typical ${price(ctx.spyTypicalFirst30)} over the last 20 sessions.`, source: 'Measured from 1-minute bars' }],
        window: w, evidence: { status: 'session_rule', summary: 'Quiet open', sourceUrl: null, cautionBeforeMin: 0, cautionAfterMin: 0 } }))
    }
  }
  return out
}
const clockCt = (at) => `${new Date(at).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })} CT`

// ── Tested ──────────────────────────────────────────────────────────────────────────────────────────────────
function testedCards(ctx) {
  return ctx.predictions.map((p) => {
    const lv = p.resolved ?? p.rules ?? {}
    const known = lv.entry != null && !(p.setupId === 'orb' && ctx.now < new Date(p.windowStartAt))
    const window = { startAt: new Date(Math.max(Date.parse(p.windowStartAt), ctx.now.getTime())).toISOString(), endAt: new Date(p.windowEndAt).toISOString() }
    if (Date.parse(window.endAt) <= ctx.now.getTime()) return null
    const bt = p.evidence?.backtest; const fwd = p.evidence?.forward
    return {
      ...card(ctx, { tier: 'tested', symbol: p.symbol, ruleId: p.setupId, headline: `${p.symbol} · ${setupName(p.setupId)}${known ? `: buy above ${price(lv.entry)}` : ' — buy price set at the first 5 minutes'}`,
        whyLines: [{ text: 'Published by Alpha Engine before the open — the same rule every day, fixed in advance.', source: 'Alpha Engine morning plan' }],
        window, levels: known ? { entryPrice: Number(lv.entry), stopPrice: Number(lv.stop), goalPrice: Number(lv.goal) } : null,
        evidence: { status: p.evidence?.verdict === 'passed_forward_rule' ? 'live_proven' : 'practice', summary: evidenceLine(p.evidence) ?? 'No track record yet',
          pastCount: bt?.n ?? 0, liveCount: fwd?.n ?? 0, winRate: fwd?.hit_rate ?? bt?.hit_rate ?? null, baselineRate: fwd?.baseline ?? bt?.baseline ?? null, avgR: bt?.avg_r ?? null } }),
      sourcePredictionId: p.id,
    }
  }).filter(Boolean)
}

/**
 * The whole tray, pure. ctx: { session, now, openAt, closeAt, previousSession, closeOutMin, riskCents, predictions,
 * symbols: [{ symbol, prevHigh, prevLow, prevClose, typical, bars, live, history }], promoted: Set<cardId>,
 * cooldownUntil, spyRegimeToday, spyFirst30, spyTypicalFirst30, today: boolean }.
 */
export function generateTray(ctx) {
  const cards = [...sitOutCards(ctx), ...testedCards(ctx)]
  if (ctx.today && ctx.openAt) {
    const bySym = {}
    for (const s of ctx.symbols) bySym[s.symbol] = { ...s, facts: todayFacts(ctx, s) }
    for (const s of Object.values(bySym)) cards.push(...priceLevelCards(ctx, s, s.facts))
    for (const s of Object.values(bySym)) { const c = pastDaysCard(ctx, s, s.facts); if (c) cards.push(c) }
    if (ctx.now.getTime() >= Date.parse(ctx.openAt)) cards.push(...longShotCards(ctx, bySym))
  }
  // Pair opposite-side levels on the same stock, so one side is chosen consciously.
  const push = new Set(['level_pdh_push', 'level_range_compression', 'level_orh_push'])
  const reclaim = new Set(['level_pdl_reclaim', 'level_orl_reclaim', 'level_failed_breakdown_long'])
  for (const a of cards) {
    if (!push.has(a.ruleId)) continue
    const b = cards.find((x) => x.symbol === a.symbol && reclaim.has(x.ruleId))
    if (b) { a.pairedCardId = b.id; b.pairedCardId = a.id }
  }
  const fresh = cards.filter((c) => !ctx.promoted.has(c.id) && !(c.sourcePredictionId && ctx.promotedPredictions?.has(c.sourcePredictionId)))
  const out = fillTray(fresh)
  return { cards: out, countsByTier: Object.fromEntries(TIERS.map((t) => [t, out.filter((c) => c.tier === t).length])) }
}

/**
 * Fill the 12 slots so every tier with cards is seen: up to 2 each first (in priority order), then the rest by
 * priority up to each tier's cap. Display order is always tier priority.
 */
export function fillTray(cards) {
  const byTier = Object.fromEntries(TIERS.map((t) => [t, cards.filter((c) => c.tier === t).slice(0, TIER_CAP[t])]))
  const picked = new Set()
  for (const t of TIERS) for (const c of byTier[t].slice(0, TIER_FLOOR)) if (picked.size < TRAY_CAP) picked.add(c)
  for (const t of TIERS) for (const c of byTier[t]) if (picked.size < TRAY_CAP) picked.add(c)
  return TIERS.flatMap((t) => byTier[t].filter((c) => picked.has(c)))
}

// ── Promotion ───────────────────────────────────────────────────────────────────────────────────────────────
/** Chase check at promotion, only on a LIVE price. */
export function chaseCheck({ feedState, livePrice, entryPrice, stopPrice, goalPrice, riskCents }) {
  if (feedState !== 'LIVE' || livePrice == null) return null
  if (livePrice <= stopPrice) return { chased: false, alreadyBroken: true, livePrice, message: 'Price is already at or below your get-out price — review before watching.' }
  if (livePrice <= entryPrice) return { chased: false, alreadyBroken: false, livePrice }
  const plannedRR = (goalPrice - entryPrice) / (entryPrice - stopPrice)
  const liveRR = Math.max(0, (goalPrice - livePrice) / (livePrice - stopPrice))
  const delta = livePrice - entryPrice
  return { chased: true, alreadyBroken: false, livePrice, deltaDollars: r2(delta), plannedRR: r2(plannedRR), liveRR: r2(liveRR),
    message: `Already ${price(delta)} above your planned buy price — reward drops from ${money(Math.round((plannedRR * riskCents) / 100) * 100)} to ${money(Math.round((liveRR * riskCents) / 100) * 100)} per ${money(riskCents)} risked.` }
}

