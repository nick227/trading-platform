# Release hardening — PR #473 (cockpit v3)

Started 2026-12-25. Each finding: root cause → fix → regression test → commit. Status: ✅ fixed · 📌 external / documented.

## Checklist

| # | Area | Status |
|---|---|---|
| H1 | Alpha Engine compatibility: versioned contracts, CI-checkable without a sibling checkout | ✅ |
| H2 | Deterministic lifecycle harness (replay, controlled clock) | ✅ |
| H3 | Independent research-integrity trace (AE → API → DB → UI) | ✅ |
| H4 | Second UX pass: desktop / tablet / phone, first-time user | |
| H5 | Efficiency measurements, before / after | |
| H6 | Partner readiness: schema, timeouts, malformed replies, isolation, prompt injection | |
| H7 | Removed-legacy audit: orphaned routes, imports, CSS, jobs, schema | |
| H8 | Adversarial review | |
| H9 | Final gate: tests, CI, UAT, safeguards | |

## H1 Alpha Engine compatibility

**Failing test.** `test/clients/engineOutputs.test.js` failed when `alpha-engine` was checked out beside TP; CI skipped it.

**Root cause.** The desk's own Alpha Engine reads (`fetchDayplan`, `fetchSetupOutcomes`, `fetchEarnings`) sit outside `engineClient`, so they were never part of TP's output map. Alpha Engine had declared their outputs (`daytrade_dayplan`, `daytrade_setup_outcomes`, `daytrade_earnings`, `daytrade_setup_replays`, `intraday_bars`), and TP's snapshot was missing all five. So the cockpit's most important integration had no contract on TP's side, and the only check ran on one developer's machine.

**Real compatibility problem found.** Alpha Engine's status rule is that experimental outputs never feed application paths, and `daytrade_dayplan` and `daytrade_setup_outcomes` are `experimental`. TP now declares the desk's use of them as **display**: suggestions and alerts a person acts on, plus SHADOW records that never reach a broker. A test refuses to declare them as application use. Automation (intent `auto`) must not act on them until Alpha Engine promotes the day plan (alpha-engine `docs/contracts/OUTPUTS.md` §5); this is recorded in `engineOutputs.js`.

**Fixes.**
- `scripts/contracts/record_alpha_engine.py` records the contracts with Alpha Engine's own code: synthetic bars, no network, no production data. Output is deterministic; two runs give identical bytes. It writes `server/test/fixtures/alpha-engine/`:
  - `outputs.v1.json`: the inventory, plus the day-trading universe, the menu and the earnings window, with the Alpha Engine commit it was recorded from.
  - `dayplan.v1.json`
  - `setup-outcomes.v1.json`
  - `earnings.v1.json`
- `V2_ENGINE_FETCHES` in `engineOutputs.js` names each desk read with its contract version, endpoint, outputs and use. `dayplanIngest.js` and `marketContext.js` take their version constants from it, so there is one source.
- `test/clients/alphaEngineContracts.test.js` runs in CI with no sibling checkout. It checks:
  - the inventory snapshot equals the recording;
  - the universe and menu match (otherwise earnings would 422 for every stock);
  - the "None in 90 days" wording matches the 90-day window;
  - the recorded payloads parse, contain no look-ahead and render without NaN or invented prices;
  - unknown versions are refused.
- The sibling-checkout test now compares the **recording** to the live inventory and tells you to re-record when they differ.

**Defects the contract tests exposed.**
- `ingestOutcomes` stored the planned entry as `entryPrice` for setups that never triggered (`o.fill ?? o.entry`). Now it stores no entry price without a trigger.
- The "In past tests" line said "No test results" for a setup tested on 34 days that never traded. It now says so plainly.
- At micro risk the track record rounded $0.20 to "+$0"; amounts under $10 now show cents.

**Known naming difference (kept).** Alpha Engine labels outcomes `basis: "sip_final"`; TP stores them under `sip_official`, which is part of its unique key. Renaming would duplicate rows, so it is left as is and noted here.

