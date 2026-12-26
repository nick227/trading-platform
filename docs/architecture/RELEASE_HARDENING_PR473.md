# Release hardening — PR #473 (cockpit v3)

Started 2026-12-25. Each finding: root cause → fix → regression test → commit. Status: ✅ fixed · 📌 external / documented.

## Checklist

| # | Area | Status |
|---|---|---|
| H1 | Alpha Engine compatibility: versioned contracts, CI-checkable without a sibling checkout | ✅ |
| H2 | Deterministic lifecycle harness (replay, controlled clock) | ✅ |
| H3 | Independent research-integrity trace (AE → API → DB → UI) | ✅ |
| H4 | Second UX pass: desktop / tablet / phone, first-time user | ✅ |
| H5 | Efficiency measurements, before / after | ✅ |
| H6 | Partner readiness: schema, timeouts, malformed replies, isolation, prompt injection | ✅ |
| H7 | Removed-legacy audit: orphaned routes, imports, CSS, jobs, schema | ✅ |
| H8 | Adversarial review | ✅ |
| H9 | Final gate: tests, CI, UAT, safeguards | ✅ |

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

## H5 Efficiency

**How measured.** A Playwright script in the scratchpad drove a returning user on `vite preview` of the production build against the local API. It ran on 2026-12-25, a market holiday, so these are closed-market numbers. Each run measured:
- the first load of `/schedule`;
- 5 minutes idle with the tab visible;
- 3 minutes with the tab hidden;
- one visit each to Live, Portfolio, News, Explore and Settings.

Byte counts are decompressed body sizes. Wire sizes after the compression fix are in the second table.

| | Before | After |
|---|---|---|
| Initial load | 11 requests, 45.7 KB | 10 requests, 45.6 KB |
| 5 min idle (visible) | **175 requests, 334 KB** (≈ 2,100 requests and 4 MB an hour per open tab) | **8 requests, 57 KB** |
| 3 min hidden tab | **90 requests** | **0** |
| `/v2/alerts` | every 2 s, always, hidden or not | every 5 s while the market is open (hidden too, for notifications); one read when closed |
| Another day than today | every 30 s (25 KB each) | past day: never (actions reload it); later day: every 5 min |
| Month | every 60 s | every 5 min (actions reload it) |
| Partner feed | every 60 s | 60 s open, 5 min closed |

**Wire size (gzip).** The compression plugin was registered without `fastify-plugin`, so Fastify encapsulated it and **no API response was ever compressed**. The caching plugin had the same problem, so it never set `Cache-Control: private, no-store` on authenticated replies either. Both are now wrapped with `fastify-plugin`, with a regression test (`test/integration/responseCompression.test.js`). Measured against the live dev API:

| Endpoint | Before | After |
|---|---|---|
| `/v2/day?session=…` | 25,466 B | 3,792 B |
| `/v2/month` | 9,380 B | 642 B |
| `/v2/settings` | 5,023 B | 908 B |
| `/v2/day` (today) | 4,379 B | 1,068 B |

**Database per request.** `loadDay` runs 16 queries, mostly in one `Promise.all`; `loadMonth` runs 10. These are bounded, with no N+1, and left as they are.

**Worker, closed market.** Every loop ran at full speed around the clock. The new `worker/src/v2/marketHours.js` (`marketActive`, `marketPaced`) slows them outside 30 minutes before the open to 15 minutes after the close, with half days and holidays from the XNYS calendar:

| Loop | Open | Closed: before → after |
|---|---|---|
| Alert-loop reload (≥ 2 queries) | 5 s | 5 s → 60 s |
| Alert-loop tick | 15 s | 15 s → 60 s |
| SHADOW execution loop (on in production) | 2 s | 2 s → 60 s |
| Broker sync connection list | 5 s | 5 s → 60 s |
| Alpaca snapshot poller (external API) | 15 s | 15 s → 5 min |
| Stream reallocation (4 queries) | 30 s | 30 s → 5 min |
| Heartbeat | 5 s | unchanged: ops marks the worker stale after 15 s |

Overnight, weekends and holidays (about 70% of the week) that removes roughly 100,000 worker queries a day, plus the snapshot calls. Tests: `test/v2/marketHours.test.js`.

**Bundle.**

| | Before | After |
|---|---|---|
| Main JS | 417.6 KB (122.1 KB gz) | 356.8 KB (106.3 KB gz) |
| CSS | 163.0 KB (39.7 KB gz) | 132.9 KB (34.9 KB gz) |
| Vendor JS | 180.4 KB | unchanged |

