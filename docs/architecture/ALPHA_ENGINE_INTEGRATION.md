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
  - It compares the SPY `MarketRegime` row that the simulation's risk gate reads with Alpha Engine's newest session.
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
- the regime snapshot's own `asOf`, for the risk gate (it can lag the session; see P1).

They are not traced per read.

**Observed use:** `GET /api/alpha-engine/public/usage?sessions=10` returns, per session and per Alpha Engine output:

| Count | Definition |
|---|---|
| `offered` | Research runs whose evidence pack included the output |
| `cited` | Evidence first cited by an analyst |
| `applied` | Scheduled evaluations whose inputs include the output |

- Every production or shadow calculation and every finding is listed, so an unused output shows as zero.
- It returns counts only, with no user, bot or portfolio identities.
- Sessions before P3 show `withEvidenceRecord: 0` and `withInputs: 0` rather than guessed values.

**Known gap:** Alpha Engine findings do not yet publish a study period, so the anchor carries the sample size and says
so. The P6 research build manifest supplies it.
