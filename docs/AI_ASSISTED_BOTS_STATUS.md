# AI-assisted bots — current status

Status date: 28 November 2026. This is a code and operations reading of the repository, not a production attestation and not a performance claim. The next release plan that follows from this audit is `docs/AI_BOT_NEXT_RELEASE.md`.

Three AI-assisted trading bots exist. All of them are paper-only. None of them can place a live broker order, size a trade, or waive risk. The model proposes BUY, SELL, or HOLD. Deterministic services validate the proposal, size the order, and simulate the fill.

Activation is not implied by the code being present. The legacy momentum bot is the only line whose scheduler is on unless an operator turns it off. The flagship and the personal trader stay idle until explicit spending flags, budgets, and (for the flagship) a readiness preflight are set.

## Snapshot

| Bot | Identity | Reasoning | Scheduler | Default state |
| --- | --- | --- | --- | --- |
| AI Momentum & Technical Breakout | `tmpl_ai_catalyst_momentum`, bot `bot_canonical_ai_catalyst_momentum` | One model call. Technical snapshot over 10 symbols. | On unless `ENABLE_AI_SCHEDULER=false`. 9:45 a.m. and 4:30 p.m. New York, weekdays. | Canonical platform bot is created by the daily job. |
| Flagship AI Stock Trader | `tmpl_ai_stock_trader`. v1 `1.0.0` one-shot. v2 `2.0.0` tool-guided. Bot `bot_platform_ai_stock_trader_v1`. | v2: plan call, then decision call. News and SEC filings. Decision memory. | Registered only when `ENABLE_FLAGSHIP_STOCK_TRADER=true`. 9:50 a.m. and 4:45 p.m. New York, weekdays. Job still no-ops without `ENABLE_AI_PAID_CALLS=true` and an enabled paper bot. | Created disabled, pinned to v2. Not migrated from an existing v1 bot. |
| Personal AI Stock Trader | Same strategy id and v2 definition. Bot id `bot_personal_ai_<userId>`. | Same v2 research path as the flagship, on the user's sector universe. | No cron. Cycle and paper settlement are authenticated API calls. | Created only after the user saves a structured setup. Spending still requires `ENABLE_USER_AI_TRADERS=true` and `ENABLE_AI_PAID_CALLS=true`. |

Shared owner for the two platform bots is `usr_platform_canonical`. The personal bot is owned by the signed-in user and bound to that user's default simulated paper portfolio.

## Authority split

This boundary is implemented, not only documented.

- **Definition registry** (`server/src/services/ai/botDefinitions.js`). Immutable `id@version`. An instance cannot change provider, model, context modules, tool list, call budget, or risk policy. Registered providers are `openai` and `mock`. The only registered risk policy is `stock_trader_paper_v1`. The legacy momentum bot is outside this registry.
- **Research.** The model reads a bounded snapshot and, on v2, up to three approved tool requests. It does not browse the web, pick URLs, or compute binding quantities.
- **Risk** (`stockTraderRiskPolicy.js`). BUY requires confidence of at least 0.65. Position cap is at most 20% and $2,000 notional, and the instance cap can only be tighter. Session realized-loss stop is 5% of allocated capital. Gross exposure cannot exceed allocated capital. SELL is limited to unreserved holdings.
- **Execution.** Orders are queued for the next session open (`entryType: next_open`). Unknown outcomes are quarantined as `needs_reconciliation` and are not blindly resubmitted (`paperExecutionClaims.js`).
- **Spend.** Flagship calls reserve and settle integer cents in `AiUsageBucket` / `AiUsageCall` before the provider is called. A missing budget fails closed.

Provider default is `gpt-4o-mini` through `OpenAIProvider`.

## 1. Legacy momentum bot

Code: `catalystMomentumStrategy.js`, `aiBotService.js`, `aiStrategyDailyJob.js`, `aiStrategyMarketOpenJob.js`.

This is the original autonomous AI strategy, named AI Momentum & Technical Breakout. It is independent of the flagship. The flagship bootstrap explicitly refuses to mutate this bot.

**Universe.** `SPY`, `QQQ`, `AAPL`, `MSFT`, `NVDA`, `AMZN`, `GOOGL`, `JPM`, `XOM`, `META`. The system prompt tells the model that no live external news feed is connected and that it must not invent headlines. Dated catalysts are included only when the research context already has them.

**Daily cycle.**

1. Resolve the latest completed session from Alpha Engine bars. Skip if the feed is stale.
2. Fill already queued simulated orders for that session.
3. One structured model call. Output must be a decisions array over the ten symbols.
4. Code caps actionable orders (maximum two), allocation (20%), and exit-rule bounds. SELL is rejected when the portfolio does not hold the symbol.
5. Queue next-open paper orders.
6. Mark the paper book and publish forward strategy evidence.

