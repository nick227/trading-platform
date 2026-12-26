# Alpha Engine intelligence: inventory and roadmap (next major release)

Owner direction (2026-12-26): *"The next major release should improve the intelligence behind CadenceDesk rather than
redesign its interface."* Priorities: research quality, statistical validity, reproducibility, operating cost and clear
communication of uncertainty. No unsupported forecasts, no arbitrary confidence scores.

This builds on [AE_INVENTORY_AND_MORNING_PLAN.md](AE_INVENTORY_AND_MORNING_PLAN.md) Part A, which covers holdings, the
gaps and the validation standard A6. Alpha Engine's own contract is `alpha-engine/docs/contracts/OUTPUTS.md`, served as
`GET /api/outputs`. Figures below were read on 2026-12-26 from the code, the output inventory and production endpoints.

---

## 1. Inventory

### 1.1 Data

| Data | Where | Coverage | Cadence | Note |
|---|---|---|---|---|
| Daily bars | AE (Railway volume) | 1.42M rows locally, back to 1962 for some series; refreshed by tier (active, broad, macro) | Nightly `market_data` stage | Basis of ranges, base rates and regime |
| One-minute SIP bars | AE `intraday_bars` (production); research warehouse `~/alpha-research/warehouse/intraday` (Phase 0) | Production: 10 tickers from 2025-11 plus users' added stocks (capped). Research: 10 tickers from 2016-01, 08:00–17:00 ET, so about 90 minutes of pre-market | Nightly (production); on demand (research) | Alpaca Basic (free): SIP history except the latest 15 minutes. Real-time SIP and snapshots are paid. The 12-21 bars were reconstructed (§1.5) |
| Earnings dates (FMP) | AE `daytrade_earnings` | 10 tickers | Daily | Time of day often missing |
| Macro series (FRED/ALFRED, vintaged) | AE | 12 series with release lags | Nightly | Point-in-time |
| Fundamentals (SEC XBRL) | AE, built by research | 120 companies | Manual rebuild | Point-in-time by filing date |
| Survivorship-free panel (Polygon) | Research machine `pit.db` | ~1,000 names a date, 500 sessions (2024-11 → 2026-11) | Manual | The plan caps history at 2 years; 5 requests/min |
| Research warehouse | Research machine (5.4 GB) | 189 datasets, ~6.1M observations (GDELT, EIA, BTS, NOAA, USGS, …) | Manual | Feeds Explore; offline when that machine is off |
| Holdout | Governance | Locked from 2026-05-28 | — | Agents may not read it |

### 1.2 Research methods (by output status in AE's inventory)

| Method | Output | Status | What it is |
|---|---|---|---|
| `price_range/v2` | 50% and 80% ranges of the close, 5 and 21 sessions ahead | production | Volatility-scaled calibrated quantiles |
| `price_range/v2-etf-shadow`, `twopart-shadow` | Range variants | shadow | Computed beside production for comparison |
| `regime/sma-v1` | risk_on / risk_off | production | Close against its 20- and 200-session averages. Descriptive, not predictive |
| Base-rate table | Forward-return frequency by market-state cell | production (reference) | Historical frequency, not a forecast |
| `daytrade_setups/v1` | Day plan: orb, pd_reclaim, vwap_reclaim on SPY · QQQ · NVDA | experimental | Fixed practice menu, not selected by results |
| Setup outcomes | Each published setup replayed on its session's bars | experimental, forward | The forward record, a few sessions old |
| Setup replays | Every setup on every stored session | internal, backtest | The 12-21 result: no edge after costs |
| Discovery screens (7), technical predictions (8 rules) | — | experimental | Not consumed by application paths |
| `trend_momentum_v1` | Published research signal | production (publisher cron off) | Calibration, then embargoed holdout |
| Event studies, correlation engine, multi-horizon and macro studies, syntheses, contradictions | Studies | current | Research record; findings never drive decisions |
| Rankings, recommendations, consensus, ML predictions | — | legacy | Retired; no evidence of skill |

### 1.3 Validation methods that already exist

- **Promotion rule** (OUTPUTS.md §5):
  - for ranges: calibration CIs that contain the nominal level, sharpness against a baseline, Winkler score better than
    baseline, block-bootstrap independence, regime splits and stability;
  - for directional and strategy methods: n ≥ 30, a Wilson lower bound above the always-up baseline, and ≥ 15
    independent periods.
