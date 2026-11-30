# AI Intelligence Implementation Plan

This is the analytical delivery plan under [the canonical architecture](UNIFIED_AGENT_ARCHITECTURE.md), not another agent architecture. Reuse existing numerical calculations, evidence records, research tools, memory and evaluation. Cursor owns configurable-agent infrastructure; Codex owns the bounded intelligence changes and integration verification described there. Antigravity's profile/schedule work is independent except at the named integration boundaries.

## Available Alpha Engine evidence and missing agent access

Existing availability below means code or read-contract availability, not verified production coverage. Every tool must return unavailable when data is absent and preserve source semantics and timestamps.

| Calculation or research output | Existing implementation or read | Current agent gap and incorporation |
| --- | --- | --- |
| Stored stock price ranges, horizon, volatility, historical/forward coverage | `alpha-engine/app/forecast/price_range.py`; `/api/console/forecasts`; platform `engineClient.getResearchConsole` | Not supplied to agent context. First change adds cutoff-safe read and optional `alpha_engine_forecasts` evidence; no forecast arithmetic in JS |
| Original prediction features, direction, horizon, rank and confidence semantics | `/api/predictions/{id}/trace`; `engineClient.locateResearchPrediction/getPredictionTrace`; `researchTraceService.verifyResearchTrace` | Existing execution research uses verified traces; LLM tools do not. Add a typed read tool using the existing verifier, tenant scope and publication cutoff. Locator output alone is not decision evidence |
| Discovery features and basic fundamentals | `app/discovery/feature_snapshot.py`; `FeatureRow`; research-data `feature_snapshot` table | Expose existing 1/5/20/63/252-day returns, volatility, drawdown, price percentile, volume anomalies, revenue/share growth and sector-relative performance. Verify actual publication availability; date labels alone do not establish historical availability |
| Cross-asset benchmark behavior | `app/core/price_context.py`, `build_price_context_for_event`; defaults SPY, QQQ, XLK, HYG, LQD | Existing benchmark returns and relative returns are not available through the current five tools. Project persisted features or expose an AE read that invokes this existing calculator; do not implement another JS return engine |
| Sector peer context | Discovery snapshot sector/industry and `sector_return_63d`, `peer_relative_return_63d`; company read | Use sector/industry as explicitly labeled peer proxies. Current company read chooses latest data, so it is not automatically replay-safe. Sector co-membership is not proof of supplier/customer relationships |
| ML model validation and training windows | `/api/console/ml`; research-data `ml_models`; validation gate and feature importance fields | Supply model ID, horizon, training/validation dates, gate status and importance where available. Operational active status is not predictive accuracy. Explicitly authorize the console's fallback to ML_MODEL_TENANT; never let model requests choose another tenant |
| Strategy comparisons and outcomes | `/api/predictions/benchmarks/matched`; `pairwise_benchmark.py`; strategy/regime performance reads | Return existing matched sample counts, coverage, baselines and caveats. These historical matched observations explicitly do not establish prospective or verified out-of-sample skill. Add outcome-availability cutoff before retrospective use |
| Consensus and attribution | `getConsensusSignals`, `getTickerAttribution`, `getTickerAccuracy`, prediction trace | Separate current aggregates from original decision-time features. Use dated snapshots when replaying; do not join later accuracy into earlier research |
| Packaged statistical research findings | `app/research/findings.py`, `findings_data/pit_findings.json`; forecast console includes some findings | Preserve hypothesis IDs, evidence class, sample/date counts, uncertainty and unsupported results. Do not insert today's packaged findings into a historical run without a verified availability date |
| PIT beta and residual volatility | `app/research/pit_features.py`: beta63, idio63 and other features in the offline panel | Real existing calculations, but no verified production per-symbol API was found. Expose a bounded projection of existing artifacts or wrap existing calculations in AE; do not rebuild the laboratory or promise live coverage |
| Macro observations | research-data `macro_series`; FRED adapters | Observation date is not release/vintage availability. Restrict to current descriptive context until release/vintage provenance supports replay |

The temporal-correlation strategy is not a validated generic relationship API: its implementation includes placeholder correlation behavior. Do not expose its labels as measured cross-asset evidence. No verified general supplier/customer graph or generic pairwise lead-lag service was found.

## First bounded change implemented locally

`build_forecasts(..., as_of=<timezone-aware timestamp>)` now selects only forecasts created by the cutoff and with feature dates no later than that cutoff. It reuses the existing row projection and calibration calculations. Research responses exclude outcome labels, experimental-direction narratives and today's packaged findings. Forward calibration uses only outcomes evaluated by the cutoff; historical calibration requires a completed test window and computation by the cutoff. Latest UI reads retain their existing behavior.

The optional source `alpha_engine_forecasts` is registered in the existing production evidence factory. It uses the existing engine client, requests no more than three symbols per collection, validates the research response contract and carries ranges, calibration, units and non-directional limitations into the existing evidence format. The existing `get_research_evidence` implementation can read the registered source once the agent is allowed to select it.

