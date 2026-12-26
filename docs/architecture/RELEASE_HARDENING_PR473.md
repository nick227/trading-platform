# Release hardening — PR #473 (cockpit v3)

Started 2026-12-25. Each finding: root cause → fix → regression test → commit. Status: ✅ fixed · 📌 external / documented.

## Checklist

| # | Area | Status |
|---|---|---|
| H1 | Alpha Engine compatibility: versioned contracts, CI-checkable without a sibling checkout | ✅ |
| H2 | Deterministic lifecycle harness (replay, controlled clock) | ✅ |
| H3 | Independent research-integrity trace (AE → API → DB → UI) | |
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
