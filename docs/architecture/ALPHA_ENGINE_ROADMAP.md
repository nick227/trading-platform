# Alpha Engine ↔ Trading Platform: output contracts and roadmap (v2)

**Date:** 2026-12-07. **Status:** approved; in progress.
**Evidence base:** `ALPHA_ENGINE_UTILIZATION_AUDIT_2026-12-07.md`. Section references like "audit §5" point there.
**Owners (revised 2026-12-07):**
- **Claude** has exclusive responsibility for P0–P8, across Alpha Engine and its Trading Platform integrations.
- **Antigravity** runs an independent Trading Platform content reduction initiative and is not a dependency.
  - Shared frontend files are coordinated only where necessary.
  - Community, Analysts and Research presentation are not modified by this initiative.

---

## 1. Decisions (2026-12-07)

| # | Subject | Decision |
|---|---|---|
| 1 | Output classification | **Approved.** AE measures; TP interprets and applies application policy. |
| 2 | Canonical security list | **Approved.** AE owns identity and research coverage; TP owns tradability. |
| 3 | Regime timing | **Correct the stale-data reporting; compare timing in shadow.** Existing simulation behaviour is preserved. No flip is planned. |
| 4 | Research refresh | **Weekly local builds approved.** The Railway warehouse migration is deferred. |
| 5 | Legacy retirement | **Approved with dependency verification.** Zero traffic is supporting evidence, not proof. |
| 6 | Model promotion | **Coverage alone is not sufficient.** Validation must also measure interval width, performance against baselines and sample independence. |
| 7 | Ownership | Claude: P0–P8 across AE and TP (revised). Antigravity: independent TP content reduction. |

**Scope rule:** each initiative must address a demonstrated weakness (from the audit) or produce stronger evidence. It
must not simply add breadth.

---

## 2. The central distinction: calculation output vs research finding

| | **Calculation output** | **Research finding** |
|---|---|---|
| Produced by | Repeated computation, per security or per session | An experiment or completed investigation |
| Time anchor | Observation timestamp (`as_of_session`, `observed_at`) | Study period (`period_start` to `period_end`), holdout boundary |
| Lifecycle | Can become **stale** | Stays historical evidence; can be **superseded or revised**, never stale |
| Consumers | Application (simulation, risk, pages) and research | Research (analysts, syntheses, Laboratory) |
| Status | production, shadow, retired | supported, not supported, inconclusive, superseded |
| Track | **Operational** | **Scientific** |

### 2.1 Classes

**Calculation outputs (operational track):**

| Class | Members (today) |
|---|---|
| **Session calculation** | bars, session close, simulation observations, regime, price ranges (production and shadow), discovery screens, technical-rule predictions, features |
| **Forward evaluation** | Realized coverage of ranges, scoring of strategy predictions, expectation grades. It is repeated per session as outcomes mature, so it is a calculation: it can be stale, and it has an as-of. |
| **Reference dataset** | SEC filings, FRED/ALFRED vintages, the base-rate table (vintage 2026-05-27), the analog archive, the security registry. Each has a vintage or data-through date; it is an input to calculations and studies. |

**Research findings (scientific track):**

| Class | Members (today) |
|---|---|
| **Study** | 16 directional hypotheses, 42 discoveries, 9 investigations, 52 macro contrasts, 108 multi-horizon records, 45 lab experiments, range backtests, commissioned experiments |
| **Synthesis** | 7 syntheses and 7 contradictions: derived from studies, and revised only when the underlying evidence changes |

### 2.2 Derived views
Company dossiers and the stock directory are **views**, not outputs. Each section must keep the class of its source:
- the trailing behaviour and range are calculations, with an as-of;
- the fundamentals are a reference dataset, with a vintage;
- the "applicable studies" are findings, with a study period.

### 2.3 Status and the firewall between tracks
- **Calculations** carry: `production`, `shadow` or `retired`.
- **Experimental models are lab artifacts, not calculations.** They become calculations only through a promotion
  record (§4).
- **TP rule:** application consumers (simulation, risk, stock page) accept only `production` calculations. Research
  consumers may read anything, but each item is labelled with its class and status.

---

## 3. Canonical contracts (P0 defines them; owners implement)

Common fields by family:

| Field | Calculation | Finding |
|---|---|---|
| `contract`, `output_id`, `family` (`calculation` or `finding`), `class` | ✓ | ✓ |
| `method {id, version}`, `code_sha` | ✓ | ✓ |
| `status` | production, shadow or retired | verdict: supported, not supported, inconclusive or superseded |
| `as_of_session`, `observed_at`, `run_id` | ✓ | — |
| `freshness {expected_session, is_current, lag_sessions}` | ✓ | — |
| `vintage` / `data_through` | for reference datasets | ✓ (data used) |
| `study_period {start, end}`, `holdout_from`, `completed_at`, `build_id` | — | ✓ |
| `superseded_by`, `revision_note` | — | ✓ |
| `counts {value, definition}` (the definition is mandatory) | ✓ | ✓ |
| `source_ref` | `ae:calc:<output_id>@<ver>:<subject>:<as_of>#<run_id>` | `ae:finding:<study_id>@<build_id>` |