**Schedule.** With the scheduler left at its default, this job runs. `ENABLE_AI_SCHEDULER` defaults to enabled; only the string `false` disables it. Market-open processing is 9:45 a.m. New York. Research is 4:30 p.m. New York. Weekdays only.

**Operator surface.** Admin routes can trigger research, list cycles, and inspect decisions (`/api/admin/controls/run-ai-research`, `/api/admin/ai/cycles`, `/api/admin/ai/decisions`). Strategy routes under `/api/ai/strategies/:templateId` expose run, decisions, status, market-open, and a five-stage pipeline (`market_data_ingestion`, `pending_order_execution`, `ai_research_decision`, `portfolio_valuation`, `strategy_evidence_publication`).

**Protective exits.** After fills, the same pending-execution pass can sell a held lot when the session close breaches the stop or take-profit stored on the entry audit, falling back to bot-level exit rules.

**Status.** The pipeline, claim/idempotency behavior, and paper lifecycle are covered by integration tests (`aiStrategy`, `aiUnattendedPipeline`, `aiAutonomousPaperTrading`). This line does not use the durable flagship usage governor. A scheduled run with a configured provider key can spend money without the flagship flags.

## 2. Flagship AI Stock Trader

Code: `aiStockTraderStrategy.js`, `aiStockTraderBotService.js`, `stockTraderResearchService.js`, `stockTraderReasoningAgent.js`, `aiStockTraderDailyJob.js`, `aiStockTraderMarketOpenJob.js`, `flagshipBetaReadiness.js`.

Operations runbook: `docs/FLAGSHIP_AI_BETA_OPERATIONS.md`. Version notes: `docs/VANILLA_AI_STOCK_TRADER_V2.md`.

**What v1 and v2 are.**

| | v1 `1.0.0` | v2 `2.0.0` |
| --- | --- | --- |
| Mode | `one_shot` | `tool_guided` |
| Model calls per session | 1 | 2 (plan, then decision) |
| Tools | none | `get_stock_metrics`, `compare_candidates`, `get_portfolio_state`, `get_historical_prices`, `get_research_evidence` |
| Evidence | none on the definition | `news`, `filings` |
| Token budget | 1,000 | 3,000, plus a 500-token planning budget in the runbook |
| Decision memory | not loaded | last 5 completed cycles, fail-closed if the read fails |

New platform bots are created with `createAiStockTraderAgentConfig()` (v2) and `enabled: false`. An existing v1 bot is not rewritten. `upgradeDisabledPlatformStockTraderToAgent` migrates only a disabled bot with zero executions. Control script: `server/scripts/flagshipStockTraderControl.mjs` (`--initialize`, `--migrate-v2`, `--status`, `--preflight`, `--smoke-provider`, `--enable`, `--disable`). Smoke is one real paid call. Status, preflight, initialize, migrate, and disable do not call the provider.

**Research cycle (v2), after the gates pass.**

1. Confirm the session is the expected completed NYSE session and that SPY bars include that session. Stale data skips the paid call.
2. Settle queued paper orders first.
3. Optionally promote a few symbols from discovery into the screened universe. Off unless `universe.dynamicDiscovery.enabled` or `AI_STOCK_TRADER_DYNAMIC_DISCOVERY=true`. Cap 1–15, default 5. Promotions must exist on the paper daily bar feed.
4. Screen the universe. Held names stay in view. Shortlist is capped (15, or up to 25 when promotions exist).
5. Assemble context modules `market`, `portfolio`, `objectives`, `risk`, plus decision memory and external evidence.
6. Claim one BotEvent per bot, strategy version, and session. A second worker does not get a second provider call.
7. Plan: the model may request zero to three tools. Unknown tools fail the cycle.
8. Decision: strict validator. The model does not authorize size.
9. Queue at most `maxOrdersPerCycle` (default 2, hard max 2) paper orders for the next session open.
10. 9:50 a.m. job fills those queued orders. It does not research.

**Universe.** Default is the same 10-symbol curated list, type `curated` or `watchlist`, 1–100 tickers. Objectives: `balanced_growth`, `capital_preservation`, `growth`. Allocated paper capital default is $10,000.

**Evidence actually wired.** `createProductionExternalEvidenceRegistry` attaches news and SEC filings. Adapter ids `reddit` and `search_interest` exist and are tested, and they are attached only when a caller passes those fetchers. The v2 definition does not list them, so the production cycle does not request them.

