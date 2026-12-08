# Alpha Engine integration: decision record

**Status:** accepted, 2026-12-07. **Evidence:** `ALPHA_ENGINE_UTILIZATION_AUDIT_2026-12-07.md`.
**Plan:** `ALPHA_ENGINE_ROADMAP.md` (P0–P8).

## Decision

**Alpha Engine measures; Trading Platform interprets and applies application policy.**

| Alpha Engine owns | Trading Platform owns |
|---|---|
| Market data (bars, session close, simulation observations, macro vintages) | Tradability: which symbols bots and portfolios may trade (`CoreSecurity`, fleet defaults) |
| Every quantitative calculation (ranges, regime, base rates, screens, forward evaluation, grades) | Simulation, fills, accounting, risk *policy* |
| The research record (studies, syntheses) and its build | AI interpretation, publication and the provenance of what it used |
| Security identity and research coverage | Presentation, including the Alpha Engine output console |

## Calculation vs finding

Every Alpha Engine output belongs to one family. The two families are never presented or consumed as each other.

| | Calculation | Finding |
|---|---|---|
| Produced by | Repeated computation per security or session | An experiment or completed investigation |
| Time anchor | Observation time (`as_of_session`, or a dataset vintage) | Study period |
| Can be | Stale | Superseded (never stale) |
| Consumers | Application and research | Research only |

Calculation statuses:
- `production`;
- `shadow` (never consumed);
- `experimental` (lab method; research context only, labelled);
- `internal`;
- `legacy` (frozen, pending verified retirement);
- `retired`.

## Where this is enforced

- **Alpha Engine inventory:** `alpha-engine/app/contracts/outputs.py`.
  - Served at `GET /api/outputs` (`alpha-engine-outputs/v1`); spec at `alpha-engine/docs/contracts/OUTPUTS.md`.
  - Its tests require every served path to be declared.
  - They also check that findings and non-production methods have no application consumers.
- **Trading Platform method map:** `server/src/clients/engineOutputs.js`. Each `engineClient` method is mapped to:
  - the outputs or views it reads;
  - its use: `application`, `research`, `display`, `admin` or `operational`.

  `server/test/clients/engineOutputs.test.js` requires:
  - **Completeness:** every method is mapped.
  - **Application reads:** application methods read only production calculations, unless marked
    `pendingRetirement`.
  - **Findings stay out of application paths.**
  - **Agreement:** the snapshot matches Alpha Engine's inventory when `alpha-engine` is checked out beside, or when
    `ALPHA_ENGINE_CHECKOUT` points to it.

## Consumer rule

- **Application paths** (simulation, fills, valuation, risk, the active universe) consume only `production`
  calculations.
- **Research paths** may read any output. Every item offered to, or cited by, an analyst carries:
  - family;
  - class;
  - status;
  - time anchor.

  Recorded from P3.
- **Display** of an output shows its time anchor. It never presents a finding as current data, or a calculation as a
  study.

## Constraints during the roadmap

- **Simulation behaviour and safeguards are unchanged:**
  - paper only;
  - risk defaults;
  - locked research decision policy;
  - holdout lock;
  - budgets and flags;
  - append-only accounting.
- **Duplicated calculations** are audited (P7), not replaced.
- **Regime timing** is compared in shadow (P4). It is not switched.
- **Legacy surfaces** are removed only after dependency verification (P5). Zero traffic alone is not proof.
- **Community, Analysts and Research presentation** are not modified by this initiative.

## Session record and engine availability (P1)

- **Engine health comes from the session record** (`alpha-engine-session/v1`):
  - Trading Platform reads it through `engineClient.getSessions`, `getLatestSession` and `getSession`.
  - It is served at `/api/alpha-engine/public/sessions`, `/api/alpha-engine/public/sessions/latest` and
    `/api/alpha-engine/public/sessions/:date`.
- **Legacy run-health endpoints:** `/api/predictions/runs/latest` and `/api/system/data-health` are deprecated.
- **Availability** is classified by `server/src/services/alphaEngineSessions.js`:

  | State | Meaning |
  |---|---|
  | `initializing` | 503 from Alpha Engine while it verifies its database after a deploy; not a failure |
  | `failed` | Alpha Engine refused to start |
  | `unreachable` | Connection refused or timed out |

- **Regime lag** is reported next to the latest session:
  - It compares the SPY `MarketRegime` row (the snapshot the `trend_filter` rule reads) with Alpha Engine's newest session.
  - The snapshot job runs at 21:15 UTC, before Alpha Engine ingests the session at 22:00 UTC, so it is normally one
    session behind.
  - This is reporting only. Comparing timing is P4's shadow work; the simulation's regime source is unchanged.

