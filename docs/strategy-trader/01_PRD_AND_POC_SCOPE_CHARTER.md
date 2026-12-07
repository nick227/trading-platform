# 01. Session Desk PRD and PoC Scope Charter

**Project:** Session Desk — intraday decision gatekeeper and session telemetry  
**Audience:** Product, Design, Engineering  
**Status:** Locked baseline, 2026-12-07. Supersedes the kickoff draft.  
**Home:** `trading-platform` (Fastify API, Prisma, MySQL, Vite + React). Account menu only.

This file is the scope lock. Docs 02–08 carry the same lock into rules, architecture, schema, UX, fixtures, compliance, and the four-week plan.

---

## 1. Problem and product

Intraday traders lose sessions by trading dead participation, breaking a plan they set in the morning, and continuing after consecutive losses. The Session Desk is a calm gatekeeper for one person at a time. It locks a pre-session plan, routes four playbooks from desk-local structure and fixture volatility, qualifies each 5-minute bar on four gates, stands the session down when a budget rule fires, and audits process outcomes against rule violations and skipped setups.

The desk shares a TradeLoom login. It does not share a ledger with the paper portfolio, bots, or Alpha Engine.

Three cadences:

1. **Morning Brief** — lock structure, levels, the active playbook, and the session budget before Live Desk opens.
2. **Hourly check-in** — record structural drift against the locked plan.
3. **5-minute loop** — evaluate the four gates and the stand-down rules on each closed 5-minute bar.

## 2. Decision lock

| # | Decision |
|---|---|
| 1 | One user login. Separate books. `SessionBudgetProfile.userId` references `User`. No foreign key to `Portfolio`, `Bot`, `Execution`, or `BotRule`. A journal trade never creates an execution or changes paper cash. |
| 2 | The hosted equity universe stays as it is. Weeks 1–4 run MNQ-shaped **replay fixtures** inside the desk. A licensed futures feed requires a later, explicit market decision. |
| 3 | `structureState`, desk-local `volatilityState`, and naive GEX snapshots live inside `pack_01`–`pack_04`. They route playbooks inside the desk. They are never written to Alpha Engine or the daily paper simulator. |
| 4 | Journal trades are human-logged entries, stops, targets, and outcome tags. |
| 5 | Replay packs and single sessions are deterministic checks and hypothetical diagnostics. A session audit becomes an experimental research finding only after a real sample exists. That export is outside this PoC. |
| 6 | Weeks 1–4 make no runtime call to Alpha Engine and no LLM call. That includes `GET /api/regime/{ticker}`, `GET /api/performance/regime`, and `GET /api/consensus/signals`. |
| 7 | The desk engine computes levels, playbook routing, invalidation, gate results, and process-versus-rule-violation tags. A later narrator may only paraphrase stored values, and only after the lock exists. Prose that changes a number is discarded. |
| 8 | PoC UI is the state strip, the cadence summary, the 4-gate checklist, the stand-down card, and one desk-only candlestick on Morning Brief and Live Desk. The figure draws the pack's bars, the bar under review, the locked zone, invalidation, and value area (`VAH`, `POC`, `VAL`), plus gamma flip, call wall, and put wall when the pack includes them. Badges are `REPLAY`, `PROXY` when the pack says so, and `naive` on gamma levels. If a mark and a gate row disagree, the stored gate wins. No indicator stack, footprint ladder, DOM, or drawing tools. The figure does not appear on a stock page or a research page. |
| 9 | Recommendation rows, publications, and SEC or fundamental studies stay off the Morning Brief and the Live Desk in every phase of this epic, including as side context. Desk copy says value area. It does not say undervalued, fair value, or recommendation. Invalidation is a rule for that locked setup. |

## 3. Session budget profiles

| Profile | Pain the budget addresses | Budget the PoC seeds |
|---|---|---|
| Prop evaluation / funded | Drawdown pressure, tilt after two or three losses, trading through a dead open | Consecutive-loss cap, session-minute cutoff, daily loss and drawdown figures on `SessionBudgetProfile` |
| Personal | Skipping the plan, taking an unconfirmed bar, mixing a broken rule with a normal loss | The same stand-down rules, plus process versus rule-violation tags and a micro-habit profile |

Both profiles are session budgets. Neither is a `Portfolio`.

## 4. Scope

### In the PoC (Weeks 1–4)

