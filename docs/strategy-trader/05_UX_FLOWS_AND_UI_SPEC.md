# 05. Session Desk UX

**Owners:** Design, with Product and Frontend  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Purpose:** Three single-purpose views. The decision is the checklist. A desk-only candlestick shows the same levels.

The desk is an account-menu item labelled **Session desk**, route `/session-desk`. It is not in the primary bar (Research, Stocks, Analysts, Community, Alpha Engine, Portfolio). The layout is its own workspace. It uses the platform type scale and does not adopt the publication page chrome.

When the route is added, `docs/architecture/PRODUCT_UNIFICATION.md` is updated in the same change: one vocabulary row, the account-menu entry, and the route.

---

## 1. Interaction rules

- One primary action on each view.
- Setups stay quiet until the plan is locked and the gates that can be known are true.
- Vivid color is reserved for a confirmed four-gate pass and for stand-down.
- Every level that came from a fixture shows the feed badge `REPLAY`, plus `PROXY` when `isProxy` is true, plus `naive` on the GEX line.
- The view renders `SessionSnapshotDTO`. It does not infer a pass the snapshot marked blocked.
- Copy says value area (`VAH`, `POC`, `VAL`). It does not say undervalued, fair value, or recommendation.
- Recommendation rows, publications, and SEC or fundamental studies do not appear on these views, in the PoC or in a later phase of this epic.

## 2. Views

### Morning Brief (`PRE_MARKET_LOCK`)

Single column, max width aligned with the platform page edge.

- **Context.** Structure (`value_up`, `value_down`, or `balanced`), desk-local volatility state, naive GEX levels, value area, and routing pills: `ACTIVE`, `CONDITIONAL`, `SUPPRESSED`, each with the playbook name.
- **Figure.** The desk candlestick for this pack, with the zone and invalidation about to be locked.
- **Plan.** Engine-filled zone, hard invalidation, consecutive-loss cap, session minutes, micro-habit flag. The user confirms them. They are not free-typed over the engine's prices in the PoC. A wrong level is a pack or engine defect, fixed in the engine, then re-locked.
- **Action.** "Lock plan and open Live Desk." Writes `planLockedAt` and moves to `WAITING_FOR_ZONE`.

No Alpha Engine regime line. No generated paragraph.

### Live Desk (`WAITING_FOR_ZONE`, `IN_ZONE`, `ACTIVE_TRADE`, `EVALUATE`, `STAND_DOWN`)

- **Strip.** View switcher (Morning Brief, Live Desk, Post-Session Audit). Lifecycle label. Budget meters: losses against the cap, minutes left, 5-minute volume against the floor, feed badge.
- **Figure.** The desk candlestick, stepped with the pack. The bar under review is marked.
- **Cadence line.** Locked structure and playbook, then the latest hourly check-in in one sentence from the engine.
- **Four-gate checklist.** Four rows, each pass or blocked, with the number that decided it: structure and playbook fit, zone, volume against the floor, absorption score and imbalance percent. Framing (entry, stop, target, R) appears when the first three gates pass. On `ACTIVE_TRADE` the same card shows the logged stop, target, and the engine's follow-through or stall note.
- **Stand-down.** The checklist action is replaced by the reason in a full sentence, for example the consecutive-loss cap, and one action: open the post-session audit.

### Post-Session Audit (`AUDITED`)

- **Compliance.** Session grade `A` / `B` / `C` from rule compliance. Grade ignores hypothetical R.
- **Attribution.** Counts and R of `PROCESS_WIN`, `PROCESS_LOSS`, and `RULE_VIOLATION`.
- **Skipped setups.** Each blocked candidate, the gate that blocked it, and hypothetical R labelled **Hypothetical**.
- **Timeline.** Morning lock, hourly check-ins, gate rows, journal trades, skipped setups, stand-down. Each row is one stored record.

## 3. Edge states

| Condition | What the desk shows |
|---|---|
| 5-minute volume under the floor | Gate 3 blocked: "Participation under the floor. No new risk." |
| Price through hard invalidation | Cadence line: "Scenario invalidated. Waiting for a new lock." Gates that require the zone stay blocked. |
| `STAND_DOWN` | Strip shows stand-down and the reason. New-risk actions are absent. |
| Replay feed | Badge `REPLAY`. Proxy packs add `PROXY`. GEX line includes `naive`. |

## 4. Desk candlestick

Week 3 draws one figure on Morning Brief and Live Desk, from the replay pack only.

- Pack bars, and the bar under review.
- Locked zone, invalidation, and value area (`VAH`, `POC`, `VAL`).
- Gamma flip, call wall, and put wall when the pack has them.
- Badges on the figure: `REPLAY`, `PROXY` when `isProxy` is true, and `naive` on the gamma levels.

The checklist is the decision. If a mark and a gate row disagree, the stored gate wins and the mark is drawn from the stored levels, not from a second calculation in the client. The figure has no indicator stack, footprint, DOM, or drawing tools. It is absent from stock pages, research pages, and the post-session audit. Research citation charts stay the research charts.

## 5. After the PoC

Phase 2 may add one read-only sentence: SPY or QQQ daily regime from `getRegime`, with `asOf`, visually secondary, with no effect on pills, gates, stand-down, or the figure. Phase 3 may add a paraphrase of stored fields after the lock. The paraphrase is hidden if any number in it differs from the snapshot. Neither phase adds a recommendation, a publication, or a fundamentals note. Neither phase is on these views during Weeks 1–4.
