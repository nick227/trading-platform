# /alpha-engine editorial & design standard

Every public surface under `/alpha-engine` (plus `/` Homepage and `/ai-stock-trader` Alpha Engine callouts) follows the **Boldly Simple, Mobile-First** editorial system defined in `styles/research.css` and `alphaEnginePublic.css` (`--rk-*` typography, palette, and hairline dividers).

## 1. Visual & Structural Principles

- **Mobile-first, single-subject focus:** Lead each view or tab with one clear question or headline conclusion and one primary visualization or table — never dense boxed card walls, gradients, or decorative blobs/illustrations.
- **5-tab primary navigation (`AlphaEngineLayout.jsx`, P8):** `Overview`, `Research`, `Validation`, `Companies`, `Markets`, the same for every visitor. Engine operations (sessions, schedule, evidence usage, jobs, unevaluated forward picks) live in Admin → Alpha Engine. Validation (`AccuracyTab.jsx`) holds the live methods list (from Alpha Engine's output inventory), range accuracy, benchmarks against baselines, the approaches tested and the grading rubric; it replaced the separate Evaluation and Potions pages, whose URLs redirect to its sections. Deep views (`Syntheses`, `Stock Dossiers`, `Record Detail`) are linked from content.
- **Plain conclusions first, technical IDs collapsed:** Every finding, synthesis, and dossier opens with plain English and concrete numbers (with units). Raw IDs, test statistics (`p_holm`, Newey-West lags, `n_independent`), method names, and holdout boundaries live inside collapsed `<details>` blocks (`Details` in `parts.jsx`).
- **Editorial hairlines & responsive charts:** All `SciCharts.jsx` and `TrackRecordCharts.jsx` SVGs measure container width cleanly via `useWidth()` and provide an accessible `<details>` data-table fallback (`320px`–`1440px`, zero horizontal overflow).

## 2. Shared Vocabulary & Copy Hygiene (`data.js`)

Use exported helpers from `data.js` rather than ad-hoc strings:

- **Canonical status labels (`STATUS_LABELS` / `statusLabel`):**
  - `supported`, `pass` -> `Supported`
  - `unsupported`, `not_supported`, `closed`, `failed`, `cancelled` -> `Did not hold`
  - `inconclusive`, `experimental`, `open`, `mixed`, `tentative`, `insufficient_sample`, `regime_explained`, `sample_limited`, `unresolved` -> `Inconclusive`
  - `contradiction` -> `Disagreement`
  - `synthesis`, `published` -> `Synthesis`
  - `calibration`, `measured` -> `Measured`
  - `queued`, `running` -> `In progress`
- **Plain horizons (`formatHorizonPlain`):** `1 day`, `1 week`, `1 month`, `3 months`, `6 months`, `1 year`.
- **Banned jargon / judgement words (`cleanScientificCopy` & automated test guards):**

| Use in public prose | Avoid outside `<details>` |
|---|---|
| `trading day`, `Dec 1` | `session`, `market_session`, raw ISO dates |
| `weekly range` ("the price ends the week inside it 8 weeks in 10") | `80% range`, `quantile band` |
| `unseen data` | `holdout`, `out-of-sample` |
| `being tested` | `shadow`, `experimental` |
| `out of date` | `stale` |
| `done`, `partly done`, `failed`, `not run` | `succeeded`, `partial`, `HEALTHY` |
| `right N% of the time` | `hit rate` |
| `Did not hold` (`no edge`) | `not_supported`, `no_proven_edge` |
| `quiet`, `higher`, `high-volatility` | `calm`, `elevated`, `stressed`, `strong`, `weak` |

- Keep headings crisp (2–5 words), sentences complete and sparing, and numbers paired with units (`120 companies`, `80%`, `252 days`).
- The legacy compatibility tab `EvidenceTab.jsx` preserves its `TabIntro` + `Section` + `Details` structure from `parts.jsx` while inheriting the shared `STATUS_LABELS` and copy standards above.
