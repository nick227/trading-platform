# TradeLoom AI Bot — Next Major Release

Release objective: turn the existing AI bot infrastructure into a dependable autonomous product. Paper trading is the validation environment for this release. Real-money brokerage is a first-class architectural requirement. Shipping that architecture does not make live execution ready.

This plan consolidates the three bots already in the tree. It does not add templates, providers, personalities, or web browsing. Production readiness, research quality, and investment performance are unverified. The audit behind this sequence is `docs/AI_ASSISTED_BOTS_STATUS.md`.

The platform already separates portfolios by venue: `internal_sim`, `alpaca_paper`, and `alpaca_live`. `AlpacaLiveProvider` throws on construct and on every order call. `ALLOW_LIVE_TRADING` is off. AI bots do not use that split today. They require `mode: paper` and, for a personal bot, the user's `default_simulated_paper` portfolio. This release makes the bot lifecycle venue-neutral and keeps AI order flow on internal simulation only.

## 1. Product direction

| Product | Purpose | Engine |
| --- | --- | --- |
| AI Momentum & Technical Breakout | Specialized technical strategy and the comparison baseline. | Its own one-shot technical cycle. Stays outside the generalist definition registry. |
| Flagship AI Stock Trader | Public demonstration of TradeLoom's AI research and recorded paper performance. | Shared stock-trader engine, v2. |
| Personal AI Stock Trader | Customizable autonomous portfolio manager. Validated on a simulated portfolio. | Same stock-trader engine. Differs by owner, universe, risk profile, objective, and approval mode. |

The flagship and the personal trader already call `runStockTraderResearch`, `queueStockTraderPaperOrders`, `evaluateStockTraderPaperProposal`, and `processPendingAiExecutions`. This release finishes that sharing. It does not fold the momentum bot into the generalist. Momentum remains the baseline the evaluation compares against.

## 2. Release goals

**Autonomous operation.** Every enabled bot finishes research, execution, valuation, and recovery on the scheduler. This release executes only internal simulation. Normal days need no manual `run-cycle` or market-open call.

**Paused bots stay explicit.** Pause stops new research and new orders. It does not drop queued orders, invent fills, or liquidate open positions.

**Reproducible research.** A stored decision can be read later without the current prompt, the current model, or another provider call.

**Tenant isolation.** One user's failed cycle cannot skip, fail, or spend for anyone else.

**Cost observability.** Every model call is attributable to a bot, a research cycle, and a user.

**Provider failure.** Timeouts, rate limits, and malformed responses release the spend reservation, create no order, and do not start a second paid call for that cycle.

**Version stability.** A new research definition does not rewrite decisions already stored.

**Higher-quality research.** Judge coverage, evidence relevance, contradictions, market conditions, and reasoning on frozen sessions before widening what a bot is allowed to read.

**Intelligent discovery.** Names beyond the ten-symbol list are proven in offline simulation first. Live promotion stays behind the existing flag.

**Persistent thesis.** A position keeps why it was opened, which evidence supported it, how that evidence changed, and why it was closed.

**Measurable effectiveness.** Results use one accounting method against a passive benchmark and the momentum baseline. A positive fixture is not a public performance claim.

**Venue boundary.** Research, configuration, and lifecycle do not depend on whether the portfolio is simulated or at a broker. This release does not submit a broker order for an AI bot and does not enable live trading.

## 3. Shared architecture

| Concern | Today | Target |
| --- | --- | --- |
| Lifecycle | `enabled` skips research. Personal copy says a pause stops everything. Queued orders and open positions have no written rule. | Venue-neutral states below. Pause, spend block, stale data, and provider failure share them. |
| Research | Flagship and personal share v2. Momentum is a separate prompt and job. | Two engines only: technical baseline, and the stock-trader engine. |
| Research record | Fingerprint, model, and tool trace are stored in pieces on the BotEvent. Prompt text and evidence ids are not a replay bundle. | One immutable bundle per completed cycle. |
| Schedule | Momentum 9:45 / 4:30. Flagship 9:50 / 4:45, and only if its flag is set. Personal has no cron. | One weekday clock. A failure inside one bot is caught and the fleet continues. |
| Freshness | Flagship refuses a paid call unless SPY's last bar is the expected session. Momentum resolves "latest bar" separately. | Same expected-session check before any model call. |
| Spend | Two governors. `AiUsageCall` has bot, model, and tokens, not user id or cycle id. Momentum uses neither governor. | Every call reserves and settles, and is queryable by bot, cycle, and user. |
| Provider errors | HTTP and JSON failures throw. Isolation from the next user is unstated. | Fail that cycle only. No second paid call. No order. |
| Definitions | Registry versions are immutable. Historical events are not rewritten by policy. | Readers use the version stored on the decision, not the current registry entry. |
| Orders | Shared claims and `needs_reconciliation`. AI queues only simulated next-open orders. | Lifecycle asks the portfolio's execution venue. This release's AI venue is `internal_sim` only. |
| Funds | Account domain already separates sim and brokerage portfolios. AI personal bots accept only `default_simulated_paper`. | One bot, one portfolio. Simulated cash and broker cash never share a portfolio. |
| Thesis | A string on the execution audit and the copilot proposal. | A position record from open through close, tied to the research bundle. |
| User view | Flagship dashboard and personal card disagree about when work happens. | Same questions for both generalist bots, including pause, pending orders, open positions, and account type. |