Activation is intentionally explicit: no existing agent definition or source allowlist is changed. Cursor's configuration adoption must expose this source and update tool-description generation; the current planning prompt still advertises news/filings only. Registering a source is not the same as enabling it on a deployed agent.

Capture limitation: the current evidence registry requires retrieval by its cutoff. The new adapter does not backdate a fresh fetch, so a historical request must use a captured snapshot; it can return unavailable on scheduled reads whose permitted retrieval cutoff has already passed. The AE read itself supports dated stored forecasts, but a broader registry distinction between knowledge cutoff and actual capture time needs the shared handoff below. No claim of universal historical evidence availability is made.

Files and tests are reserved in the canonical ownership map. No schema, personality, scheduler, risk-policy or shared tool-permission changes are included in this slice.

## Meaningful investigation tools

Extend the existing gateway; do not introduce a parallel tool runtime. Cursor retains configuration validation, while Codex supplies deterministic read capabilities and contracts.

| Capability | Existing services to extend | Output and boundary |
| --- | --- | --- |
| `get_alpha_engine_research` | Existing verified research trace and forecast evidence | Source-owned values, method/horizon, provenance, uncertainty and availability; no model-generated arithmetic |
| `find_related_companies` | Existing company/discovery catalog plus dated sector/industry data | Bounded peer candidates with relationship type, source and date. Distinguish sector proxy, documented business link and unverified candidate |
| `get_historical_market_context` | Existing bars, regime history, discovery features and price-context calculators | Observed path, drawdown/volatility and benchmark context from AE; exact calendar/trading-session units |
| `get_cross_asset_context` | AE benchmark-relative context and existing PIT artifacts | Benchmark-relative performance, beta/residual risk where actually available; no claim of causality from correlation |
| `get_filing_sections` | SEC fetcher, evidence registry and company identity resolver | Versioned filing sections and financial facts, accession and section/period/unit citations |
| `search_news_evidence` | Existing news fetcher and evidence registry | Targeted, bounded content with source IDs and availability, not a repeated read of the initial snapshot |

Separate research authorization from trade eligibility. Allow research on validated related symbols within configured sources, asset scope, exclusions and expansion budget. Keep existing BUY eligibility, universe and deterministic risk checks unchanged. A tool result does not promote a symbol into an executable universe.

Resolve newly investigated symbols through existing catalogs/providers. Require a reason for expansion and record the relationship provenance. Default limits should bound total new symbols, network reads, content bytes and model calls. Capability definitions stay code-owned; user/admin selection is data-driven through Cursor's configuration.

An initial useful workflow is: select a shortlisted company, retrieve documented sector peers, inspect existing relative performance and drawdown, read a relevant filing section, then state whether the original thesis survives. It should work identically for a private research partner and a trader research cycle, with only authorized context differing.

## Evidence depth and integrity

1. Retain SEC submission metadata for discovery, but retrieve the primary filing document and requested sections for analysis. Resolve CIKs beyond the current hardcoded map through an approved SEC identity source. Extract dated, accession-linked revenue, margins, cash flow, debt and guidance disclosures where present. Preserve units, periods and amendment provenance; never infer that a filing's existence proves a financial claim.
2. Extend news retrieval beyond `include_content=false` and 600-character summaries where the existing provider permits content access. Use article identifiers/provider endpoints and bounded extraction; do not let the model submit arbitrary URLs. Label metadata-only or excerpt-only fallbacks explicitly.
3. Separate `publishedAt`, first known `availableAt`, document version and actual `retrievedAt`. Both current external fetchers clamp retrieval time to the historical cutoff, which can make a new fetch appear old. Remove that behavior with tests. Historical claims require captured versions or independently supported historical availability, not manufactured timestamps.
4. The evidence registry currently processes sources alphabetically and items oldest-first until a shared byte/item cap is filled. Long filing passages can starve other sources. Use bounded per-source/per-symbol selection, track excluded evidence and prioritize relevance/freshness under deterministic policy.
5. Enforce evidence-ID references for actionable claims; source identity alone does not prove a claim is supported. Add cited numerical-fact checks against source values. Treat extracted text as untrusted data throughout.

## Memory and reasoning changes

Preserve original conclusions, including HOLD, confidence as an uncalibrated score, source IDs, horizon, competing hypothesis and invalidation condition. Existing report/session/thesis/BotEvent records remain the storage; no new memory database.

Observed outcomes need fixed horizons and observed/evaluated timestamps. A missing mature outcome remains pending. Keep price movement, benchmark-relative movement, actual simulated P&L and substantive thesis resolution separate. Reuse AE outcome and performance readers; do not ask the LLM to calculate them or treat a rising price as proof that the business explanation was right.

Prompt assembly should ask the model to identify relevant previous conclusions, contrary evidence and changes in judgment, with source references. Require a substantive reason for persistence or revision rather than repeating past prose. User corrections are claims until independently verified. Private viewer memory never flows into shared agent research.