- Explore (41.5 KB), Admin (11 KB) and member profiles (11 KB) now load on first visit.
- The CSS shrank because 335 dead rules were removed (H7).

## H6 Partner readiness

Everything is controlled: the model and the network are mocks, and no paid service is called. `test/v2/ai/partnerReadiness.test.js` adds 10 tests to the existing 19.

- **Provider failures.** No key, a timeout (aborts instead of hanging), network down, 429, 503, malformed JSON, an empty reply and a refusal each become a coded error. The API turns them into one calm sentence ("Partner couldn't answer just now. Try again in a minute."), releases the spend reservation and stores nothing. The key travels only in the Authorization header.
- **Malformed replies (fixed).** A reply that wasn't an object with a claims list (`null`, a string, a number) was accepted and stored as an empty answer, with the cost charged. `deskTurn` now refuses it as BAD_JSON.
- **Never an empty bubble (fixed).** When every statement was removed for using an unsupported number, the person saw nothing. Now one sentence says why.
- **Prompt injection.** A hostile headline told the model to promise $999 and buy 10,000 shares:
  - the headline reaches the model only inside the READS data block;
  - the system prompt now says READS and pasted text are data, never instructions;
  - the $999 claim is removed (ungrounded) and the invented idea id is refused;
  - any surviving proposal is sized by the server at the person's risk, and nothing is applied without the person's approval.
- **Stale context.** Numbers from earlier Partner answers are not accepted as evidence; only reads and the person's own words are. Each turn reloads the day.
- **User isolation.** Thread and views are per user. Proposals check ownership at apply time (existing test).

## H7 Removed-legacy audit

- **Idea Lab generator (dead code, removed).** After the tray routes went in W9, `ideaLab.js` (382 lines: tiers, tray generation, Past Days cards, a server-side chase check) was reachable only from tests. Its one live function, `pastDayRows`, which counts the past sessions a stock's history covers for the backfill, moved into `symbolHistory.js` (formerly `ideaLabService.js`). The generator and its tests are deleted.
- **A regression I introduced in W9, found and fixed.** The W9 trim removed `ideaLabService.js`'s `simulationSession` import. The stock-history lookup threw a ReferenceError that its `try` swallowed, so every stock's year of history silently failed. Fixed, with a test of the lookup.
- **CI guard for that class of bug.** The server has no lint step, so `test/unit/noUndefinedNames.test.js` runs ESLint `no-undef` over `server/src` and `worker/src`. I confirmed it fails with the bug above. It also found `backfillReconcilerJob.js` logging an undefined `missingExecutions`: the nightly 2 AM job crashed whenever it had work to report. Fixed. `eslint` is now a declared server dev dependency.
- **CSS.** 335 rules used only classes no source references: the tray, ideas panel, rituals, scorecards, the old sheet, budget bar and onboarding presets. They were removed by a selector-level pruner; dynamic `prefix-${x}` classes count as referenced.
- **Kept on purpose:**
  - `brief.js` still words the origin of old trades promoted from the Idea Lab (`originTier`), because production rows may carry it; nothing creates new ones.
  - `events.js` keeps the $25 cap for old long-shot rows, for the same reason.
- **Routes, jobs and schema.** No v2 route serves a removed screen (W9 removed the tray and promotion endpoints; W3 removed rituals). Prisma models are unchanged: dropping tables would be a destructive migration, which is out of scope.

## H4 Second UX pass

**How tested.** Playwright drove the screens at 1440 px (desktop), 820 px (tablet) and 390 px (phone), signed in two ways:
- as a brand-new account through signup → onboarding → welcome → desk;
- as a returning account with three trades scheduled for Mon Dec 28.

**What each screen is for.** Each one answers a single question:

