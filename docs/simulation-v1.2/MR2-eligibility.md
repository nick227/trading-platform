# TradeLoom v1.2 — MR2: deterministic daily simulation eligibility

Review: [MR2 / PR #219](https://github.com/nick227/trading-platform/pull/219).

Depends on [MR1 / PR #218](https://github.com/nick227/trading-platform/pull/218).
This MR adds pure session, clock, observation and outcome rules. It does not submit
orders, update accounts, start jobs, or switch existing producers to the new model.
MR3 commits proposals through the shared accounting/reservation transaction; MR4
removes legacy bypasses and page-triggered execution. Historical and external
execution behavior remain unchanged at this stage.

## Model definition: daily_session_v1

The first executable event is the first exchange opening **strictly after** intent
acceptance. A market order submitted during a session therefore waits for the next
session's opening. Acceptance exactly at the opening also waits. Decisions based on
a completed close cannot execute at that close.

Only daily **opening prices** are execution observations in this model. Completed
daily high/low ranges cannot establish intraday trigger chronology and are never
used to infer a touch, partial fill, or executable quote. This is a daily sampled
simulation, not an intraday brokerage simulator or auction queue model.

| Instruction | Evaluation at an eligible opening |
| --- | --- |
| Market | Propose a full fill at the observed opening price |
| Buy limit | Propose only if open <= limit, at open |
| Sell limit | Propose only if open >= limit, at open |
| Buy stop | Activate and propose at open when open >= stop |
| Sell stop | Activate and propose at open when open <= stop |

The stop instruction predates the event; its trigger and proposed fill are one
modeled opening event. A gap fills at the opening price, never at the trigger.
Intraday stop crossings are unsupported and are not reconstructed from daily bars.
This intentionally limited daily stop behavior must be explained by MR4's existing
order ticket, without promising continuous monitoring. No new strategies or UI
surface are required. Limit/stop comparisons use the existing fixed-point helpers.

## Calendar and clocks

`xnys_2020_2028_v1` reuses the existing holiday and early-close generators behind a
versioned simulation adapter. It explicitly covers 2020–2028, corrects the legacy
Juneteenth treatment for 2020/2021, and includes the January 9, 2025 exceptional
closure. No legacy calendar function is modified. Unsupported dates fail closed;
extending or changing this model's calendar requires explicit version review.

Core opening/closing times are resolved in `America/New_York`, including daylight
saving and early closes. No fixed UTC opening/closing timestamp is used. New Year's
Saturday observation, weekends, holidays and next-year transitions are tested.

`simulationClock({ mode, at })` requires an explicit timestamp and returns an
immutable value. Operational code injects wall time once per evaluation; replay
injects its own time and advances monotonically. Neither the rules nor the replay
clock consult `Date.now()`. A replay order or observation cannot be evaluated using
an exchange clock. These rules contain no database client or portfolio writes.

Admission uses `dailySimulationInstructions` to derive the first eligible opening,
session and DAY close from that clock. Persisted eligibility is revalidated against
the model calendar before evaluation. Callers cannot turn an arbitrary historical
session into eligible execution merely by labeling it as such.

## Immutable observation evidence

`dailyOpeningObservation` accepts a completed `1d` bar with an explicit opening
price, source/revision, adjustment basis, clock mode, observation time and availability
time. Its output includes the calendar/model versions, session, event type and a
content-derived identity. The timestamp on a midnight-labeled daily bar is not
accepted as its completed observation time. There is no close-price fallback when
the opening price is absent.

The evidence separates:

- `eventAt`: the session opening modeled by the price.
- `observedAt`: the completed daily observation's timestamp, at or after session close.
- `availableAt`: first durable receipt for operational simulation; explicitly modeled
  availability for historical replay. It cannot precede observation completion.
- `processedAt`: the caller's injected processing clock, recorded on the proposal.

An adapter must not reset `availableAt` on retries, backdate it to provider publication,
or substitute the time a page was viewed. MR3 must durably retain first receipt and
its immutable snapshot. A source adapter lacking evidence of a completed session
must report missing data; this constructor does not certify source freshness.

The first received snapshot for each symbol/session is canonical. Later corrections
cannot turn an originally ineligible price into a retrospective fill. Conflicting
first snapshots at the same availability timestamp fail closed. Identical duplicates
are harmless. Input order does not affect the result. Old observations, wrong
symbols/modes, unknown versions, tampered evidence and future availability never
produce a fill candidate.

## Late data, cancellation and expiration

Daily data may arrive after the session finishes. The model has a fixed availability
cutoff: **the next actual exchange opening after the price's session**. A first
receipt at or after that cutoff is too late to fill that event. It is not relabeled
as today's price. The cutoff is versioned policy, not a retry count or a per-job
timeout. Weekends, holidays and exceptional closures extend the cutoff naturally.

DAY expiry is the eligible session close, but terminal expiration is finalized only
at that data cutoff. Between close and cutoff, an unconfirmed DAY order remains
pending with `awaiting_data_watermark`. A timely observation can confirm its earlier
eligible opening. If no eligible fill exists by cutoff, the result is expired.
GTC stays pending and may use a later eligible session; it cannot use an opening
whose observation arrived too late. Missing data never causes a fabricated fill or
an insufficient-funds rejection.

Cancellation is explicitly data-contingent in this daily model. A request wins over
observations first received at or after that request, even if they describe an
earlier opening. An eligible observation already durably available before a later
request can win when a delayed processor resumes. Ties favor cancellation. Expiry
finalized before or exactly at a later cancellation request wins instead. This is a
simulation confirmation policy, not a claim of real-world broker cancellation timing.

| Example (Eastern, normal session) | Result |
| --- | --- |
| Accepted Tuesday evening; Wednesday bar arrives Wednesday evening | Candidate at Wednesday open, with delayed processing time recorded |
| Accepted Wednesday 10:00; Wednesday bar later arrives | No Wednesday opening fill; first eligibility is Thursday open |
| Cancel Wednesday noon; Wednesday bar first received Wednesday evening | Cancelled |
| Bar first received Wednesday 17:00; cancel at 17:05; processor resumes Thursday | Eligible candidate precedes cancellation |
| DAY has no usable bar at Thursday open | Expired; later receipt cannot resurrect it |
| GTC misses the cutoff for Wednesday's bar | Pending for a later eligible session |

The processor must evaluate the complete retained canonical evidence for the order
under the shared transaction, not just the latest quote. These ordering rules assume
availability has been persisted truthfully. They cannot repair a consumer that
omits already received observations or forges receipt times.

## MR3 integration boundary

`evaluateDailySimulation` returns a proposal (`fill_candidate`, `pending`,
`cancelled`, `expired`, `unchanged` or `legacy`). A candidate is **not a fill**.
MR3 must enforce claim ownership, compare-and-swap state, cancellation, actual-price
cash/share availability, and accounting/audit/reservation finalization atomically.
It must not blindly write the proposed result. Declared simulation terminal states
and `needs_reconciliation` never reenter evaluation for a new fill. Legacy rows are
identified without guessing their original model.

Operational adapters must admit only internal paper portfolios. Research adapters
must use isolated state. Neither may use these functions to change external order
authorization, bypass broker restrictions, or enable live execution.

## Calendar sources

- [NYSE current calendars and core session hours](https://www.nyse.com/trade/hours-calendars)
- [NYSE 2020–2022 calendar announcement](https://ir.theice.com/press/news-details/2019/NYSE-Group-Announces-2020-2021-and-2022-Holiday-and-Early-Closings-Calendar/default.aspx)
- [NYSE updated 2022–2024 calendar including Juneteenth](https://s2.q4cdn.com/154085107/files/doc_news/NYSE-Group-Announces-2022-2023-and-2024-Holiday-and-Early-Closings-Calendar-2021.pdf)
- [NYSE January 9, 2025 closure announcement](https://ir.theice.com/press/news-details/2024/The-New-York-Stock-Exchange-Will-Close-Markets-on-January-9-to-Honor-the-Passing-of-Former-President-Jimmy-Carter-on-National-Day-of-Mourning/default.aspx)

## Verification and dependency status

Local evidence on 2026-12-02:

- 73 new calendar/clock/eligibility cases pass, also under `TZ=Pacific/Honolulu`
  and `TZ=Asia/Tokyo` with identical expected event times and outcomes.
- 117 targeted cases pass including MR1 and the unchanged legacy calendar suite.
- Full backend/worker regression: 174 files passed, 2 skipped; 1,094 tests passed,
  4 skipped. Three skips are the opt-in migration cases, which pass separately;
  the remaining skip predates this milestone.
- All 3 MR1 database migration cases pass again on the disposable local database.
- Syntax checks pass for each new module. The dedicated CI workflow includes the
  new suites and the legacy calendar checks alongside the MySQL 8 migration gate.

The initial hosted run exposed two date-dependent legacy lifecycle tests: their
fixed November 28 close became stale as the runner clock advanced. Those tests now
pin their fixture clock, and an additional explicit test confirms the original
five-day staleness rejection still applies. The legacy service is unchanged.
All 121 targeted tests pass after this correction; hosted regression is rerun on
the corrected head.

MR1's [MySQL 8 contract/migration run](https://github.com/nick227/trading-platform/actions/runs/46924935577)
passed, as did its hosted backend/worker and AI contract jobs. Integration into main
is still gated by the [frontend verification failure](https://github.com/nick227/trading-platform/actions/runs/46923638144/job/143612207039).
Three failing Alpha Engine frontend tests were reproduced locally; the entire app
tree and package manifests are unchanged from base commit `2b6659b`. MR2 remains
stacked on MR1 until that independent gate is resolved; it does not bypass or weaken
the release checks and contains no unrelated frontend fixes.