**Public product.** `/ai-stock-trader` reads `GET /api/public/ai-stock-trader`. That route never starts a model call. It shows paper performance, research records, candidate evidence, a decision journal, equity history, and deterministic portfolio and performance intelligence. An uninitialized bot renders an explicit empty state. Discovery is also public at `/api/public/ai-stock-trader/discovery`.

**Readiness.** `evaluateFlagshipAiBetaReadiness` returns `ready_for_operator_enable` only when every check passes: platform-owned paper bot, pinned v2 with two calls, execution caps, the three enable flags, budgets covering two reserved calls, an API key present, usage tables reachable, fresh SPY session, reconciled FIFO book, zero unresolved executions, emergency stop clear, a provider smoke newer than 24 hours, and `AI_STOCK_TRADER_DB_INTEGRATION_ATTESTED=true`. That last flag is an operator attestation. Unit tests do not set it. Preflight does not enable the bot.

**Status.** Research, risk, accounting, claims, jobs, definitions, dashboard, and the beta gates have unit coverage, plus `flagshipBetaAcceptanceE2E`. CI uses a fake model and synthetic bars. A green suite does not mean the flagship is enabled in any environment, and it does not measure investment edge.

## 3. Personal AI Stock Trader

Code: `personalAiTraderService.js`, `copilotProposalService.js`, `PersonalAiTraderCard.jsx`. Routes on `/api/ai/personal-trader` and `/api/ai/copilot-proposals`.

This is the same v2 stock-trader definition, instantiated per user. Configuration rejects any field other than `riskProfile`, `sectors`, `approvalMode`, and `enabled`. There is no free-text mandate, which is the prompt-injection control.

**Risk profiles (code caps, not model advice).**

| Profile | Position | Order notional | Orders per cycle | Default stop |
| --- | --- | --- | --- | --- |
| conservative | 10% | $1,000 | 1 | 3% |
| balanced | 15% | $1,500 | 2 | 4% |
| growth | 20% | $2,000 | 2 | 5% |

Sectors come from the company directory. The symbol list is the intersection of those sectors with the tradable set, then extra directory names, capped at 40.

**Approval modes.**

- `paper_veto_1s` (default): a copilot proposal is posted. If the user does not cancel it, and the price has not drifted more than 3%, it can queue after one NYSE session.
- `require_approval`: nothing queues unless the user approves before the exchange deadline.
- `autopilot`: actionable intents go straight to the deterministic paper order queue.

Approve and cancel are compare-and-swap on the proposal row. Deadlines use the exchange calendar.

**Spend.** Separate per-user governor. The cycle returns `personal_ai_spending_not_enabled` unless both `ENABLE_USER_AI_TRADERS` and `ENABLE_AI_PAID_CALLS` are `true`. The lifecycle UI also treats a missing `AI_USER_TRADER_MONTHLY_BUDGET_CENTS` or platform monthly budget as a spending gate.

**Product surface.** Strategies catalog and workshop link to `/ai-stock-trader#personal-ai-trader`. The card loads and saves configuration and shows a lifecycle badge (`not_configured`, `paused_by_user`, `proposal_pending_review`, `order_queued_next_open`, `paused_spending_gate`, `managing_active_positions`, `awaiting_next_close_research`). The card does not call `run-cycle`. Copilot review is a separate inbox (`CopilotProposalsInbox.jsx`).

**Status gap.** Lifecycle copy tells the user that research runs after the 4:45 p.m. New York close. The scheduler does not register a personal-trader job. A cycle runs only when something calls `POST /api/ai/personal-trader/run-cycle`. Paper settlement runs at the start of that cycle and via `POST /api/ai/personal-trader/settle-paper`. There is no personal equivalent of the flagship 9:50 a.m. fill job. Until a scheduler or worker calls those routes, an "active" personal bot does not research or fill on its own.

The queued-order lifecycle line also says fills happen at the next session close. The order record is `next_open`, and the shared fill path settles scheduled simulated executions for the current session. The user-facing sentence and the execution model disagree.

## Shared supporting systems

| Module | Role | What it is not |
| --- | --- | --- |
| Stock screener | Deterministic eligibility and indicators before any model call. | A trading strategy. |
| Stock discovery | Theme and sector scan, public explorer, optional flagship promotions. | Automatic trading of every discovered name. |
| Decision memory | Prior decisions and subsequent price changes, fingerprinted into the v2 snapshot. | Realized P&L, accuracy, or training. |
| Evidence registry | Point-in-time news and filings. Raw text is data, not instructions. | Web search chosen by the model. |
| Research tool gateway | Five read-only tools, symbol must be on the shortlist or already held. Historical lookback 1–120 sessions. | Order tools. |
| Usage governor | Atomic reserve/settle in cents for flagship and per-user personal scope. | A billing product. |
| Portfolio intelligence | Concentration and thesis health from the paper book. | A model judgment. |
| Performance intelligence | Strengths and weaknesses from recorded paper results. | A claim of edge. |
| Evaluation lab | Offline replay of frozen decisions against a passive SPY arm and a technical baseline. Same sessions, capital, fees, slippage, and next-open ledger. | A live service or a license to publish performance. |
| Pipeline tracker | Five stages, used by the legacy daily job. | Flagship preflight. |