```
weekday clock (America/New_York)
        │
        ├─ session open  → for each enabled or paused bot, independently:
        │                    settle work already accepted by its venue
        │                    catch a failure and continue with the next bot
        │
        └─ session close → for each enabled bot, independently:
                           freshness gate
                           ├─ momentum → technical baseline
                           └─ stock-trader bot (flagship or personal)
                                  configuration only: universe, objective,
                                  risk profile, approval
                                  → shared v2 research
                                  → usage governor (bot, cycle, user)
                                  → immutable research bundle
                                  → deterministic size and risk
                                  → venue adapter
                                       internal_sim: queue next_open paper order
                                       alpaca_paper: not an AI path this release
                                       alpaca_live: rejected
                                  → valuation

offline, not on this clock:
  frozen sessions → discovery replay, evidence checks, evaluation lab
  arms: passive benchmark, momentum baseline, recorded AI
```

### Bot lifecycle

These states do not mention paper or a broker. The venue decides how an already-accepted order settles.

| State | New research | New orders | Orders already queued or submitted | Open positions |
| --- | --- | --- | --- | --- |
| Enabled | Runs when the session is due and gates pass | Allowed after risk and approval | Settle or reconcile on the venue clock | Managed, including protective exits already armed |
| Paused by the user | Does not run | None | Stay as they are and still settle or reconcile. Pause does not cancel them and does not mark them filled. | Stay open. No new entries. No automatic liquidation. Protective exits already armed still run. |
| Blocked by spending, stale data, or a provider failure | Does not run | None | Unchanged | Unchanged |
| Portfolio halted or quarantined | Does not run | None | No new submission. Existing broker orders stay with reconciliation. | Stay open. No new entries. |
| Deleted | Does not run | None | Not cancelled as a side effect of deletion | Not liquidated as a side effect of deletion |

The user can cancel a still-queued simulated order explicitly. The interface says when a paused bot still has scheduled orders or open positions.

### Research bundle

Every completed cycle stores, on that cycle's claim, and does not update it later:

- definition id and version
- prompt version
- provider, requested model, and model id returned by the provider
- input snapshot and its fingerprint
- evidence references: source, source item id, and as-of time
- each tool request and the tool response
- the decision that passed validation

A replay reads this bundle. It does not call the provider and does not substitute the current definition.

Changing the prompt, model, tools, evidence sources, or output schema publishes a new definition version. Decisions already stored keep the version that produced them. The UI and the evaluation lab read that stored version.

### Fleet isolation and provider failure

The open pass and the close pass iterate bots. The loop catches a failure for one bot, records it on that bot, and continues.

- A timeout, HTTP 429, or 5xx fails that cycle, releases the reservation, and queues no order.
- A malformed or schema-invalid response does the same and keeps the failure reason.
- If the request may have reached the provider and the outcome is unknown, the cycle is marked for reconciliation and is not called again.
- One exhausted user budget does not change another user's bucket.
- A flagship failure does not skip personal bots, and one personal bot does not skip the next user.

### Execution venue

Research produces a decision. The portfolio's execution provider turns an authorized decision into an order. AI code does not open its own broker connection.

| Venue | This release |
| --- | --- |
| `internal_sim` | The only venue AI bots execute against. Paper fills validate the lifecycle, the research bundle, and the risk policy. |
| `alpaca_paper` | A different portfolio and different funds from internal simulation. Existing broker reconciliation stays the integration point. No AI bot is bound to it in this release. |
| `alpaca_live` | Rejected. `AlpacaLiveProvider` stays disabled. `ALLOW_LIVE_TRADING` stays off. |