Make changes observable through existing artifacts: hypothesis IDs, evidence references, original action, decision horizon, later observations and revision rationale. Compare memory enabled/disabled against the same frozen evidence through the existing comparison path; fluency and repeated confidence are not success metrics.

## Short MR sequence

| MR | Scope | Ownership and dependency | Acceptance |
| --- | --- | --- | --- |
| INT 1 Alpha Engine evidence | Cutoff-safe forecasts plus optional source; then verified trace/discovery-feature projections without recomputation | Codex AE reads/adapters/tests; Cursor owns allowlist activation. Forecast slice implemented locally | Stored numbers preserved; no future-created forecasts/outcomes; source opt-in; empty/invalid data handled honestly |
| INT 2 Investigation breadth | Extend current tools for peers, historical context and benchmark relationships; separate research scope from trading eligibility; remove echo-only planning dependence | Codex capability code; gateway/plan-description edit window explicitly handed off with Cursor. No dependency on profiles/schedules | Out-of-shortlist research works within bounds; does not authorize BUY; existing numerical readers used; partial data stays explicit |
| INT 3 Substantive evidence | Filing sections/financial facts, news body access, real timestamps, evidence coverage and claim citations | Codex fetchers/registry tests; Cursor adopts selected sources and budgets. Registry edits flagged before work | Known filings/news fixtures support substantive claims; cutoff/version/amendment handling; no timestamp fabrication; sources cannot starve silently |
| INT 4 Outcome-informed reasoning | Fixed-horizon memory including abstentions, competing hypotheses, revisions and evidence checks | Codex outcome adapters/tests; shared decisionMemory/prompt edit window with Cursor | Future outcomes excluded; pending outcomes retained; memory isolation; same-evidence comparison and cost attribution |

INT 2 and INT 3 can have independent adapter work, but shared gateway/context edits must not race Cursor's adoption. Cursor may implement configuration, private conversation and comparison now. Antigravity may implement profiles and reference-only schedule authoring now. Only their installation/publication/dispatch interfaces depend on the canonical corrections.

## Verification and limits

### Second slice implemented against Cursor analytical tools

The existing `agentAnalyticalTools` now passes the investigation session into its readers. Forecast reads require the cutoff-safe forecast contract. Market/history tools call an additive `/api/market/research-context` read, which wraps Alpha Engine's existing coarse price-context calculator and regime reader. It projects backward-looking values only, omits future labels and placeholder drawdown fields, and includes bar fingerprints and explicit calendar-day return units. No financial formulas were duplicated in JavaScript.

Related assets now come from explicit sector/industry matches in the existing company directory, not the global ranking list. These are labeled current metadata proxies, not proven competitors or historically verified constituents. The gateway caps aggregate expansion at eight symbols (or a lower server-provided limit), supports explicit symbol exclusions, and isolates expansion grants per research session. Trade eligibility and recommendation validation are unchanged.

Limits: market context is reconstructed from currently stored bars, not a guarantee of historical data vintages. Discovery reads filter feature date but do not establish original publication availability. The current Research Partner session path still does not execute the shared analytical tool gateway; Cursor's common-tool adoption remains an integration dependency. Source configuration and persistent mandate-to-research-scope mapping remain Cursor-owned.

Validation for this slice: 36 JavaScript tests across eight selected suites passed; 29 Python tests across market research, forecast evidence, price ranges, trace and research console passed. An additional HTTP route test then passed together with the seven market-context tests (30 distinct Python tests total). Tests cover peer research without peer BUY permission, aggregate expansion limits, exclusions, session isolation, dated-source mismatch refusal, reused AE numerical values, absent benchmarks, insufficient histories and HTTP input validation. No deployment or live provider calls were performed.

New cross-service tests cover registry-to-tool/report source identity, future evidence rejection, future historical-bar rejection and foreign/same-session memory exclusion before prompt serialization. Adapter tests cover engine contract compatibility, unchanged ranges, opt-in behavior, bounds and refusal to backdate retrieval. Python fixtures cover forecast creation times, outcome/calibration cutoffs, timezone validation and absent data.

No paid model calls, live provider evidence retrieval, deployment or schema migration was performed. Passing these fixtures establishes integration boundaries, not improved predictive effectiveness. Live coverage, document extraction quality, completed public/private conversation isolation and schedule dispatch still need their corresponding implementations and acceptance runs.

## Outcome memory and selective investigation release

The user reprioritized outcome-informed memory, selective investigation, persistent hypotheses and executable methodologies ahead of substantive filings/news ingestion. The implemented workflow audit and acceptance scope are in [AI_INTELLIGENCE_RELEASE_AUDIT.md](AI_INTELLIGENCE_RELEASE_AUDIT.md). The earlier INT 3 document-ingestion expansion remains deferred. Research Partner now uses Cursor's extracted `researchExecution.js`; analytical changes reuse that path and preserve its owner/viewer authorization boundaries.