Evaluation lab details are in `docs/AI_BOT_EVALUATION_LAB.md`. Decision memory details are in `docs/AI_DECISION_MEMORY.md`. Definition rules are in `docs/AI_BOT_DEFINITIONS.md`.

The lab refuses future-dated evidence and duplicate same-symbol decisions. Sharpe is reported only after 20 return observations. It does not model spreads, borrow, taxes, dividends, or market impact. Fixture tests prove the mechanics. They do not prove that historical signals existed or that the model has an advantage.

## What is safe to say externally

- The flagship page can show recorded paper fills, research metadata, and simulation performance when those rows exist.
- It must not be described as live trading, as running whenever the page loads, or as having a demonstrated edge.
- Public payloads omit raw prompts, provider secrets, and source documents.
- Research Partner (paper strategy studio, evidence monitors) is a separate user-directed workflow. It is not one of these three bots. Its monitor cron (`ENABLE_RESEARCH_PARTNER_MONITORING`) does not call a model.

## Test coverage present in the repo

Flagship and shared AI unit tests include definitions, decision schema, reasoning agent, research tools, context, screener, discovery, dynamic universe, evidence registry and adapters, decision memory, accounting, portfolio, execution, paper claims, usage governor, daily job, beta safety, beta readiness, beta lifecycle, dashboard, portfolio intelligence, performance intelligence, qualitative research, autonomous reasoning, and the evaluation lab.

Integration tests include the legacy strategy cycle, unattended pipeline, autonomous paper trading, flagship beta acceptance, and admin AI routes.

Frontend tests cover the stock-trader dashboard, personal card, personal entry from the catalog, discovery, decision journal, candidate evidence, story overview, copilot inbox, and portfolio and performance panels.

Absent from this reading: a recorded production preflight, a current provider-smoke timestamp, or a database attestation. Those live in the deployed environment, not in git.

## Gaps that matter now

1. **Personal trader is not scheduled.** UI copy describes a 4:45 p.m. daily cycle. The scheduler only starts the legacy momentum jobs and, when flagged, the platform flagship jobs.
2. **Legacy momentum can spend without flagship gates.** Its cron defaults on and it does not pass through `createAiUsageGovernor`.
3. **v1 flagship instances still run one-shot** if an operator enables one. v2 is opt-in per bot and is blocked when the bot already has fills.
4. **Dynamic discovery is off.** The public page can still show a discovery scan. That scan is not the same as the bot trading those names.
5. **Reddit and search-interest adapters are not on the production evidence path.**
6. **No live broker path** in any of these workflows. Disabling research does not cancel queued paper orders or clear `needs_reconciliation` rows.
7. **Beta is not proven by CI.** Real MySQL locking, provider connectivity, and the 24-hour smoke are operator steps. `AI_STOCK_TRADER_DB_INTEGRATION_ATTESTED` must not be set because unit tests passed.
8. **Evaluation output is research-only.** Do not promote lab or fixture returns as strategy performance.
9. **Personal fill copy disagrees with `next_open`.** The lifecycle string says the next session close.

## Operator flags

```dotenv
# Legacy momentum scheduler. Unset or any value other than "false" leaves it on.
ENABLE_AI_SCHEDULER=true

# Flagship. All three are required before a paid flagship cycle.
ENABLE_FLAGSHIP_STOCK_TRADER=true
ENABLE_AI_PAID_CALLS=true
AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS=500
AI_STOCK_TRADER_BOT_BUDGET_CENTS=250
AI_STOCK_TRADER_RESERVE_CENTS_PER_CALL=5
AI_STOCK_TRADER_DB_INTEGRATION_ATTESTED=false

# Personal traders. Still needs an explicit run-cycle caller.
ENABLE_USER_AI_TRADERS=true
AI_USER_TRADER_MONTHLY_BUDGET_CENTS=0
```

`OPENAI_API_KEY` and the per-million token prices stay in secret management. Illustrative budget numbers above are the runbook's examples, not a recommendation.

Emergency stop for the flagship is: set `ENABLE_AI_PAID_CALLS=false` and `ENABLE_FLAGSHIP_STOCK_TRADER=false`, run `--disable`, then reconcile queued, `processing`, and `needs_reconciliation` orders. Historical BotEvents and usage rows stay.
