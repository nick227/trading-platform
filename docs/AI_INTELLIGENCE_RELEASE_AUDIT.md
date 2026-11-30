# AI intelligence release audit — 2026-11-30

This audit covers the existing Stock Trader, Momentum, and Research Partner research paths. It extends the canonical architecture, not the conversation or schedule design. The release reuses BotEvent/research bundles, ResearchSession reports, ResearchThesis/ResearchThesisAssessment, immutable configuration methodology, the existing gateway and usage governors. No database migration, runtime, scheduler, provider, or document-ingestion pipeline is added.

## Evidence available for this audit

Code was traced through prompt assembly, tool execution, output validation, persistence and subsequent memory loading. A read-only query of the configured database found two canonical Momentum `decision_made` rows without complete research payloads and no complete public Stock Trader payloads in the bounded query. Those rows establish neither retrieval behavior nor token consumption. The ResearchSession aggregate could not be verified with the configured generated Prisma client. This is not a production execution audit. Actual retrieval statements below are either deterministic code behavior or explicitly identified fixture executions; live tool coverage and predictive improvement are not claimed.

## Existing workflows, before this change

| Flow | Initial model input | Independent retrieval capability | What actually executes | Influence on conclusions and gaps |
| --- | --- | --- | --- | --- |
| Momentum | Fixed supported symbols; price, SMA20/SMA50, price-vs-SMA20, 5/20-bar return, volume ratio, regime; static company narratives; dated catalysts empty; simulated cash/positions | None in the original single-call path | Code fetches 120 calendar days of bars for each symbol and a regime read, then makes one model call. No model-directed tool call | Prompt explicitly favors technical momentum; confidence/action/allocation/exit rules are sanitized. Static narratives can imply unsupported business catalysts. Regime lacked a session check; historical accounting could include later fills. Prior decisions were recorded but not fed back |
| Stock Trader, one-shot | Objective/risk limits, deterministic shortlist and full ranking/exclusions, paper portfolio, optional mandate | None; pinned definition authorizes one model call | Screener computes price/SMA/returns/volume/liquidity score and selects candidates, then one completion | BUY eligibility remains deterministic. Natural-language evidence is required for actions but is not a factual entailment check. Screening bias precedes the model |
| Stock Trader, tool-guided | Same snapshot plus eagerly assembled news/filing records and five cycles of decision memory | Metrics, candidate comparison, portfolio, historical bars, evidence; configured agents may select existing Alpha Engine analytical tools | Model selects up to three requests. Metrics/comparison/portfolio echo the initial snapshot; evidence tool rereads preassembled records. A definition with three calls permits follow-up | Final model sees snapshot and results. Old follow-up shortcut could synthesize without the full final decision context. Memory omitted HOLD and confidence; measured variable-age price changes, not comparable forecast outcomes |
| Research Partner | Mandate objective/interests/watchlist/hypotheses/horizon/exclusions, question, external evidence, optionally parent report and feedback, configured personality | Optional planner selects news/filings and symbols; configured analytical tools use the shared gateway | External evidence assembled before synthesis; every enabled analytical tool ran on the first two watchlist symbols, whether relevant or not | Findings cite source IDs and uncited findings become inconclusive. Failed analytical reads were converted into citable placeholder records. Thesis records existed but were not routinely loaded or revised by research. Methodology primarily changed prose |

Prompt owners: `ai/strategies/catalystMomentumStrategy.js`, `ai/strategies/stockTraderDecision.js`, `ai/stockTraderReasoningAgent.js`, and `researchPartner/researchPlanner.js` / `researchExecution.js`. Numerical context originates in `researchContext.js`, `stockScreener.js`, `stockTraderContext.js`, the existing engine client and analytical readers. Exact effective prompts are assembled there; provider usage receipts are the authority for token usage.

## Implemented analytical behavior

### Outcome-informed memory

`decisionMemory.js` reads prior completed decisions from both Stock Trader decisions and Momentum bundle evaluations. It retains HOLD, original confidence (explicitly uncalibrated), thesis, evidence, risks and persistent analytical reviews. It excludes other bot IDs, same/future decision sessions, and decisions created after the research cutoff, including historical backfills. Later fills are filtered from observed paper fills.

Each retained decision includes the existing subsequent price observation and a separate fixed-calendar-horizon observation. Original recorded horizons are preserved; missing legacy horizons use an explicitly labeled seven-calendar-day evaluation, not an invented original forecast. Pending outcomes are distinct from missing prices. Closed/missing target sessions remain unavailable; the reader never advances to a later price. All price observations remain separate from simulated P&L and substantive hypothesis validation. Existing dated close reads and the memory percentage calculation are reused.

Research Partner owner research reads five prior completed owner sessions and existing theses, never viewer conversations. Company-specific findings can retain symbol, confidence and horizon; subsequent sessions receive their fixed-horizon observations. General business claims without a recorded asset/date remain not-applicable for automatic market outcome evaluation. The multi-session acceptance fixture verifies that a second session receives the earlier 0.7 confidence, original conclusion, and a -10% observed price change before revising its hypothesis.

### Selective investigation

Configured Research Partner sessions now make a bounded planning call and execute only explicitly requested tools, rather than a tool-by-watchlist sweep. Every request identifies a question and analytical purpose. News/filing requests can specify an authorized symbol; the existing source registry is invoked only when selected, and configured source permissions are checked separately from the shared tool name. No source selected means no source fetch. Exclusions and session-local peer expansion remain gateway responsibilities.