One bot binds to one portfolio. Internal simulated cash, broker paper cash, and real cash are not interchangeable balances.

The same risk profile, sectors, objective, and approval mode apply across account types. The screen names the account type. It does not become a different product for a brokerage portfolio.

Live activation, when it is someday considered, requires all of these to already be true: the user authorized that portfolio, the account is eligible, the portfolio is active, reconciliation has no unresolved drift, the live flag is explicitly on, and that bot configuration has already passed paper-mode validation. This release builds the gates and the rejection. It does not turn the flag on.

Configuration inside the stock-trader engine:

- **Flagship:** platform user, curated universe, balanced objective, paper autopilot, public read model, `internal_sim` portfolio.
- **Personal:** the signed-in user, sectors, conservative / balanced / growth caps, and `paper_veto_1s`, `require_approval`, or `autopilot`, on that user's simulated portfolio.

Risk arithmetic stays in `evaluateStockTraderPaperProposal`. The model still cannot set quantity, waive a cap, or choose a URL.

## 4. Sequential MRs

Work in this order. A later MR does not start by adding a fourth bot or by enabling a broker.

### MR 01 — Operational audit and deployed paper-mode acceptance (P0)

The audit is `docs/AI_ASSISTED_BOTS_STATUS.md`. What remains is acceptance against a real database, which CI's mocked tests do not provide.

Deliver:

- One opt-in acceptance run, skipped unless a real database URL is set.
- It walks one completed session for the momentum bot, the flagship, and one personal bot: freshness skip when bars are stale, a single research claim, a queued next-open order, a fill, and a second run that does not create a second order or a second provider call.
- A short record of which readiness checks fail on that database. Do not set `AI_STOCK_TRADER_DB_INTEGRATION_ATTESTED` from this MR.

Run it only against an isolated database. From `server/`:

```bash
AI_PAPER_ACCEPTANCE_DATABASE_URL="$DATABASE_URL" npm run test:paper-acceptance
```

The run refuses to start when that variable is missing or differs from `DATABASE_URL`. It does not set `AI_STOCK_TRADER_DB_INTEGRATION_ATTESTED`. The printed report lists flagship readiness blockers. Default `npm test` does not run the walk.

Status: the walk now also rejects a live venue and places no order. The real-database run has not been executed in this session because the opt-in URL was not set. The checklist stays open.

Done when the run is repeatable and its skips are explicit. Done does not mean production is enabled, and it does not mean a broker path exists.

### MR 02 — Shared scheduling and bot lifecycle (P0)

This is the gap that makes the personal bot look autonomous when it is not, and the gap that leaves pause undefined.

Deliver:

- Replace the separate momentum and flagship cron registrations with one open pass at 9:50 a.m. ET and one close pass at 4:45 p.m. ET.
- Each bot is processed in its own try/catch. Record the failure on that bot and continue.
- The open pass settles work already accepted for every enabled or paused AI bot on `internal_sim`, including personal bots. A paused bot still settles queued simulated orders. It does not receive new ones.
- The close pass runs research only for enabled bots. Momentum, then flagship, then each enabled personal bot. Personal research still requires `ENABLE_USER_AI_TRADERS` and `ENABLE_AI_PAID_CALLS`. Flagship research still requires its flags. A paused, blocked, halted, or deleted bot is skipped, not created.
- Protective exits already armed still run for a paused bot. Pause does not liquidate.
- Keep `POST /api/ai/personal-trader/run-cycle` for tests and support. The session claim must make that route and the cron mutually exclusive.
- Change the personal lifecycle copy. It currently says research runs at 4:45 p.m. and that queued orders fill at the close. Orders are `next_open`. Say the real next open, the real next close, and whether pause, a queued order, an open position, or a spending gate is why the bot will or will not research.

Done when an enabled personal bot settles and researches with no authenticated call, a second tick on the same session is a no-op, a paused bot with a queued order still settles that order and does not research, and one thrown bot does not stop the next bot.

### MR 03 — Usage, failure, and cost records (P0)

Deliver:

- One governor used by the momentum cycle, the flagship, and personal bots. Scopes stay platform, bot, and user. Personal calls still count against the user cap and the platform cap.
- Momentum stops being able to spend solely because the scheduler is on. A missing budget or `ENABLE_AI_PAID_CALLS` other than `true` fails closed before the provider call.
- Each settled or released call stores bot id, user id, research-cycle id, model, prompt tokens, output tokens, reserved cents, and actual cents. A v2 cycle's two calls share one cycle id.
- Timeout, 429, 5xx, and malformed output release the reservation, store the failure, queue no order, and do not call the provider again for that claim. An unknown outcome is reconciled, not retried.
- Same order rules everywhere: abandoned execution claims recovered once, uncertain fills quarantined, no blind resubmit.
- Freshness gate from the flagship job applied before every paid cycle.

