# P8 proposal: Alpha Engine research console

Status: **proposal, for owner decision**. Nothing is implemented. It is built on the P0–P7 contracts. Counts are
from Alpha Engine `main` and production on 2026-12-08.

## 1. Purpose

The `/alpha-engine` tab becomes the place to inspect Alpha Engine's research as it actually stands: what it
measured, what it concluded, what failed, what contradicts what, and how far each result can be trusted. It is not
a showcase, and it has no promotional copy, headline totals or capability descriptions.

It answers five questions, in this order:
1. **What do we know?** Findings with their verdicts, effect sizes, study periods and limitations, including the
   negative results.
2. **How was it established?** The methodology, the dataset, the sample, the multiple-testing correction and the
   holdout.
3. **What doesn't fit?** Contradictions, unsupported hypotheses, and closed research paths.
4. **What is running now?** Session output, production models and their forward validation.
5. **Where is it used?** The observed consumption by Trading Platform (P3/P4), not the declared integrations.

## 2. What exists to show (inventory, 2026-12-08)

| Record | Count | Already carries | Gap |
|---|---|---|---|
| Statistical discoveries (`discovery_findings.json`) | 42: 11 supported, 7 tentative, 24 not supported | Hypothesis, effect, Newey-West t, p, Holm and BH p, independent episodes, split-half consistency, dataset | Study period is only on the dataset (sandbox_v1 2005-04-05 → 2023-11-30; pit_v4 2025-02-27 → 2026-05-27), so it has to be derived per finding |
| Directional hypotheses (`pit_findings.json`) | 16 tested, 0 supported | Pre-registration date, data-quality notes | — |
| Connected investigations | 9: 2 supported, 6 not supported, 1 insufficient sample | Methodology, dataset, sample size, limitations, next questions | — |
| Contradictions | 7 | Both sides, the condition that explains the difference, status | — |
| Lab experiments (`lab_ledger.json`) | 45, plus 10 family trials and 2 closed paths | Dataset hash, code commit, folds, metrics, baseline | No verdict field; "beat baseline?" must be computed from metrics against baseline |
| Research syntheses | 7 | Summary, sources | — |
| Macro research | 72 regime tables, 52 contrasts, 9 factor sensitivities, 926 analog states | Holdout, dataset | — |
| Multi-horizon records | 108 (18 benchmarks × 6 horizons) | Limitations | — |
| Fundamentals and industries | 120 companies, 11 sectors | Filing schema, limitations | Packaged SEC data is as old as the last manual build |
| Base rates | 1 table (cells; 80 with enough history) | Table as-of 2026-05-27, build date | — |
| Sessions (`/api/sessions`) | Every nightly run | Per-stage counts, method versions, durations, freshness, failure reasons | — |
| Production models | Price range (calibrated), regime | Forward coverage | Width and baseline skill are defined in OUTPUTS.md §5, but not yet reported per session |
| Usage (`/api/alpha-engine/public/usage`) | Per output, per session | Offered, cited, read (observed) and declared | — |

Every artifact already has a build or generation date and a holdout boundary. Most have a `limitations` list. The
console needs presentation, not new science.

## 3. Information architecture

There are four sections, with *calculation outputs* and *research findings* visibly separated. Calculations carry
an as-of and can go stale; findings carry a study period and stay historical evidence.

### 3.1 Sessions (calculations: what ran)
- **Session list:** each nightly run with its date, status, duration and whether it had new market data (weekend
  and holiday runs are marked).
- **Session detail:**
  - every stage with its output counts, securities processed, method version and failure reason;
  - what Trading Platform read from that session (observed P4 reads), and which analyst publications cited it
    (P3);
  - the regime timing comparison for that session.
- **Freshness strip:** the latest session, the expected session, and the age of every packaged research artifact
  (build date and data cutoff, which were moved here from P6).

### 3.2 Models (calculations: what is in production)
- **One card per production or shadow method:**
  - status: production, shadow or experimental, always shown;
  - version, inputs, and what Trading Platform uses it for.