- **Pre-registration:** `config/research_hypotheses.yaml`; 16 hypotheses with Holm correction.
- **Holdout governance**, plus a forward scorer for ranges and setups.
- **Tests that enforce status rules:** findings never feed application decisions; shadow and experimental methods are
  never consumed.

### 1.4 What the evidence says today

| Question | Answer | Source |
|---|---|---|
| Do the day-trade setups have an edge? | No. −0.01R, −0.04R and +0.01R a trade after 2¢ a share, n = 900–2,253 | 12-21 replay study |
| Can anything predict direction (5–21 days)? | No. 0 of 16 pre-registered hypotheses survive Holm; no model beats "always up" | 11-29 survivorship-free study |
| Is the 5-day range calibrated? | Backtest: 80.5% inside the 80% band (CI 77–83%, 51 test dates, mean width 12.1% of price). Live forward: 75.9% (CI 69–82%), 15 forecast dates, so insufficient | `/api/alpha-engine/public/accuracy` |
| Is the 21-day range calibrated? | **No: too narrow.** Backtest 74.6% (CI 70–80%) | same |
| What is supported? | 11 of 42 discoveries, all about the **size** of moves and correlation (e.g. larger 5-day SPY moves when VIX > 25 or the VIX/VIX3M curve is inverted). Multi-day only | Discoveries |

### 1.5 Reproducibility gaps

1. The 12-21 setup study (script, bar snapshot and per-trade rows) lived in a session scratchpad and is gone. The
   result is recorded, but nobody can re-run it.
2. One-minute bars exist only in production AE. Research cannot replay them without a copy.
3. The research warehouse and its build are on one machine, with no dataset checksums in the published findings.

### 1.6 Compute and cost today

| Item | Measure |
|---|---|
| alpha-engine service | Peak memory 2.0 GB (the largest in the project); 0.06 vCPU on average over 7 days |
| Nightly lifecycle | About 3 minutes (market data 156 s, discovery 9 s, …) |
| research-publisher | 0.67 GB peak, runs once per deploy (cron removed 12-22) |
| Research machine | 5.4 GB warehouse; heavy studies run locally at no cloud cost |
| Paid data | Polygon (5 requests/min plan), FMP, Alpaca SIP bars. No new paid service is assumed below |

### 1.7 What the schedule consumes today

The day plan (three setups × three stocks, with levels), the setup record line "Practice · no proven edge", earnings
dates, and the 5-day range and base rate in the chart view. Everything else is research-only.

---

## 2. Principles for the next release

1. **Every displayed item carries one reliability label**, and the label is set by evidence, never by personalization:

   | Label | Meaning |
   |---|---|
   | Fact | A scheduled event or a recorded value |
   | Measured | A level computed from recorded prices (prior high, first 5-minute high) |
   | Descriptive | The current state (above its 200-day average), with no claim about what follows |
   | Tested over days | A supported multi-day finding, shown as multi-day context |
   | Calibrated range | A band that passed OUTPUTS.md §5, with its width and forward record |
   | Practice · no proven edge | A scenario without a validated edge |
   | Validated | Passed A6, including forward confirmation |

2. **Uncertainty is shown as ranges and counts**, never as a single score. "Inside the band 76 of 100 times (CI 69–82)"
   is allowed. "Confidence 0.82" is not. When a sample is too small, say so and show nothing else.
3. **Multi-day evidence is never relabelled as intraday.** A 5-day volatility finding can explain why stops may need
   more room this week. It is not an intraday signal.
4. **Benchmarks always sit beside results:** random entry at the same times for setups; trailing realised range or ATR
   for range forecasts; always-up for direction.
5. **Everything is reproducible:**
   - a versioned dataset snapshot (with checksum);
   - a committed study script;
   - a pre-registration entry;
   - a results file.
   A result that cannot be re-run is not published.
6. **Count everything tried.** Multiple-testing correction covers the whole family, including failed and abandoned
   variants.
7. **Cost-aware by default:** heavy work runs on the research machine, and production computes only what the schedule
   reads each day.

---

## 3. Phased roadmap