### 3.1 Contracts by owner

| Contract | Purpose | Owner |
|---|---|---|
| `alpha-engine-session/v1` | Session record: stages, outputs produced with counts, failures, freshness per tier, `ready_for` signals. The only health source. | AE |
| `alpha-engine-securities/v1` | Identity (canonical symbol, aliases, kind, sector, CIK) plus research coverage and capabilities with freshness | AE |
| `alpha-engine-models/v1` | Every calculation method with status, universe, horizons and promotion record | AE |
| `alpha-engine-validation/v1` | Forward evaluation vs backtest per model × horizon, using the §4 metrics | AE |
| `alpha-engine-research-artifacts/v1` | Build manifest: code sha, input watermarks, data-through, study periods, checksums, count definitions | AE |
| `tradeloom-evidence-usage/v1` | What TP offered, cited and applied, per run and per decision, keyed by `source_ref` | TP |
| TP reader rule | Application paths accept only `production` calculations; research paths label class and status | TP |

**Already available and usable before AE changes anything:**
- `/api/research-data/lifecycle`: stages per session;
- `research_runs`;
- the stage status files;
- `refresh_status.json`;
- `price_range_calibration`.

TP work starts on these and switches to the new contracts as AE ships them.

---

## 4. Model validation: promotion criteria (decision 6)

Promotion requires **all** of the following on **forward** evidence, with backtest shown alongside but never
substituted.

| Dimension | Metric (ranges) | Rule (proposed; thresholds fixed and recorded before evaluation) |
|---|---|---|
| Calibration | coverage50 and coverage80, with CI | CI contains the nominal level |
| Sharpness | Mean interval width (% of price), by horizon | Not wider than the baseline at equal or better calibration |
| Overall skill | Interval (Winkler) score, or a CRPS-style score | Beats the baseline, with a CI that excludes zero difference |
| Baselines | The same metrics for: (a) unconditional historical-vol bands; (b) the current production model | Reported every time |
| Sample independence | Effective n from non-overlapping windows, independent periods, block-bootstrap CI; results split by regime/volatility state | Minimum independent periods, set in advance; no single regime may carry the result |
| Stability | Metric by month or regime | No sustained breach in any segment |

Directional or strategy models use the existing rule: forward n ≥ 30, the Wilson lower bound above the always-up
baseline, and ≥ 15 independent periods, **plus** the same baseline and independence reporting.

**Consequence:** the ETF range variant (the SPY/QQQ candidate) stays `shadow` until it passes all dimensions.

---

## 5. Two tracks

| | **Operational** | **Scientific** |
|---|---|---|
| Objective | Reliable integration | Original empirical research |
| Produces | Calculation outputs | Research findings |
| Success | Correctness, freshness, demonstrated utilization | Strength and reproducibility of evidence |
| Lives in | AE production lifecycle; TP application | AE laboratory (isolated); TP simulations treated as experiments |
| Console | **Sessions**, **Models** | **Validation** (the bridge), **Laboratory** |

**Bridge:** the only path from the scientific track to the operational track is a model passing §4 and receiving a
promotion record. Lab code and data stay out of the production lifecycle until then.

### 5.1 Scientific track priorities (Alpha Engine laboratory unless noted)
1. **Scientific capabilities (very high):**
   - independent replication;
   - cross-period validation;
   - dataset quality analysis;
   - statistical power analysis (minimum detectable effect, reported with every study);
   - sensitivity analysis;
   - drift monitoring of production models;
   - longitudinal tracking of how findings change.
2. **Historical depth (very high):** more years of point-in-time stock data, plus longer fundamental history. This
   ranks ahead of more securities or higher frequency, because the short PIT stock panel is a documented limitation.
3. **New models (high), only as research questions with a documented baseline and reproducible evaluation:**
   - volatility forecasting;
   - market-state classification;
   - anomaly detection;
   - behaviour around corporate events;
   - model reliability conditions;
   - model disagreement.
4. **Simulation methodology evaluation (high). Claude, on TP, read-only first.** For each simulation, test:
   - whether outcomes are attributable to its documented method;
   - whether simulations represent distinct hypotheses;
   - whether accounting and observation periods are consistent;
   - whether decisions are reproducible from recorded inputs;
   - whether failures are preserved.

   Decision behaviour does not change until this is established.
5. **Syntheses (conditional):** only when there is new evidence, a resolved contradiction, a completed experiment
   review or a changed conclusion. They are not a production target.

---

## 6. Revised MR sequence