## Security identity and coverage (P2)

Alpha Engine owns **identity** and **research coverage** (`alpha-engine-securities/v1`, `/api/securities`):
- canonical symbol, aliases and kind (company, ETF, index, future, crypto);
- name, GICS sector and issuer CIK;
- history, latest observation, calculations, fundamentals, research and monitoring.

Its identity reference is `alpha-engine/config/securities.yaml`.

Trading Platform owns **tradability**. Its flags are reported beside Alpha Engine's and never merged with them:

| Flag | Owner | Source |
|---|---|---|
| `directory.listed` | Alpha Engine | Identity and research coverage |
| `monitoring.monitored` | Alpha Engine | Market-data tiers, live bars |
| `tradingPlatform.simulationEligible` | Trading Platform | `simulationConfig().tradableSymbols` |
| `tradingPlatform.stocksDirectory` | Trading Platform | `CoreSecurity` |

None implies another.

**Where to find it:**
- **Served at:** `/api/alpha-engine/public/securities` and `/api/alpha-engine/public/securities/:symbol`.
- **Canonical symbols:** `normalizeSecurity` resolves aliases with `SECURITY_ALIASES` (for example BRK.B, BRK/B and
  BRKB become BRK-B). The duplicate `BRKB` catalog and CIK entries are removed.
- **Kept in step by a test:** `server/test/unit/securityIdentity.test.js` checks Trading Platform's aliases, catalogs,
  ETF kinds and CIKs against Alpha Engine's identity when `alpha-engine` is checked out beside.
- **Display strings unchanged:** Trading Platform's catalog names and sector labels (for example "Healthcare") feed
  analyst prompts and Stocks pages, so they are left alone here. Alpha Engine's GICS names are canonical.

## Evidence provenance and observed use (P3)

**Contract:** `tradeloom-evidence-usage/v1`.

**Code:** `server/src/services/evidence/evidenceProvenance.js` and `evidenceUsage.js`.

Every piece of Alpha Engine evidence and every decision input is recorded against the Alpha Engine outputs it came from.
Each output is recorded with its family, class, status and time anchor. The anchor is set by the class:

| Class | Anchor | Example |
|---|---|---|
| `session_calculation`, `forward_evaluation` | `as_of_session` | regime for 2026-12-04 |
| `reference_dataset` | `vintage` | base-rate table built 2026-05-27 |
| `study`, `synthesis` | `study_period` | a finding; its status is the verdict (supported, unsupported…) |

A record built from several outputs keeps each part separately. For example, "ranges and base rates" is a production
range as of the session plus the base-rate table with its vintage. Views (the company dossier) name their parts.

**What is recorded (additive; no decision, prompt or evidence selection changed):**

| Record | Where | Since |
|---|---|---|
| What a research run was offered (per item: ref, kind, outputs) and which refs it cited | `ResearchRun.evidence` (new nullable JSON column) | P3 |
| Outputs behind a citation | `ResearchLedgerEvidence.provenance.outputs` | P3. Older citations are inferred from their `sourceRef` and marked `inferred` |
| Alpha Engine outputs a scheduled bot evaluation reads | `BotEvaluation.details.inputs` | P3 |

Evaluation inputs are **declared** per evaluation kind (`basis: 'declared'`), with the as-of actually in force:
- the evaluated session, for bars and closes;
- the regime snapshot's own `asOf`, for rule bots (read only by the `trend_filter` rule; it can lag the session; see P1).

They are not traced per read.

**Observed use:** `GET /api/alpha-engine/public/usage?sessions=10` returns, per session and per Alpha Engine output:

| Count | Definition |
|---|---|
| `offered` | Research runs whose evidence pack included the output |
| `cited` | Evidence first cited by an analyst |
| `declared` | Scheduled evaluations whose declared inputs include the output (by design; renamed from `applied` in P4) |
| `observed` | Alpha Engine reads actually made, per UTC day (P4; see below) |

- Every production or shadow calculation and every finding is listed, so an unused output shows as zero.
- It returns counts only, with no user, bot or portfolio identities.
- Sessions before P3 show `withEvidenceRecord: 0` and `withInputs: 0` rather than guessed values.

**Known gap:** Alpha Engine findings do not yet publish a study period, so the anchor carries the sample size and says
so. The P6 research build manifest supplies it.

## Scheduling, readiness and execution history (P4)

**Contract:** `tradeloom-schedule/v1` at `/api/alpha-engine/public/schedule`.