- Four playbooks, specified in doc 02: Failed-Auction / Absorption Reversal, Value-Area / VWAP Reclaim, Range / Value-Breakout & Squeeze, Liquidity Sweep & Failed Break.
- Deterministic Morning Brief, hourly check-in, and 5-minute gate engine, fed only by replay packs.
- Stand-down state machine: consecutive losses, session cutoff, drawdown budget, logged rule violation.
- Journal trades and skipped setups, with counterfactual R stored as a hypothetical diagnostic.
- Replay adapters behind `CanonicalBar`, `FootprintWindow`, and `GexSnapshot`. The PoC implementation reads `ReplayPack` rows.
- Account-menu workspace with three views: Morning Brief, Live Desk, Post-Session Audit.
- One desk-only candlestick on Morning Brief and Live Desk, specified in decision 8 and doc 05.

### Out of the PoC

- Alpha Engine reads or writes. LLM narration. Phase 2 and Phase 3 in doc 08.
- Recommendation rows, publications, and SEC or fundamental studies on any desk view, in the PoC and in later phases of this epic.
- Broker orders, paper-bot orders, and any mutation of portfolio cash.
- A seventh primary navigation destination. Community, leaderboards, copy-trading.
- An indicator stack, footprint ladder, DOM, drawing tools, or the desk candlestick on a stock page or a research page.
- Live CME, OPRA, or commercial GEX feeds.
- Exporting an audit as a research finding.

## 5. Functional requirements

- **FR-1 Plan lock.** Before Live Desk, the user confirms the engine's higher-timeframe structure, target zone, hard invalidation, active playbook, and session budget. The lock stores those engine fields and a timestamp. Mid-session edits are a new journal event, not a silent rewrite of the lock.
- **FR-2 Playbook routing.** Each playbook is `ACTIVE`, `CONDITIONAL`, or `SUPPRESSED` from desk-local `structureState` and `volatilityState` in the replay pack. Routing does not read a daily `risk_on` / `risk_off` regime.
- **FR-3 Four gates.** A 5-minute setup is `CONFIRMED` only when regime alignment, target location, participation floor, and order-flow confirmation are all true, and the session is not in stand-down.
- **FR-4 Stand-down.** When the consecutive-loss cap, session cutoff, or a rule violation fires, lifecycle state becomes `STAND_DOWN`. New journal entries for fresh risk stay closed until the post-session audit.
- **FR-5 Attribution.** Every closed journal trade is `PROCESS_WIN`, `PROCESS_LOSS`, or `RULE_VIOLATION`. Every blocked candidate is a `SkippedSetup` with the blocking gate and an optional hypothetical R.

## 6. PoC acceptance

1. **Replay walkthrough.** One sitting of Morning Brief lock, hourly check-in, a low-participation skipped setup, a confirmed absorption playbook, and stand-down after the consecutive-loss cap. Morning Brief and Live Desk show the desk candlestick with the pack's levels and provenance badges. Packs `pack_01` through `pack_04` cover these beats (doc 06).
2. **Determinism.** Running the engine twice on the same pack yields the same gate rows and the same stand-down. The figure's levels match those stored fields.
3. **Audit.** The post-session view shows process losses, rule violations, and skipped setups. Hypothetical R is labelled hypothetical.
4. **Isolation.** The walkthrough performs no Alpha Engine HTTP call and no LLM call, and writes no `Portfolio`, `Bot`, `Execution`, or `BotRule` row. The three views show no recommendation, publication, or fundamentals content.

## 7. Vocabulary

| Say this | Means | Do not reuse for this |
|---|---|---|
| Playbook | One of the four intraday methods | Strategy, Bot |
| Session budget profile | Drawdown, loss cap, consecutive-loss cap, session minutes | Portfolio, Account |
| Journal trade | A human-logged entry, stop, target, and outcome tag | Execution, fill |
| Skipped setup | A candidate the gates or stand-down blocked, plus optional hypothetical R | Shadow Alpha, shadow calculation |
| Stand-down | The session has hit a budget rule and new risk is closed | A bot risk block |
| Desk-local volatility state | `positive_gamma`, `negative_gamma`, or `neutral` stored on the replay pack | Alpha Engine `risk_on` / `risk_off` |
| Naive GEX snapshot | Fixture levels with `calculationType: "naive"` | A production calculation |
| Value area | `VAH`, `POC`, `VAL` on the desk figure and the checklist | Undervalued, fair value, recommendation |