## H2 Deterministic lifecycle harness

`server/test/v2/lifecycleReplay.test.js` is a **test facility only**: nothing in it is reachable from the app, and there is no sample mode. It replays one session (Monday 2026-12-21) with:
- Alpha Engine's recorded plan (`dayplan.v1.json`);
- fixed price paths fed through the worker's real alert loop;
- a controlled clock.

Every run produces the same alerts, fills, states, review and totals. It uses the same in-memory database stand-in as the other v2 tests, and the real services:
- `ingestDayplan`, `loadDay`, `pickSuggestions`
- `planFromIdea`, `setState`
- `createAlertLoop`
- `recordFill`, `checkIn`, `undoLastFill`
- `reviewOf`, `loadTradeHistory`, `loadTradeDetail`, `loadPortfolio`

**Full lifecycle (one test, 11 checkpoints).** The plan is received and frozen before its window. The suggestion is offered as a condition ("Above $681.90"); the Morning Breakout has no price before the opening range. The user schedules with their own amount, and the shares are sized from $10 ÷ $0.21. The trade waits, then the trigger fires (window_open → trigger, and the block is not bought automatically). Then "I bought" → holding → the target alert (still held) → "I sold" → closed → check-in. The day review's P&L is exactly (sell − buy) × shares, with R checked and the sale classed as at the target. Trade history shows one trade with the same realized P&L. Portfolio shows nothing held. Another user sees nothing and cannot write to it.

**Unfavourable and failure paths (14 more tests):**
- **Expiry:** the trigger never comes, the window closes, the block is done with nothing bought, and it is not suggested again.
- **Losing trade:** the stop alert fires, P&L is negative, the sale is classed as a stop, and history agrees.
- **Prices:** delayed prices never trigger; stale prices are reported once.
- **Missing data:** a missing plan gives no suggestions and none are invented; a Morning Breakout without opening-range bars never triggers.
- **Duplicates:** a repeated schedule, buy, sell, check-in or re-ingest changes nothing, and a changed plan re-sent by Alpha Engine cannot rewrite a published one.
- **Refresh and restart:** refreshing the day gives an identical answer; a worker restart mid-session never repeats an alert.
- **Partial failures and undo:** a write that fails part-way is covered (below); undoing a sale reopens the trade and clears its check-in.
- **Impossible fills:** prices far from the plan, future times and a sale before the buy are refused.
- **Calendar and clock:** on the Christmas holiday only Monday's plan is fetched; close-out follows the half-day bell and daylight saving.
- **Concurrent double submission:** two simultaneous "I bought" requests record one buy; two simultaneous "Add to schedule" requests make one trade.

**Defects the harness found and fixed:**
1. **Double click doubled the position (high).** Two simultaneous "I bought" requests both read "no shares held" and both wrote a full-size buy. Two simultaneous "Add to schedule" requests made two trades.
   - Fix: `server/src/v2/serial.js` runs writes that share a key one at a time: per trade for fills, check-in, stop moves, edits and state changes; per user and suggestion for scheduling. A repeated buy now gets "This buy is already recorded".
   - In the browser, `useAction` also ignores a second click while a request is in flight, using a ref so it holds before React re-renders.
   - Scope: one API process, which is how production runs. The file says what to switch to if the API is scaled out.
2. **A failed write left a bought trade looking unbought (high).** `recordFill` wrote the fill, then the activity log, then the state. If the log write failed, the state stayed "waiting to buy" while shares were held.
   - Fix: the state is written straight after the fill, and the activity log is best-effort.
   - The day view also shows the state the fills imply, so even a lost state write never misleads, and the next write repairs storage.
3. **Flaky shell test.** Lazy-loaded routes sometimes took longer than the default 1 s of `findBy*` on a loaded runner. Async queries now wait up to 4 s.

**Observation for H4.** A trade the person records themselves, with no broker connected, is classified `unspecified` / `self_logged`, which is correct: the desk cannot know which account it was. Portfolio's filter shows that environment as "Not set", which is unclear (see H4).

## H3 Research integrity