- **Forward validation against the OUTPUTS.md §5 promotion bar:**
  - coverage against target;
  - interval width;
  - skill against the naive baseline;
  - number of checks and independent sessions;
  - shown as a time series rather than a single score.
- **Shadow and experimental methods** appear beside production with the same metrics, clearly labelled. They
  are never presented as what Trading Platform uses.

### 3.3 Validation (findings: what we know and how well)
- **Findings register:** one table of every tested hypothesis (discoveries, directional hypotheses,
  investigations).
  - Each row shows the verdict, effect, corrected p, independent episodes, split-half result, dataset, study
    period and holdout.
  - It filters by verdict and **defaults to all verdicts**: negative results are as visible as positive ones.
- **Finding detail:** method, sample, multiple-testing correction, limitations, related contradictions,
  follow-up investigations, and where it was cited (P3 usage).
- **Contradictions:** the two sides of each contradiction shown together, with the explaining condition and its
  status.
- **Grading record:** the expectation grades that have been completed, with void and pending counts and reasons
  (P6 fix).

### 3.4 Laboratory (findings in progress: what is being tested)
- **Experiments:**
  - each run with its family, target, dataset hash and code commit;
  - its result against its baseline, computed and labelled as such;
  - closed paths and their reasons.
- **Research build record:**
  - each build, with its inputs, data watermarks and the artifacts it changed;
  - rebuilds that only changed timestamps are shown as such.
- **Open questions:** `next_questions` from investigations and syntheses, as a plain list.

### 3.5 What leaves the tab
- **Moves out:** the company directory moves to Stocks (P2 identity; Alpha Engine coverage is a facet there).
- **Removed:** generic capability explanations and promotional totals.
- **Kept, as reference material in Validation:**
  - Library (syntheses), as finding detail;
  - Markets (horizons, macro, analogs), as reference datasets with their build dates.
- **Not affected:** Community, Analysts and Research presentation are untouched. Antigravity's content-reduction
  work is respected; where it already removed something, P8 doesn't bring it back.

## 4. Display rules

1. **Labels:** every number states its unit, its definition, its as-of or study period, and its source artifact.
2. **Calculations against findings:** calculations show "as of session S" and go amber when stale. Findings show
   "study period A–B, holdout from H" and never go stale.
3. **Verdicts are words, not colours alone:** supported, tentative, not supported, insufficient sample.
4. **No aggregate "accuracy" score:** each validation metric is shown against its own threshold.
5. **Usage:** only observed reads and citations are called "used". Declared integrations are labelled as declared.
6. **Experimental status always shown:** shadow and experimental methods carry their status on every view.

## 5. Delivery plan (each a small PR)

| Step | Scope | Repo |
|---|---|---|
| P8.0 | Per-finding study period and holdout in the packaged findings (derived from the dataset) | Alpha Engine |
| P8.1 | Sessions: list, detail and freshness strip, using `/api/sessions`, `/schedule` and `/usage` | Trading Platform |
| P8.2 | Validation: findings register, detail and contradictions | Trading Platform |
| P8.3 | Models: per-session forward validation (coverage, width, baseline skill, independence) | Alpha Engine endpoint, then Trading Platform view |
| P8.4 | Laboratory: experiments against baseline, build record and open questions | Both |
| P8.5 | Retire the replaced tabs, with redirects for moved URLs | Trading Platform |

Each step ships behind the existing route, with the current tabs live until P8.5.

## 6. Decisions for the owner

1. **Sections:** are Sessions, Models, Validation and Laboratory the right four, and in that order?
2. **Findings register default:** should it show all verdicts, including not-supported?
3. **Company directory:** may it leave this tab for Stocks?
4. **Library and Markets:** should they become reference material under Validation, rather than tabs of their
   own?
5. **Visibility:** should the console be public, or should Sessions and Models be admin-only, as Jobs is today?
