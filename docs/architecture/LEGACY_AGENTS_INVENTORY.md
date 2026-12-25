# Legacy agents inventory (W8, 2026-12-25)

The cockpit is a manual planning desk. Before the 2026-12-20 day-trade pivot, TradeLoom ran two kinds of automated "agents". This is what exists, what can be reused if agents come back, and what would need redesign. Nothing here was changed. No agent was switched on, and no automated execution was added.

## Current state in production

| Piece | State |
|---|---|
| Rule bots (worker `botEngine.js`) | Paused since 12-20. Six platform rule bots and user bots each have their own paper portfolio. |
| AI personas / AI paper fleet (`jobs/aiPaperFleetJob.js`) | Scheduler off since 12-20. |
| v2 execution (`server/src/v2/execution`) | SHADOW only: records the orders it would have sent and never calls a broker. Live is refused by `gates.js` (`LIVE_DISABLED`, `NOT_PAPER`). |
| Partner AI (`server/src/v2/ai`) | `V2_AI_ENABLED` unset. Advises only; can propose a price change that the user must apply. |

## Rule-based agents

| Part | Where | Size | Verdict |
|---|---|---|---|
| Rule evaluators: market hours, time window, price threshold, trend filter, market conditions | `worker/src/engine/rules/*` | small, pure | **Reusable.** Same shape as a cockpit setup's "If"; could drive a per-agent condition list. |
| Session guards: cooldown, daily loss, position limit | `worker/src/engine/rules/*`, `worker/src/risk/*` | small | **Reusable at the agent level only.** These are the "max trades / stop after losses / cooldown" rules the user wants inside an agent, never on the manual desk. `v2/execution/gates.js` already applies them only when `intent === 'auto'`. |
| Bot engine loop: tick fan-out, inflight lock, execution creation, audit | `worker/src/engine/botEngine.js` (+ `decisionCore.js`) | ~2.9k lines with services | **Redesign.** It writes legacy `Execution` rows into the legacy order queue and portfolio accounting, not v2 `CalendarEvent` / fills. An agent for the cockpit should plan v2 trades (a schedule entry plus a watched condition) and leave execution to the v2 adapter and its gates. |
| Bot CRUD, templates, configuration | `server/src/services/bot*.js`, `routes/bots`, Prisma `Bot`, `BotTemplate`, `BotEvent` | medium | **Partly reusable.** The data model (template → bot → events) fits; the UI was dissolved into Portfolio in 11-28 and no longer exists in v2. |
| Research-driven decision policy | `worker/src/engine/researchDecision.js` | small, pure | **Reusable.** It fails closed on stale or unproven research and requires an edge over baseline, which is the right default for any agent that reads Alpha Engine. |
| Public platform-bot results | `routes/publicPlatformBots.js` | small | **Obsolete for the cockpit.** Belongs to the old public site. |

## AI-based agents

| Part | Where | Verdict |
|---|---|---|
| Persona definitions and personality (`agentPersonality.js`, `botDefinitions.js`, `agentConfiguration*.js`) | `server/src/services/ai` (~10.5k lines in total) | **Obsolete as product.** The persona roster was retired; 7 of 8 personas never produced a decision (see the 12-05 deep dive). |
| Analytical tools and evidence registry (`agentAnalyticalTools.js`, `evidenceRegistry.js`, `researchBundle.js`, `externalEvidenceAdapters.js`) | same | **Reusable as reads.** The v2 Partner already has a smaller, grounded version (`v2/ai/reads.js` plus number grounding). Any useful read should move there rather than revive the old stack. |
| Usage governor (`aiUsageGovernor.js`) | same | **Superseded** by `v2/ai/governor.js`. |
| AI stock trader / personal AI trader (`aiStockTraderBotService.js`, `personalAiTraderService.js`, `aiExecutionVenue.js`) | same | **Redesign.** They submit to the legacy paper venue. An AI agent for the cockpit should only propose v2 plans and never place orders on its own. |
| Position thesis and decision memory | same | **Worth keeping as a concept**, for an agent that explains why it holds something. |

## If agents come back

1. **An agent is a saved plan generator, simulation only.** It picks setups and fills the schedule as planned trades. Its session rules (max trades, stop after N losses, cooldown) live on the agent, not on the desk or in onboarding.
2. **Execution stays where it is.** Paper only, through `v2/execution` with `intent: 'auto'`, so the existing gates apply: automationGuard, fresh feed, spread, native bracket, budget reservation, SHADOW first. No live routing.
3. **One screen per agent**, in the cockpit's design system: rules, its paper results, and an on/off switch. Nothing on the schedule says "agent" unless an agent planned that trade.
4. **Delete before building.** Remove the old persona and venue code once a v2 agent exists, so there is never a second execution path.

Recommendation: do not revive the legacy engines. Reuse the rule evaluators, the research policy and the guards, and build agents on top of v2 planning and the v2 execution adapter.