**Method.** I printed every sentence the desk generates for the real Monday 2026-12-28 plan (9 setups, copied read-only from production into the dev database) and checked each number against Alpha Engine's definition in `app/daytrade/{dayplan,evaluate,setups}.py`. No backend number was accepted on trust.

**Verified correct:**

| Shown | Source | Check |
|---|---|---|
| Buy price ("Above $740.48") | AE `rules.entry.price` = previous high + 1¢ | 740.47 + 0.01 ✔ |
| Stop | AE `rules.stop.price` = entry − ¼ × typical range | 740.48 − 2.41; 9.6372 / 4 = 2.41 ✔ |
| Target | AE `rules.goal.price` = entry + 2 × risk | 740.48 + 4.82 = 745.30 ✔ |
| Window ("9 AM – 1:30 PM CT") | AE `window_start` / `window_end` (UTC) | 15:00Z / 19:30Z in December ✔ |
| "Tested on 254 past days" | `backtest.stock_days` | ✔ |
| "would have triggered 214 times" | `backtest.n` (resolved triggers) | ✔ |
| "22% would have reached the target" | `backtest.goal_rate` (not `hit_rate`) | ✔ |
| "+$2.39 on a $100 risk" | `backtest.avg_r` × the person's amount; AE's R already subtracts $0.02/share | ✔ |
| "has not shown a reliable edge" | `verdict = no_proven_edge`; `backtest.validated` is always false | ✔ |
| Morning Breakout prices | measured from the first 5 minutes of IEX bars, never published in advance | ✔ |
| "Next 5 days" on Live | AE `price_range` (production), labelled "(forecast)" | ✔ forecast vs history kept apart |

**No look-ahead.** Alpha Engine builds a plan only from sessions before it (`before=session`; `as_of_session < session`), and refuses to publish without the previous session's bars. TP freezes predictions at ingest and never rewrites them (tested in H1/H2).

**Defects found and fixed:**
1. **Wrong session name (medium).** "Yesterday's high" was shown for Monday's plan, whose level is Thursday 12-24's (a half day). It now uses the real previous trading session: "Thursday's high" after a weekend or holiday, "yesterday's" mid-week. The setup names became "Back Above Previous Day's High / Low".
2. **Misleading precision (medium).** "Since going live: 2 trades, averaging +$199" presented a 2-trade average as a record. Below Alpha Engine's live threshold (`promotion_rule.min_n`, 30) it now reads "2 trades so far (averaging +$199 on a $100 risk). That is too few to judge; Alpha Engine waits for 30."
3. **Costs not stated.** The track record now says "after trading costs", which is true because AE subtracts $0.02 a share.
4. **Morning Breakout measured too early (high).** The opening range was accepted with 3 of its 5 bars. If the last minute's bar wasn't stored yet at 8:35, the high or low could be missed, and the entry and stop would be wrong for the whole session. Now the range waits for its last minute's bar, or a 2-minute grace for a minute with no IEX trade. The existing test that filled at 8:35:05 from three bars showed the old behaviour.
5. **Morning Breakout sized at the wrong amount (high).** When the levels arrived, the trade was sized at the risk-style amount, ignoring the amount the person chose on the Trade screen. It now uses the chosen amount.
6. **"None in 90 days" claimed without coverage (medium).** The earnings cell said "None in 90 days" whatever the age of the calendar. It now says "None before <last covered date>" (from AE's `window`), and hides the cell when the calendar is more than a week old.
7. **Missing-plan message false after the open or for later days (medium).** "Today's suggestions appear before the market opens" was shown at 10 AM, and for future days. Now it reads:
   - "Today's suggestions arrive before the open" before the open;
   - "Today's suggestions didn't arrive" after it;
   - "Suggestions for this day arrive after the previous day's close" for a later day.

**Noted, not changed:** `SetupPrediction.frozenAt = min(publishedAt, windowStart)`. If Alpha Engine ever published after a window opened, this would understate when the row was frozen. No screen reads it. It is kept for schema compatibility and noted here.