Done when a test shows three engines refusing a call with no reservation, a failed provider response leaving a queryable zero-order cycle, and one user's budget exhaustion leaving another user's reservation intact.

Status: implemented. The checklist below stays open until the real-database acceptance run passes.

### MR 04 — Research bundle and definition versions (P0)

Deliver:

- Persist the research bundle from section 3 on every completed momentum and stock-trader cycle.
- Evaluation and product reads use the stored definition version, prompt version, snapshot, evidence references, and tool responses.
- A newer registry entry does not change a stored decision.
- Failed cycles store the versions they attempted and the failure, without a decision.

Done when a completed cycle can be replayed from stored records after the registry version has moved, and the replay does not call the provider.

Status: implemented. Replay reads the stored bundle. The checklist below stays open until the real-database acceptance run passes.

### MR 05 — Execution venue boundary (P0)

Architecture and gates only. No live order, and no AI order on `alpaca_paper`.

Deliver:

- AI order submission asks the portfolio execution provider. `internal_sim` is the provider this release accepts for an AI bot.
- Binding an AI bot to `alpaca_live` is rejected. `ALLOW_LIVE_TRADING` is not set by AI code. `AlpacaLiveProvider` remains disabled.
- Binding an AI bot to `alpaca_paper` is rejected in this release. The rejection states that broker paper is a separate portfolio, not a mode flag on the simulated book.
- A bot cannot move from a simulated portfolio to a brokerage portfolio in place. That would be a different bot on a different portfolio.
- Halted credentials and quarantined drift, already defined on brokerage portfolios, map to the halted lifecycle state. Internal simulated bots are unaffected when a brokerage connection fails.
- Write the live-activation gate list: user authorization, eligibility, active portfolio, clean reconciliation, explicit live flag, and a passed paper validation of the same configuration. The gate function returns not eligible. It has no enable path in this release.

Done when tests show an AI decision filling on `internal_sim`, a live portfolio rejecting before any provider call, and a broker-paper portfolio rejecting for AI without touching simulated cash.

Status: implemented. The live-activation gate returns not eligible. The checklist below stays open until the real-database acceptance run passes.

### MR 06 — Expanded research universe and offline discovery evaluation (P1)

Discovery and dynamic promotion already exist. Live promotion defaults off. Leave it off.

Deliver:

- An offline replay: frozen bars, the ten-symbol universe, and a capped discovery promotion set, simulated with the same next-open ledger.
- Promotions must have bars known on that session. Names the feed cannot trade are deferred, as the live promoter already does.
- No change to the default flagship universe.

Done when the replay reports both books on the same sessions and refuses a promotion whose first bar is after the decision session.

Status: implemented. The flagship universe and live promotion flag are unchanged. The checklist below stays open until the real-database acceptance run passes.

### MR 07 — Evidence quality and research reasoning (P1)

News and filings are the production sources. Reddit and search-interest adapters stay unwired. No web browsing.

Deliver:

- The research bundle's evidence references are what this MR checks: source, time, and whether the item was available at the decision session.
- A deterministic note when two items conflict, or when the only support is missing.
- The written reason must refer to evidence that was in the snapshot. Invented catalysts fail the check.
- The momentum baseline stays technical. Do not bolt filings onto it in this MR.

Done when an evaluation fixture fails a decision that cites evidence from after the session, and passes a decision that cites only snapshot evidence.

Status: implemented. News and filings stay the production sources. The checklist below stays open until the real-database acceptance run passes.

### MR 08 — Persistent investment thesis and decision history (P1)

Today the thesis is a string copied onto the order audit. Closing the position does not store why.

Deliver:

- One thesis record per position: open session, open reason, evidence references from the research bundle, later evidence changes, close session, close reason.
- Built from the decision and the fills that already exist. Not a new model call.
- The record stays when the bot is paused. Pause is not a close.
- Exposed as "why this position is open" and "why it was closed."

Done when a round-trip simulated trade can be read back without reconstructing the thesis from a later performance job.

Status: implemented. The record is built from the stored decision and fills. The checklist below stays open until the real-database acceptance run passes.

### MR 09 — Comparative evaluation and performance attribution (P1)