| MR | Scope | Owner | Exit criterion | Simulation |
|---|---|---|---|---|
| **P0** | Canonical output contracts and **calculation inventory**. Every output classified (§2) with its owner, consumers, freshness rule, and duplicates noted. | Claude (AE inventory and contracts; TP method map, reader rule, ADR) | Contracts doc merged in AE; inventory and ADR merged in TP; you sign off | Unchanged |
| **P1** | Accurate session records and health reporting | Claude. AE: session record; TP: read it in Admin/console, retire legacy health readers, **report the regime snapshot's lag** (stale-data reporting, decision 3) | No surface shows FAILED for a complete session; TP shows "regime from session X, latest is Y" | Unchanged |
| **P2** | Unified security identity and coverage metadata | Claude. AE: registry. TP: derive directory and names from it; alias canonicalization (BRK-B); tradability stays in TP | One query answers what exists for any symbol; catalog drift check in CI | Unchanged |
| **P3** | Evidence consumption and provenance | Claude. TP: offered-by-kind per run; class, status and vintage in citations; `inputs[]` in `BotEvaluation.details` (additive); usage endpoint and weekly Admin summary | Any publication or decision traces to its AE inputs with class, status and as-of | Unchanged (additive records) |
| **P4** | Research scheduling and dependency reporting | Claude. TP: research workflows wait for AE session completion (existing lifecycle endpoint); report waits and skips. **Regime: shadow-compare** clock vs after-engine timing and record differences, with no switch | 5 sessions of gated runs; a shadow regime comparison report | Unchanged (regime shadow only) |
| **P5** | Obsolete endpoint and pipeline cleanup | Claude (AE and TP) | Each item passes the §7 dependency verification | Unchanged |
| **P6** | Reproducible research artifact refresh | Claude. AE: deterministic build, manifest, CI verify, weekly local build that opens a PR | Every finding endpoint returns `build_id`, `study_period` and `data_through` | Unchanged |
| **P7** | Duplicate calculation **audit** | Claude | Ownership documented; discrepancies measured (regime, SMA, stock scoring, portfolio risk); **no replacement** | Unchanged |
| **P8** | AE interface redesign (Sessions, Models, Validation, Laboratory) | Claude | Built on P1–P3 (+P6 manifest); calculation vs finding visible at a glance | Unchanged |

**Simplified acquisition fix (2026-12-07):**
[Data acquisition policy](DATA_ACQUISITION_POLICY.md) is one small MR, separate from P6 science:
local TradeLoom points `ENGINE_URL` at Railway Alpha Engine, denies direct SEC/FRED/news locally, keeps
local paid AI and research workflows off, and leaves Railway’s research/AI/acquisition settings unchanged.
Also fixes live-bars partial-refresh retries. Original P6 exit criterion (`build_id`, `study_period`,
`data_through`) remains independent.

**Ordering and parallel work:**
- **Sequence:** P0 → P1 → P2 → P3, then P4/P5 and independent P7 work. This acquisition fix is not gated on P3–P5 acceptance.
- **Before P1:** the removal of the stock page's discarded recommendation fetch can ship (it passes §7 trivially).
- **Alongside P3:** the TP simulation methodology evaluation (§5.1, item 4) is read-only and can run in parallel. It
  overlaps P3's "reproducible from recorded inputs".

---

## 7. Retirement: dependency verification (decision 5)

An endpoint, pipeline or table is retired only when **all** of these hold, recorded per item in the P5 MR:
1. **No code callers** in either repo: server, worker, app, scripts and tests other than its own.
2. **No scheduled jobs, crons or workers** read or write it.
3. **No DB readers:** views, reports or Admin queries.
4. **No documented external or contract consumer:**
   - the docs and handoffs;
   - checked in the Alpha Engine inventory (`app/contracts/outputs.py`).
5. **Zero observed requests over 10 sessions,** as supporting evidence only. Request counters are added in P1 where
   logs are too short.
6. **A deprecation step first:**
   - the `Deprecation` header;
   - a console note.
7. **A reversible archive:** tables are archived, never dropped, and the backup location is recorded.

**Candidates** (from audit §5.4 / D10):
- the stock page recommendation fetch;
- the TP ranking and recommendation routes;
- the legacy `botService` recommendations path;
- TP gateway readers and client methods with no callers;
- the AE rankings, recommendations, consensus, calendar and run-health endpoints;
- the ML model tables and the pre-11-19 pipeline tables.

---

## 8. Deferred
- Moving the research warehouse to Railway.
- Switching the regime snapshot timing. The shadow comparison only.
- Replacing any duplicated calculation (P7 documents; it does not replace).
- Promoting the ETF range variant, until §4 is met.
- Any change to simulation decision behaviour. It waits until the methodology evaluation (§5.1, item 4) is complete.
- New syntheses without new evidence.

## 9. Preserved without change
- **Paper simulation:** `BROKER_MODE=simulated`, `SIM_REPLAY_SESSION=latest`, fills from AE session close.
- **Risk defaults:** 10% / 2% / approval 75; restrict ≠ approve; fail-closed on missing inputs.
- **Research decision policy:** locked `requireEdgeOverBaseline` / `requireOutOfSample`.
- **Holdout lock:** from 2026-05-28.
- **Budgets and flags:** unchanged. Research Partner AI stays off.
- **Accounting:** append-only corrections.

## 10. Open item
- The §4 thresholds and minimum independent periods are fixed and recorded before any evaluation starts.
  - No promotion happens without owner approval.
