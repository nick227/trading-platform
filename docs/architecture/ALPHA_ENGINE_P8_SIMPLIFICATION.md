# P8: Alpha Engine simplification proposal and capability inventory

Status: **approved 2026-12-08 and delivered as P8.1–P8.5** (§6). This replaces the four-section console proposal,
which is withdrawn. The inventory below is the plan as approved; §6 records what shipped and §7 the decisions.
The public tab called "Records" in this plan shipped as **Research**.

## 1. Goal

`/alpha-engine` becomes one coherent research destination. Each piece of research lives in **one** place, and the
evidence about it (method, experiments, validation, contradictions, limitations) sits **on that record**, not on a
separate page. Operations (sessions, jobs, telemetry) move to Admin.

Rules this follows:
- **Nothing is lost.** Every capability below gets a destination and an access path. Records, artifacts and API
  endpoints stay.
- **Subtract duplicates, not substance.** A page is kept when its content and purpose justify it, and removed only
  when another place already shows the same thing.
- **At most two levels.** Tab, then record. Technical detail opens in place (the existing `Details` pattern), never
  on a third page.
- **Old URLs keep working.** Each one redirects to its new home.

## 2. Today

**Public:**
- **Tabs:** Research, Library, Companies, Markets, Statistical validation.
- **Routes:** 18 routes under `/alpha-engine`, plus 6 legacy redirects.
- **Reachability problems:**
  - three pages are reachable only by typing their URL: Evidence, Potions and Evaluation, each with 0 inbound
    links;
  - two more are reachable only from inside Markets: Horizons and Macro.

**Operations, in three places:**
- `/alpha-engine` shows **Jobs** to admins instead of Research.
- `/alpha-engine/findings` is admin-only.
- `/admin/alpha-engine` ("Engine console") shows pipeline health, range coverage and the research ledger.
- The P1, P3 and P4 reports (`/sessions`, `/schedule`, `/usage`) have **no UI at all**.

**Traffic, 7 days of `tradeloom-api` requests:**
- every public endpoint gets 4–8 a week, except Overview (69) and Accuracy (123);
- Accuracy is high only because the layout header loads it on every page.

Usage is too thin to decide anything by itself. The decisions below rest on duplication, reachability and purpose.

## 3. Proposed structure

### Public `/alpha-engine`: five tabs, renamed and with clearer jobs

| Tab | Route | Job | Absorbs |
|---|---|---|---|
| **Overview** | `/alpha-engine` | What we know: the latest syntheses, key findings with verdicts, where the evidence disagrees, open questions | Research tab (unchanged content); admins see it too (Jobs moves out) |
| **Records** | `/alpha-engine/library` | Every research record in one searchable, filterable list: findings of every verdict, experiments, investigations, contradictions, syntheses, closed paths | Evidence explorer, Experiments pipeline, Knowledge graph search, admin "Ideas tested" |
| **Validation** | `/alpha-engine/accuracy` | How far the production models can be trusted: each method's status, forward calibration, benchmarks against baselines, how expectations are graded | Statistical validation, Evaluation, Potions (method catalogue) |
| **Companies** | `/alpha-engine/fundamentals` | 120-company fundamentals, sector comparisons, and the per-stock research file | Unchanged (Stocks links into the research file) |
| **Markets** | `/alpha-engine/markets` | Reference datasets: time horizons, economic cycles, historical analogs | Unchanged (already consolidated) |

**One record page** (`/alpha-engine/records/:id`) carries, progressively disclosed:
- a plain conclusion, the verdict and the effect;
- the study period, dataset and holdout;
- the method, sample and corrections;
- the comparison with the baseline (experiments);
- connected research: the knowledge graph neighbourhood, which replaces the standalone graph page;
- contradictions involving this record;
- limitations;
- where Trading Platform cited it (P3 usage).

**Syntheses** (`/syntheses/:id`) and the **stock research file** (`/stocks/:ticker`) stay as they are; both are
substantial reading pages.

### Admin `/admin/alpha-engine`: one operations page

| Section | Source |
|---|---|
| Sessions: list and detail, stage outputs, failures, freshness, weekend runs | `/api/alpha-engine/public/sessions` (P1; no UI today) |
| Schedule, readiness and regime timing | `/schedule` (P4; no UI today) |
| Evidence usage: offered, cited, read and declared | `/usage` (P3; no UI today) |
| Jobs and data health | Today's Jobs tab |
| Research feed, closest to proven, not measured yet | Today's admin Findings tab (operational review of forward picks) |
| Range coverage | Today's Engine console (duplicate summary of Validation; kept as a compact admin check) |

## 4. Capability inventory and destinations