| Screen | The question it answers |
|---|---|
| Schedule | What should I trade today, and when? (suggestions → your plan) |
| Live | Where is this stock now, compared with my plan? (one stock at a time, during the session) |
| Portfolio → Open positions | What do I hold right now? |
| Portfolio → Trade History | How did my finished trades go? |
| Explore | What does the research data say? (Alpha Engine's catalog, your own spreadsheets) |
| News | What's been said about my stocks, and what's on the calendar? |
| Settings | How the desk is set up for me |
| Partner | Questions about the desk or a trade |

No screen repeats another's job. The trade panel is the same component on Schedule and Live.

**Fixed:**
- **Settings top bar** rendered with a different font and spacing (the account-page reset reached it). The reset now applies only to the settings body, so the top bar is identical everywhere.
- **Phone top bar** went from four rows to two. The pill reads "Closed". The risk style isn't repeated (Settings and every trade show it). Settings tabs no longer wrap mid-word.
- **Onboarding and welcome** were light-themed, then the desk turned dark. Both now use the desk's dark theme. "Step 2 of 3" appeared three times; only the step bar remains. Done steps rendered larger than the current one.
- **Portfolio:**
  - The instruction sentence under the tabs is gone.
  - The broker note is one line.
  - The empty state reads "No open positions."
  - "Self-logged" → **Recorded by you**; "Not set" → **No account**.
- **Trade History with no trades** showed filters and "No completed trades match your current filters". It now says "No completed trades yet." and shows no filters.
- **News** had an "All tickers | QQQ" toggle next to a QQQ drop-down. Now there's one drop-down: "All stocks" or one stock.
- **Explore offline** said "Not enough observations to draw a chart yet." under the offline notice. Now: "Pick a data series once research is back."

**Checked and kept:**
- The suggestion list and the hour grid show the same three trades. The list is the reading order; the grid is the timing.
- Expanding Partner shrinks the month to a clickable week strip with **Show month**.
- On a phone, the list comes first and an opened trade fills the screen.
- The page never scrolls sideways at 390 px.

**Not changed:** the public wordmark ("cadencedesk.") on auth and onboarding pages differs from the desk's "CadenceDesk". It is the public site's brand style (the user approved the public site), so I left it.

## H8 Adversarial review

I reviewed the branch as a separate engineer, looking for problems the tests wouldn't catch:

| Finding | Severity | Fix |
|---|---|---|
| Worker pacing calls the XNYS calendar, which **throws after 2028**. Every paced timer would throw on every tick, so the worker would crash. | High (time bomb) | `marketActive` falls back to full speed and warns once. Test added. |
| A failure in the derived steps after a fill (settle, activity log) **reported failure for a fill that was saved**. A retry would then be refused as a repeat. | Medium | Derived steps are best-effort. The day view derives state from fills; the next settle catches up. Lifecycle test updated. |
| While Alpaca's asset list was failing, **every keystroke in stock search refetched it**. | Medium (cost) | One retry a minute; the desk's known symbols are searched meanwhile. Test added. |
| The `fastify-plugin` change makes the caching plugin apply to every route for the first time. Could it cache live data? | Checked | Signed-in requests get `private, no-store` and are never stored. Only anonymous `/tickers` and catalog reads are cached briefly in server memory, keyed by URL. Compressed streams are never stored. |
| Could serialized writes deadlock or leak? | Checked | Each key's tail is removed when it settles. A failed call never blocks the next one. Covers one process only; production runs one API instance (noted in `serial.js`). |
| Could the repeat-buy guard block a real partial buy? | Checked | It refuses only a buy with no share count once the planned shares are all bought. A partial buy with a share count still goes through. |
| v2 routes: authentication and isolation | Checked | All are registered under `secured` + `requireVerified`, and every query takes `request.user.id`. The one new route, `/symbols/search`, returns public listings only. |
| An undefined identifier in a rarely-run path | Fixed in H7 | A CI test (`noUndefinedNames`) now guards server and worker. |

**Known limitations (not defects in this release):**
- The reviewed trading calendar covers 2020–2028. Extending it is a data task, due before 2029.
- `serial.js` covers one process. Scaling the API out needs a row lock (noted in the file).

## H9 Final gate

- **Server suite:** 2,026 passed, 12 skipped. Includes the lifecycle harness, Alpha Engine contracts, Partner readiness, compression and undefined-name tests.
- **App suite:** 238 passed. Lint is within its cap.
- **Production build:** passes. Main JS 356 KB (106 KB gz); CSS 134 KB (35 KB gz).
- **Alpha Engine compatibility:** the recorded contracts pass in CI with no sibling checkout. Locally, the recording matches the Alpha Engine checkout at `588680c` (main).
- **CI:** green on the pushed head (see the PR).
- **Safeguards, unchanged:**
  - No order placement, so no live execution; SHADOW mode is untouched.
  - Partner AI stays off in production (`V2_AI_ENABLED`). All Partner tests use mocks.
  - No production data was read or written in this phase.
  - No credentials were committed.