The evaluation lab already replays frozen decisions against a passive arm and a technical arm. It is not what the product pages show.

Deliver:

- Flagship, personal, and momentum simulated results use the same capital, fee, slippage, and next-open assumptions when they are compared.
- Comparisons read the stored research bundle and definition version. They do not re-prompt.
- User-facing comparison is versus the market and versus the technical baseline. Label it as simulated validation.
- Hold out untouched sessions. Do not tune prompts on the same rows used for the published comparison.

Done when the number on the product page matches the lab output for the same bot and window, and a future-dated bar is rejected.

Status: implemented. Flagship, personal, and momentum share one simulated-validation comparison. The checklist below stays open until the real-database acceptance run passes.

### MR 10 — Flagship and personal trader UX consolidation (P1)

The primary screens answer these questions in ordinary language:

- What is my bot doing?
- What companies has it researched?
- Why did it make a particular decision?
- What positions does it hold?
- How has it performed against the benchmark?
- When is the next research cycle?
- Is anything preventing it from operating?
- What happens to orders and positions already open if the bot is paused?
- Which account is this: simulated, or a brokerage account that AI is not using?

Deliver:

- One read model for the flagship and the personal bot. Ownership and settings stay different. The sentences do not.
- Next-cycle time comes from the MR 02 clock, not from a hardcoded 4:45 sentence.
- Paused, queued-order, and open-position states match the lifecycle table.
- Blockers the user can act on stay in the UI. Context modules, tool budgets, holdout splits, and pipeline stage names do not.
- Momentum is not given a third product page. It appears as the baseline in the comparison.
- Account type is visible. This release's AI bots show a simulated account. They do not offer a live-trading control.

Done when both screens match the bot row for scheduler off, disabled, paused with a queued order and an open position, and a recorded simulated book.

Status: implemented. Both screens read one status. The checklist below stays open until the real-database acceptance run passes.

### MR 11 — End-to-end release acceptance and regression (P0)

Re-run MR 01 against the real database after MR 02–10. The checklist below is the exit. Default CI stays on mocks and must still pass. The real-database run stays opt-in and is required before anyone marks the release accepted. Acceptance includes the live-venue rejection. It does not include a live order.

Status: live-venue rejection is part of the opt-in walk. The walk was refused here because `AI_PAPER_ACCEPTANCE_DATABASE_URL` was not set. No checklist box is marked.

## 5. Acceptance checklist

0 of 16. Check a box only when the named MR has a passing run, not when the code has been written.

- [ ] All enabled simulated bots complete unattended daily cycles. (MR 02, MR 11)
- [ ] Personal bots settle scheduled simulated orders automatically. (MR 02)
- [ ] A paused bot does not research or create orders, and its queued orders and open positions follow the lifecycle table. (MR 02, MR 10)
- [ ] One user's failed research cycle does not block other users. (MR 02, MR 03)
- [ ] All model calls use enforced spending limits. (MR 03)
- [ ] Model consumption is recorded per bot, research cycle, and user. (MR 03)
- [ ] Timeouts, rate limits, and malformed responses create no order and no second paid call. (MR 03)
- [ ] Every completed decision retains model version, prompt version, input snapshot, evidence references, and tool responses. (MR 04, MR 07)
- [ ] Historical decisions stay on the definition version that produced them. (MR 04)
- [ ] Simulated positions retain their original investment thesis. (MR 08)
- [ ] Performance comparisons use consistent accounting assumptions. (MR 09)
- [ ] Historical evaluations prevent future-data leakage. (MR 06, MR 07, MR 09)
- [ ] The interface matches actual bot state, including pause, pending orders, and account type. (MR 10)
- [ ] Failures are recoverable without duplicate orders. (MR 01, MR 03)
- [ ] AI execution uses the simulated venue, and a live portfolio is rejected with no broker call. (MR 05)
- [ ] Deployed integration tests pass against the real database. (MR 01, MR 11)

## 6. Out of scope

Additional bot templates. New model providers. Agent personalities. Unrestricted browsing. Turning on dynamic discovery for the running flagship. Publishing evaluation returns as strategy performance. Silent migration of a v1 flagship bot that already has fills.

Also out of scope: placing an AI order at a broker, enabling `ALLOW_LIVE_TRADING`, constructing a working live provider, and treating broker paper as a synonym for internal simulation.

The useful outcome of this release is a simulated product that runs unattended, explains a paused bot as clearly as a running one, can reproduce a decision after the definition changes, and has a venue boundary that keeps real money out until a later release chooses otherwise.