**K** = keep as is · **M** = move (same content, new home) · **C** = consolidate (merged into another surface;
duplicate parts dropped) · **R** = remove (no destination needed: stated reason).

### 4.1 Public surfaces

| Current surface (route) | Capability | Action | Destination and access path | Justification |
|---|---|---|---|---|
| Research / Overview (`/`, `/overview`) | Featured synthesis, empirical summary, syntheses list, contradictions, key findings, open questions, methodology details | K | Overview tab (`/alpha-engine`); `/overview` redirects | Best entry point; already editorial |
| Library (`/library`) | Search and filter of all unified records | K, renamed **Records** | Records tab | Already the unified register (findings, lab experiments, commissioned experiments, syntheses) |
| Record detail (`/records/:id`, `/experiments/:id`) | Plain result, baseline comparison, connected research, statistics and provenance | K, extended | Same URL; gains study period, contradictions and citations | This becomes the home for each record's evidence |
| Evidence explorer (`/evidence`) | Filterable list of pre-registered tests, ranges, base-rate summary, lab runs, closed paths | C | Records tab (same registry); filters move there | Reads the same knowledge registry as Library; unreachable from navigation |
| Evidence: historical base rates | Notable base-rate cells, table date | M | Markets, as a fourth reference view ("Base rates") | Reference dataset, like horizons and macro |
| Evidence: lab governance and closed paths | Holdout rules, closed paths, pre-registered directional hypotheses | M | Closed paths and hypotheses → Records (filter by status). Governance → Validation "How we test" details | Records hold results; governance is method context |
| Experiments pipeline (`/experiments`) | Queued and running studies, completed investigations, open questions, queue limits | C | Queued and running → Records filter "In progress". Investigations → Records. Open questions → Overview (already shown there). Queue limits → Validation "How we test" details. `/experiments` redirects to Records filtered to experiments | Every part already has a natural home; open questions already duplicated on Overview |
| Knowledge graph (`/graph`) | Search, topic filter, neighbourhood diagram | C | Neighbourhood → "Connected research" on each record. Search and topic filter → Records. `/graph` redirects to Records | 288-line separate page; its value is per-record context |
| Statistical validation (`/accuracy`) | Range coverage, past-year replay, since launch, after big moves, benchmarks and grading | K, renamed **Validation** | Validation tab | Core trust surface |
| Evaluation (`/evaluation`) | Calibration chart, model benchmarks and version progression, grading rubric | C | Validation tab: calibration and benchmarks become sections; the rubric replaces Accuracy's duplicate grading block. `/evaluation` redirects | Same two data sources as Accuracy; 0 inbound links |
| Potions (`/potions`) | Catalogue of methods: status (live, shadow, testing, failed), inputs, used-by, evidence, next step | C | Validation: a "Methods" list at the top, one row per method with its status | It is the model registry; static JSON today; 0 inbound links |
| Companies (`/fundamentals`) | Company search, sector comparison | K | Companies tab | Distinct dataset and purpose |
| Stock research file (`/stocks/:ticker`) | Range, SEC financial history, analogs, related research | K | Same URL; linked from Stocks (`StockCompanyFile`) and Companies | P2/product-unification decision: Alpha Engine holds the full research file |
| Syntheses (`/syntheses/:id`) | Synthesis reader with studies and limitations | K | Same URL; from Overview and Records | Substantial reading |
| Markets (`/markets`, `?view=`) | Horizons, economic cycles, analogs | K | Markets tab; gains the "Base rates" view | Already consolidated |
| `/horizons`, `/macro`, `/analogs` | Direct routes to the Markets views | R (routes) | Redirect to `/markets?view=…` | Duplicate routes to the same components |
| Layout header "Prices up to …" | Latest price date | K | Header | It loads the whole accuracy payload on every page. The cheaper `sessions/latest` is enough (a performance fix, no visible change) |

### 4.2 Operations (to Admin)

| Current surface | Capability | Action | Destination | Justification |
|---|---|---|---|---|
| Jobs (`/alpha-engine` for admins, `/jobs`) | Last night's steps, engine health, recent runs, every job, stored data | M | `/admin/alpha-engine`, Jobs section; `/alpha-engine/jobs` redirects | Operations in the public research destination; admins currently can't see Overview at `/alpha-engine` |
| Findings (`/findings`, admin) | Ideas tested, research feed, closest to proven, not measured yet | M + C | Research feed, closest to proven and not measured yet → Admin. Ideas tested → Records (already there) | Operational review; its research half already duplicates Records |
| Engine console (`/admin/alpha-engine`) | Pipeline health, range coverage, research ledger | C | Pipeline health → replaced by Sessions (P1 truth). Range coverage → kept. Research ledger → Records link | Pipeline health reads deprecated run-health semantics; P1 replaced them |
| (none) | Sessions, schedule and regime timing, usage | Add | Admin sections | Built in P1, P3 and P4 with no UI |