Stock Trader plans from candidate identities, eligibility, objective, risk, memory and an evidence manifest rather than full market/evidence bodies. External sources are fetched on demand. Source bodies appear once in final synthesis. Final prompts omit repeated ranking/exclusion payloads and use references for tool outputs that exactly repeat supplied metrics or portfolio state. Full snapshots and tool results remain in audit storage. Optional follow-up calls retain complete decision context and obey the definition/instance call ceiling.

Momentum instances with a pinned tool configuration use the same existing bounded research loop with their technical decision contract. Unconfigured legacy Momentum and pinned one-shot Stock Trader remain single-call paths; they still receive memory and shared analytical instructions. This release does not silently turn a one-call legacy definition into an investigative multi-call definition. Configuring tools is required for Momentum retrieval; Stock Trader retains its registered research-mode ceiling.

Tool requests, their questions, results/status, output hashes, byte counts and call counts remain recorded. Model receipts include all phases; Stock Trader and Momentum record input bytes per phase, and Research Partner records planning and synthesis usage. Input bytes are not token counts. No claim of a measured production token reduction is made.

### Persistent hypotheses

The shared analytical review contract carries stable hypothesis IDs, statement, status, confidence, assumptions, invalidation condition, revision reasoning, citations and model-assessed incorrect assumptions. Unchanged hypotheses carry forward. Unknown IDs, invented citations, unsupported revisions and reactivation of retired IDs are rejected. A revised assumption must exist in the original hypothesis; an adverse price move alone is not evidence of a business explanation being false.

Trader reviews persist in existing immutable decision bundles. Research Partner updates existing ResearchThesis/ResearchThesisAssessment within its research completion transaction, with the detailed review in the session report. Original statements/reports remain readable; revisions append assessments. Owner hypotheses are never written from viewer research. Viewer requests use published configuration/context and keep their results in the existing viewer-scoped session path. No separate hypothesis or memory store is added.

### Methodology changes investigation requirements

The existing configuration values are executable research contracts:

| Methodology | Required investigation behavior |
| --- | --- |
| `evidence_first` | At least one `verify` request for a decision-relevant observation |
| `hypothesis_seeking` | At least one `discriminate` request with an explicit alternative explanation and expected distinguishing observation |
| `contradiction_seeking` | At least one `challenge` request seeking disconfirming evidence |

The same tools and evidence can be used with each methodology; a plan valid for one is not automatically accepted by another. Empty plans represent abstention, not successful verification. Methodology does not expand permissions or override trading eligibility. Legacy one-shot paths can follow these reasoning instructions but cannot claim to have executed an investigation.

## Integrity corrections and remaining limits

- Unavailable tools remain unavailable results, never citable source placeholders.
- New news/filing captures retain actual retrieval time. The previous clamp falsely made fresh retrievals appear available before a historical cutoff. Current Research Partner reads retain their request-time knowledge cutoff while measuring actual capture time after retrieval; the registry allows this only on the current session. Historical research still needs actual captures that satisfy the strict registry contract; some previously accepted source reads will correctly become unavailable. This does not add richer filing/news ingestion.
- Momentum rejects future, unordered or stale bars, requires a session-matching regime label, and filters later simulation fills from historical accounting. Static company narratives are omitted from its analytical prompt.
- Citation validation establishes source identity, not that the cited source entails a natural-language claim. Trading evidence strings still require qualitative evaluation; this release does not certify all conclusions as factually supported. Confidence remains uncalibrated. Recorded incorrect assumptions are attributed model assessments backed by source references, not mechanically proven economic causality.
- Market observations reconstructed from stored data do not establish historical data-vintage integrity. Existing Alpha Engine warnings continue to apply. Missing fixed-horizon observations remain missing.
- This is auditable memory and investigation, not weight training, a new forecast model, or proof of incremental investment skill. Existing evaluation services can compare stored runs; no paid/live A/B or prospective accuracy claim is included.
- Cursor's public-profile/conversation and Antigravity's scheduling work is independently evolving. Shared acceptance tests are run against the current working tree; their implementation is not duplicated here.

## Acceptance

Dedicated tests cover methodology differences on identical capabilities; request deduplication and permission failures; source-on-demand behavior; unavailable evidence; HOLD/confidence/fixed-horizon memory; future backfills; private viewer exclusion; hypothesis challenge/revision/retirement; retained real evidence capture times; and complete Momentum and multi-session Research Partner execution using deterministic providers. Existing Stock Trader paper lifecycle, spend, risk, cache, evidence and gateway regressions are included. Tests use fixtures and make no paid model calls.

Verification completed: 70 suites / 305 tests passed in the broad regression run. The subsequent live-capture correction passed 26 tests across five affected suites, and published-configuration isolation passed with 17 tests across three suites. These runs cover 307 distinct tests in total. `git diff --check` passed. Partial-budget failure after a paid planning call retains the closed claim rather than allowing repeated planning spend. No intelligence integration test remains failing; production migration/deployment and prospective model performance were not tested.

Release regression on 2026-11-30 supplied the investigation question and purpose in the existing personality and stock-trader fixtures. Those fixtures passed with the selective-plan contract. The unrelated simulator provider check still leaves one queued internal simulation order in `needs_reconciliation`.