Each phase lists its deliverable, the schedule surface it feeds (an existing slot: the brief line, a right-rail evidence
line, a suggestion's label, or an event row; **no new screens**), its measure of success, its gate and its cost.

### Phase 0: Research foundation (reproducibility and evaluation), about 1–2 weeks

**Deliverables**
- **Intraday research snapshot:** a nightly export of `intraday_bars` to a versioned, checksummed Parquet set on the
  research machine.
  - Size: about 1M rows a year for 10 tickers.
  - Cost: negligible.
- **One intraday evaluator,** used by backtest and forward scoring alike:
  - costs (2¢ a share plus a fill-slippage model);
  - the random-entry benchmark;
  - a session-block bootstrap;
  - Holm/BH correction over the family;
  - a fixed design/holdout split by date.
- **Re-run the 12-21 setup study** on the snapshot through the evaluator, and commit the script and results. It must
  reproduce the recorded figures within tolerance, or the discrepancy is documented.
- **Study registry:** every study has a pre-registration entry, a dataset checksum, a script hash and a results file. CI
  rejects a findings file with no registry entry.
- **Cost work:** profile alpha-engine's 2 GB resident memory (startup pre-flight, cached frames) and set a target.

**Schedule surface:** none. This phase makes everything after it trustworthy.

**Gate:** the 12-21 study reproduces, and the evaluator's tests cover costs, the benchmark and the bootstrap.

**Status (2026-12-26).** Details are in alpha-engine `docs/research/INTRADAY_FOUNDATION.md`.

| Deliverable | State |
|---|---|
| Durable minute data | Done: research warehouse, SIP 2016 →, incremental via the existing job. ≈ 222 bytes a bar in SQLite. $0 |
| Dataset versions and quality | Done: content-addressed Parquet snapshots with checksums and provenance. Quality check per ticker-session; it found IWM's daily bars disagreeing with SIP |
| Evaluator | Done: existing setup rules and costs, matched random-entry benchmark, session bootstrap, Holm, verdict rule fixed in advance |
| Registry | Done: pre-registered specs, holdout rule, every run kept (failed and refused included) |
| 12-21 study | **Reproduced** on reconstructed bars: every reported figure matches. Two unrecorded sub-analyses are declared not reproducible. orb and pd_reclaim did worse than random entry |
| New experiment | 2016–2025 spec pre-registered; it runs when the archive download finishes |
| User stocks | Done: up to 10 per user (`V2_MAX_USER_SYMBOLS`), one shared list to AE capped at 50 (`V2_RESEARCH_COVERAGE_MAX`, `ALPHA_INTRADAY_COVERAGE_MAX`). trading-platform#480 and alpha-engine#150 are merged; the AE side is not deployed (AE `staging` is 37+ commits behind `main`) |
| 21-session range | Withdrawn from users (trading-platform#478); kept internally |
| News classification | Proposal with measured volume and a $5/month cap (alpha-engine `docs/research/NEWS_CLASSIFICATION_PROPOSAL.md`). Needs approval |
| AE memory profile (2 GB) | Not started |

### Phase 1: Calibrated daily context, about 3–4 weeks of build plus forward accumulation

**Deliverables**
1. **Today's expected range (AE1):** a 50%/80% band for each schedule stock's high-low range for the session, published
   before the open.
   - Benchmarks: the trailing 20-session median range, and ATR.
   - Graded daily against the realised range.
   - Promotion under OUTPUTS.md §5 (calibration, sharpness, Winkler score against both benchmarks, regime splits).
   - **Shadow first:** it appears on the schedule only after promotion.
2. **Volatility context (AE2):** a daily read of VIX and the VIX/VIX3M term structure, mapped to the supported findings.
   - Brief line, labelled *Tested over days*. Example: "VIX is above 25. In past years SPY's 5-day moves were larger
     at levels like this (5-day study)."
   - Cheap: the data already exists.
3. **Range maintenance:**
   - Fix or retire the 21-day band, which is too narrow.
   - Keep forward-monitoring the 5-day band, whose live record sits at 75.9% against 80% nominal.
   - A pre-declared stopping rule decides recalibration (e.g. CI upper bound < 80% after 40 forward dates).

**Schedule surface:**
- a right-rail evidence line on each trade ("Typical day for NVDA: $3.10–$5.40 high-to-low, 80% band"), plus sizing
  context;
- the brief line for volatility.

**Measure:** forward coverage within the CI of nominal, and a Winkler score better than both benchmarks, with the
interval excluding zero.

**Cost:** one nightly computation per stock (seconds).

**Statistical note:** there is one independent observation per session, since SPY, QQQ and NVDA are correlated, so
confidence intervals use session blocks. About 60 forward sessions give roughly ±10 points on coverage; the full
§5 promotion needs the pre-declared minimum. Backtest on 13 months of bars supports design and holdout first.

### Phase 2: Pre-market and event context, about 3–4 weeks

**Deliverables**
- **Gap and pre-market volume (AE3)** at 8:15 CT for schedule stocks.
  - Needs extended-hours bars. Alpaca SIP includes them; verify the plan covers it before building (no new paid
    service without approval).
  - Label: *Measured*.
- **Earnings time of day,** and a reconciled economic calendar (BLS, Fed) as *Fact* event rows.
- **Catalyst tagging (AE5)**, rules first: a keyword and source taxonomy (earnings, guidance, rating change, M&A,
  macro).
  - Measured on a hand-labelled sample of at least 300 headlines, with precision and recall reported.
  - LLM tagging only with owner approval of the cost, and only if the rules underperform.

**Schedule surface:** event rows on the schedule, and a brief line for gaps.

**Measure:**
- tag precision ≥ 0.9 at publication; low-precision classes are not shown;
- gap figures match recorded bars exactly.

**Cost:** small; one extra bar request window a day.

### Phase 3: Scenario discovery (AE4), about 6–8 weeks; most candidates will fail

**Deliverables**
- **A declared scenario grammar:** condition × trigger × exit × time window, e.g. "after a gap above the 80% range, a
  first-30-minute reversal…". The grammar and the family size are fixed before any test runs.
- **Pipeline:**
  - design period → corrected significance across the whole family;
  - one-shot holdout test → forward shadow record;
  - promotion under A6 (benchmark: random entry, n ≥ 30, Wilson lower bound or a bootstrap CI excluding the
    benchmark, ≥ 15 independent sessions).
- **Status ladder** shown to users:
  - *Practice · untested*;
  - *Tested · not supported*;
  - *Supported in history* (passed the holdout, forward record pending);
  - *Validated* (forward-confirmed).
  Only *Validated* scenarios may be described as having an edge.
- **Power analysis published with each family:** the minimum detectable effect at the family's size. The 11-29 study
  found MDEs of 0.05–0.25, which is why most real effects will be undetectable at this universe size.

**Schedule surface:** Alpha Engine proposes suggestions beyond the fixed three setups, each carrying its status label;
no new UI. This withdraws the "findings never create trades" rule, as the owner decided on 12-26, under the A6 gate.

**Measure:** the share of the family that passes is reported honestly, including zero. Forward results are tracked
against each scenario's holdout estimate.

**Cost:** research-machine compute only; production runs only promoted scenarios.

### Phase 4: Coverage for the user's own stocks (AE6), about 2–3 weeks, after Phase 1

**Deliverables**
- On-demand one-minute history for the user's added stocks, capped (e.g. 25 symbols a user, 200 in total), with
  storage and rate budgets stated before the build.
- Phase 1 ranges extend to those stocks only after per-symbol calibration checks; otherwise a "Not covered" label.

**Schedule surface:** the same evidence lines on the user's own stocks.

**Measure:**
- calibration holds out-of-universe (the 11-29 study showed 79% out-of-universe coverage for the 5-day band);
- storage stays within budget.

**Cost:** about 100k rows per symbol a year; rate limits decide the backfill pace.

---

## 4. Sequencing and dependencies

```
Phase 0 ──► Phase 1 (range + volatility context) ──► Phase 4 (user stocks)
        └─► Phase 2 (pre-market, events)
        └─► Phase 3 (scenario discovery; longest, mostly negative results expected)
```

Phase 1 and Phase 2 can run in parallel after Phase 0. Phase 3 can start design after Phase 0, but nothing reaches users
before its forward record exists.

## 5. Decisions needed from the owner (none block Phase 0)

1. Is extended-hours data available on the current Alpaca plan? This gates Phase 2 gaps.
2. The cost ceiling for an LLM fallback in catalyst tagging, if any.
3. Per-user and total symbol caps for Phase 4.
4. Whether the 21-day range is recalibrated or retired, if recalibration fails its pre-declared check.

## 6. What this release will not do

- It will not predict direction, publish price targets or show confidence scores.
- It will not present backtest-only results as edge.
- It will not let personalization change a reliability label.
- It will not enable automated or real-money execution.
- It will not redesign the interface: new intelligence fills the schedule's existing slots.