### 4.3 Code and API with no consumer (remove)

| Item | Evidence | Action |
|---|---|---|
| `loadRefreshStatus`, `loadSyntheses`, `loadContradictions`, `loadFundamentals` in `data.js` | No callers | Delete |
| `GET /api/alpha-engine/public/stock/:ticker`, `/my-stocks` | No UI callers (`/alpha-engine/my-stocks` already redirects to Portfolio) | P5 process (callers, jobs, traffic, deprecation), then remove |
| Page components after consolidation: `EvidenceTab`, `EvaluationTab`, `PotionsTab`, `KnowledgeGraphTab`, `ExperimentsPipelineTab`, `JobsTab`, `FindingsTab`, `IndexTab` | Content moved per the tables above | Delete with their tests, keeping the redirects |
| `potions.json`, `researchLedger.json` (static copies) | Validation's method list reads the output inventory (`/api/outputs`); records come from the library | Delete once the method list reads live data |

### 4.4 Kept untouched

- Community, Analysts and Research (`/research/*`) presentation.
- Every Alpha Engine API endpoint and artifact except the two in §4.3.
- Historical records.
- The Records and Overview copy and vocabulary standard in `CONTENT.md`, which will be updated to the new tab names.

## 5. Net effect

| | Today | Proposed |
|---|---|---|
| Public tabs | 5 (+3 for admins) | 5 |
| Public page routes | 18 | 9 (+ redirects for every old URL) |
| Pages reachable only by URL | 5 | 0 |
| Places showing operations | 3 | 1 (Admin) |
| Places listing research records | 4 (Library, Evidence, Pipeline, Graph) | 1 (Records), with per-record context |
| Places showing validation | 3 (Accuracy, Evaluation, Potions) | 1 (Validation) |
| Page components | 23 | 15 |

## 6. Delivery

| Step | PR | Shipped |
|---|---|---|
| P8.1 | #361 | Admin → Alpha Engine: Sessions, Schedule, Evidence usage, Jobs, Forward picks. Public tabs Overview · Research · Validation · Companies · Markets for everyone. `/overview`, `/jobs`, `/findings`, `/admin` redirect |
| P8.2 | #362 | Validation: live methods (`GET /api/alpha-engine/public/methods`, from Alpha Engine's output inventory), ranges, horizons, baseline benchmarks, approaches tested (linked to Research), grading rubric once. Evaluation, Potions and `potions.json` removed; `/evaluation`, `/potions`, `/research` redirect |
| P8.3 | #363 | Research: added topic filters (price ranges, forward strategy checks, base rates) with counts; lab rules and the directional-test table from Evidence. Evidence, Pipeline and Graph pages removed; `/evidence`, `/graph`, `/experiments` redirect. Base rates moved to Markets → Base Rates. Hard-coded fallback figures replaced by a dash; mobile title overflow fixed |
| P8.4 | #364 | `/horizons`, `/macro`, `/analogs` redirect to Markets views, keeping the query. The header date comes from the session record |
| P8.5 | (next PR) | Unused loaders, charts, CSS and `researchLedger.json` removed. `/stock/:ticker` and `/my-stocks` send `Deprecation` and log each call (P5 observation window); removal follows if nothing calls them |

**Not delivered, and why:**
- **Per-record study period (P8.0):** needs an Alpha Engine packaging change. Record pages show the study period
  when a record carries one, and the dataset otherwise.
- **Per-record citations:** the P3/P4 usage report counts use per output, not per research record, so a record
  can't yet say where TradeLoom cited it. That needs record ids in the evidence provenance.
- **Contradictions on records:** already present, as "Contradicts" links in each record's connected research. No
  separate section was added.

## 7. Decisions (owner, 2026-12-08)

1. **Tabs:** Overview, Research, Validation, Companies, Markets.
2. **Companies:** kept, after checking what it adds beyond Stocks. Stocks (`/assets`) is a market-quote directory
   (last, change, bid/ask, volume, watch), and its stock page links to the full research file. Companies is
   fundamentals research: sector medians and spreads, cross-sector studies, and a 120-company peer table. They
   share only search and identity.
3. **Unevaluated forward picks:** admin-only.
4. **Potions:** replaced by live methods and validation records.
5. **Knowledge graph:** standalone page removed; relationships stay on each record as connected research.
6. **Operations:** consolidated into the existing Admin interface.