**Code:**
- `server/src/jobs/jobGraph.js`, `jobRuns.js`, `scheduledResearch.js` and `regimeTimingShadow.js`;
- `server/src/clients/engineReadMeter.js`;
- `server/src/services/scheduling/scheduleReport.js`.

### Declared dependencies
`JOB_GRAPH` lists each scheduled job with:
- its time;
- the Alpha Engine outputs it requires for the session;
- other sources it reads itself;
- its gate and retry policy;
- whether it can change a simulated decision.

Alpha Engine states availability per output (`readiness` in `alpha-engine-session/v1`):
- `ready`, `on_request` and `artifact` count as available;
- `pending`, `failed` and `not_tracked` do not.

Trading Platform decides what each job requires.

| Job | Gate | Requires from Alpha Engine | Decides |
|---|---|---|---|
| `ai_fleet_open` (9:50 AM ET) | clock | `session_close` | simulation |
| `regime_snapshot` (4:15 PM ET) | clock | `market_regime` | simulation (`trend_filter` rule) |
| `ai_fleet_close` (6:30 PM ET, repeat 8:30 PM ET) | clock | `daily_bars`, `session_close`, `market_regime` | simulation |
| `research_workflows` (7:30 PM ET) | **readiness**, 5 attempts 30 min apart | `daily_bars`, `market_regime`, `price_range`, `strategy_forward_evaluation`, `expectation_grades`, `base_rate_table`, `directional_hypotheses` | — |
| `original_source_research` (7:30 PM ET) | clock | none; SEC filings fetched at run time (optional issuer lookup) | — |
| `regime_timing_shadow` (after the analysts' readiness) | readiness | `market_regime` | — (observational) |

- **Simulation jobs keep their clock.** P4 reports their dependencies and records their executions; it does not move
  or gate them.
- **Only research waits.** Waiting means bounded retries. A job that runs out of attempts records `gave_up` with the
  outputs still missing.
- **Original-source research does not wait for Alpha Engine.** It runs at its time for the exchange session, even when
  Alpha Engine is late or down. A direct `runResearchWorkflows` call with Alpha Engine unavailable still runs it.
- **Out of this graph, with their own cadence:**
  - Alpha Engine's nightly lifecycle and publisher;
  - the server's market-data and simulation loops;
  - the worker's bot engine and order loop;
  - the Session Desk, which does not call Alpha Engine.

### Execution history
`ScheduledJobRun` gets one row per attempt:
- `running`, `completed`, `skipped`, `failed`, `waiting` or `gave_up`;
- with session, attempt, reason, the readiness seen, a bounded result summary and duration.

Recording never changes a job's result or error.

### Analyst outcomes
Research history rows classify each analyst's result (`jobs/researchOutcomes.js`), so a quiet night is not mistaken
for a failure:

| Outcome | Meaning | Examples |
|---|---|---|
| executed | ran and published or recorded research | `published`, `completed` |
| abstained | reviewed new material and intentionally declined to publish | `rejected`, `insufficient_evidence`, `not_published_no_substantive_change` |
| no_new_evidence | nothing new from its sources since its last run | `skipped_no_new_evidence`, `no_new_filing`, `no_new_macro_releases` |
| paused | discipline paused or disabled by configuration | `paused_discipline_redesign` (AD1 roster) |
| not_scheduled | not its day and nothing due | `skipped` |
| blocked | a guard stopped it before any work | `budget_blocked`, `skipped_no_provider` |
| failed | an actual execution error | `error`, `failed` |

Original-source research (Eleanor, Maya, Adrian, Victor, Claire, Julian) reads SEC EDGAR and official macro releases at run time.
Its Alpha Engine reads (security metadata, Victor's `macro_series` table and macro regime studies, Claire's industry benchmarks, Julian's completed experiments, contradictions and discoveries) are optional
reference data and never gate it.

### Original-source evidence telemetry (P3)
Original-source analysts write their evidence to `ResearchLedgerEvidence` through their own pipeline, not through
`ResearchRun.evidence`. `/usage` counts their Alpha Engine use from those rows. The contract with that pipeline is
`provenance.url = alpha-engine://<path>` on any item derived from an Alpha Engine read:

| Path | Output | Writer today |
|---|---|---|
| `api/research/experiments` | `commissioned_experiments` | Julian |
| `api/research/contradictions` | `contradictions` | Julian |
| `api/research/discoveries` | `discoveries` | Julian |
| `api/research/data/macro_series` | `macro_series` | Victor (when he uses Alpha Engine's rows) |
| `api/research/macro` | `macro_regime_studies` | not yet marked |
| `api/research/industries` | `industry_benchmarks` | not yet marked (Claire reads it) |

- **Counting:** each analyst, session and output counts as offered once. An item counts as cited when it was kept,
  and as withheld when its class is `rejected` or `absent`.
- **Open gap:** Claire's and Victor's regime-study reads leave no marker, so their use shows only in the observed
  reads, not as citations.

### Regime timing (observational)
- **What the `trend_filter` rule reads:** the 4:15 PM ET snapshot, before Alpha Engine ingests the day, so on session S it sees
  the regime as of S-1.
- **The comparison:** once Alpha Engine is ready, `regime_timing_shadow` records the regime an after-engine snapshot
  would read beside the one the gate used. It writes no `MarketRegime` row.
- **The report:** `/schedule` summarises the sessions compared and how many had a different regime label.

### Declared vs observed consumption
- **Declared:**
  - `engineOutputs.js`: what each client method reads;
  - `jobGraph.js`: what each job requires;
  - `BotEvaluation.details.inputs` (`basis: 'declared'`).
- **Observed:**
  - **What is counted:** `engineReadMeter` counts every outermost `engineClient` call (and the regime snapshot's direct
    read) per UTC day, process (`api`, `worker`), method and outcome.
  - **Where it goes:** it flushes to `EngineReadDay` every 5 minutes.
  - **How it is reported:** `/usage` reports `observed` beside `declared`, attributing reads to outputs through the
    method map. Methods that read only views are listed as `unmapped`.

## Legacy retirement (P5)

A legacy reader is retired only after all seven checks below. Zero traffic supports a retirement but never decides
it on its own. "Archive" means data is kept in place and can be restored. Nothing historical is deleted.

1. **Code callers:** none in `server/src`, `worker/src` or `app/src`.
2. **Scheduled jobs:** none.
3. **Database readers:** none.
4. **External consumers:** none in Alpha Engine's access logs.
5. **Zero requests:** zero on the TP web and API services, as supporting evidence only.
6. **Deprecation step:** the reader is marked deprecated before it is removed.
7. **Archive:** the data can be restored.

Evidence for the 2026-12-08 audit:
- **TP routes:** HTTP request metrics on `tradeloom-web` and `tradeloom-api` for 7 days.
- **Alpha Engine:** uvicorn access logs, 2026-12-01 to 2026-12-08, including private-network callers.
- **TP reads:** the P4 read meter (`EngineReadDay`).

| Legacy reader (TP) | Code callers found | Traffic | Decision |
|---|---|---|---|
| `getTopRankings`, `getRankingMovers`; `/api/engine/rankings/*`; the `/api/predictions/:id/context` rank fallback; `alphaEngineService.getRankings`; `rankingEnrichmentService` | Only the startup `warmCache`; no frontend caller | AE: one `/ranking/top` and one `/ranking/movers` per TP API start (132 each, all from `warmCache`). TP routes: 0 | **Retired** in TP. The fallback context keeps `rankScore: null` |
| `getTickerRecommendation`, `/api/market/bootstrap` recommendation | Stock page removed in #328 | AE: 86 `/api/recommendations/{sym}`, the last at 2026-12-07 12:37 UTC, before #328 deployed; none after | **Retired**. `recommendation: null` keeps the response shape |
| `getBestRecommendation`, `getBatchRecommendations`, `getRecommendationsUnder`, `getActiveSignals`; `/api/engine/recommendations/*`, `/signals/active` | Routes only | 0 | **Retired** |
| `getRecommendationsLatest` (live-broker `botService`, `/api/bot/current-signal`) | `botService` (application use) | 0; no active broker accounts | **Kept**. It is a live-trading path, and removing it needs a separate decision. Its fail-closed tests are kept |
| `getConsensusSignals`; `/api/engine/api/consensus/signals` | Route only | 0 (AE: one hit from an in-container audit probe) | **Retired** in TP |
| `getDashboardData`; `/api/engine/dashboard`, `/dashboard/bootstrap` | Routes only | 0 | **Retired** |
| `getAdmissionChanges`, `getCalendarEvents`; `/admission/changes`, `/calendar` | Routes only | 0 (AE: one `calendar` hit from an audit probe) | **Retired** |
| `/api/engine/ticker/:symbol/performance` route | Route only | 0 | **Route retired** |
| `getTickerPerformance` (client) | The analysts' historical-behaviour tool | 0 while those analysts are paused | **Kept**. It is an active research code path |
| `getPredictionsScoreboard`, `getResearchDataCatalog`, `getResearchDataFreshness` | None | 0 | **Retired** |
| `getResearchDataTable` | Victor (AD3) reads `macro_series` | Active | **Not legacy**. Removed from the list |

### Alpha Engine side (next step)
Trading Platform no longer reads rankings, recommendations (apart from the live-broker path), consensus, legacy
strategy performance or the admin catalog. The checks for Alpha Engine's legacy outputs are:

| AE output | Storage | Remaining consumers | Next |
|---|---|---|---|
| `rankings` | `ranking_snapshots` | None after this release | Deprecate the endpoints, then archive the table |
| `recommendations` | `house_recommendations` | TP live-broker path only | Deprecation headers; keep until the live-broker decision |
| `consensus` | `consensus_signals`, `signals` | None after this release; still **produced** by the evaluation stage | Stop producing only after confirming nothing else in the stage reads it |
| `ml_models`, `prediction_runs` | `ml_models`, `prediction_runs` | AE's own `generate_data_health_prod_report.py` (nightly step 11) reads `/api/predictions/runs/latest` and `/api/system/data-health` | Update the report first, then deprecate |
| `candidate_queue`, `experiments` (meta-ranker), `legacy_strategy_performance` | Several tables | None. Only probes from inside the container | Deprecate the endpoints, then archive |

Archiving keeps every table in place, read-only, together with an export, so no history is lost.

## Correction (P7, 2026-12-08): who reads the regime snapshot

Earlier P1–P4 text said the simulation's risk gate reads the `MarketRegime` snapshot. In production that is wrong:
- **The risk gate gets no regime.** `BROKER_MODE=simulated`, and `marketDataFor` in `worker/src/engine/botEngine.js` only fetches
  a regime outside simulation, so the gate's regime-fit score is always the "unknown" default.
- **The only reader is the `trend_filter` rule**, which reads the latest snapshot for the bot's symbol. On
  2026-12-08 one enabled bot used it.
- **AI evaluations don't read the snapshot.** They call Alpha Engine's regime read for their research context.

The labels in the code, the schedule report and bot-evaluation `inputs` now say this. The regime timing comparison
is unchanged and still valid for the `trend_filter` rule. Enabling a regime for the risk gate in simulation was
deferred (owner decision, 2026-12-08).

## Shared-schema integration notes

Other initiatives change `server/prisma/schema.prisma` in parallel with this roadmap. This section records the
known overlaps so that each side can integrate when it lands, without either one waiting for the other. Nothing
here asks another initiative to change its design. Coordination is needed only for an actual blocking dependency.

### Session Desk (Cursor, in development, not on `main`)
Observed on 2026-12-07, from its unpushed commits:

| Overlap | What happens on integration | Resolution |
|---|---|---|
| `schema.prisma` tail | Both sides append models at the end of the file: Session Desk adds 6 (`SessionBudgetProfile`, `ReplayPack`, `SessionDeskSession`, `GateEvaluation`, `JournalTrade`, `SkippedSetup`) and P4 added 2 (`ScheduledJobRun`, `EngineReadDay`). Git reports a textual conflict. | Keep both blocks. There are no shared models or relations; Session Desk adds one back-relation on `User`, which the roadmap doesn't touch. |
| Migration timestamps | `20261207120000_research_run_evidence` (P3, applied in production) and `20261207120000_session_desk` share a timestamp. `20261207153000_session_desk_cursor` sorts before P4's applied `20261207200000_p4_job_runs_engine_reads`. | No action needed. `prisma migrate deploy` applies every migration missing from `_prisma_migrations`, whatever its position, and none of these touch the same tables. |
| The word "session" | In this roadmap a session is an **exchange session** (a market date, `YYYY-MM-DD`): `ScheduledJobRun.session` and Alpha Engine's session record. In Session Desk, `SessionDeskSession` is a user's trading session. | Keep the qualified names. This roadmap won't add a model or column called plain `Session`. |
| Scheduling | Session Desk has its own cadence and doesn't call Alpha Engine. | It stays outside `jobs/jobGraph.js`. Only jobs that read Alpha Engine outputs, or that share the nightly research run, are declared there. |

### Rules this roadmap follows until those branches land
- **Isolation.** All work is done in worktrees from `origin/main`. This roadmap never modifies, merges, rebases or cleans up another initiative's branch or commits.
- **Migration names.** New migrations use timestamps after the latest one on `main` and after any known pending one.
- **Model placement.** New models go at the end of `schema.prisma`, and existing models aren't reordered or renamed, so any conflict stays a "keep both" append.
- **Shared models.** Changing a model another initiative also changes (today, `User` and `ResearchRun`) is a blocking dependency, and only then is it coordinated.
