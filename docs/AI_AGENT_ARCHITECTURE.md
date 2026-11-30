# AI Agent Architecture

ResearchPartner is the canonical agent instance. Personality and analytical method live in `AgentConfigurationVersion`. Research objectives live in `ResearchMandateVersion`. Changing one does not rewrite the other.

This is Cursor's implementation contract for that split, the first product milestone, and the adoption path for the existing AI features. Cross-team ownership, the `AgentReference` tuple, and the publication and schedule DTOs are in [UNIFIED_AGENT_ARCHITECTURE.md](UNIFIED_AGENT_ARCHITECTURE.md). This note supplies the configuration schema and MR sequence that document asks Cursor to specify.

No runtime behavior changes with this document. Deterministic rule bots, their names, the unpublished `tmpl_take_profit_rebuy` canary, and both execution safeguards stay as they are.

## Records

| Record | Responsibility | Owned by |
| --- | --- | --- |
| `ResearchPartner` | Agent ownership and lifecycle | This repo. `userId` today. No profile, bot, or portfolio required. |
| `AgentConfigurationVersion` | Personality, methodology, model, tools, sources, research budget, memory policy | This repo. Not in the schema yet. |
| `ResearchMandateVersion` | Objectives, interests, watchlists, hypotheses, research horizon | This repo. `validateMandate` in `server/src/services/researchPartner/mandate.js`. |
| `PublicProfile` | Public identity and community presence | Antigravity. Present, uncommitted, in `schema.prisma`. |
| `ScheduleVersion` | Scheduled activities and pinned configuration references | Antigravity. Present, uncommitted, with `SchedulePackage` and `ProgramInstallation`. |

A private agent is a `ResearchPartner` plus its current configuration version and its current mandate version. Sessions, messages, drafts, theses, and memory hang off the partner. An administrator authors a reusable preset as data. Saving a preset onto an agent copies it into a new `AgentConfigurationVersion` owned by that partner. Later edits to the preset do not change copies already saved. The id pinned on a research run always belongs to that partner. A customization records the preset id it started from. Publishing a preset copies none of the partner's messages, memory, or hypotheses.

`ResearchMandateVersion.content` stays the objective document it already is: `objective`, `interests`, `watchlist`, `hypotheses`, `preferences.horizon`, and `exclusions`. `preferences.researchDepth` is a budget. It moves to the configuration when that record exists. Until then, readers keep honoring the mandate field.

## Why the configuration is its own version

A skeptical configuration and an exploratory configuration can investigate the same objective, watchlist, and hypotheses. A new watchlist can keep the same personality, model, tools, and memory policy. Storing both in `ResearchMandateVersion` would force a new objective version for every personality edit, and a schedule that pinned "the mandate" would pin the wrong thing.

The prompt template stays in code. The configuration stores bounded variables, and the server composes the prompt from those variables. Users and administrators do not submit a raw system prompt. Personality may change wording, the order of investigation, and how competing evidence is weighed. It does not waive factual accuracy, uncertainty reporting, or a deterministic risk check.

Initial personality variables are scales or enumerations, not free text:

- Conversational: tone, humor, verbosity, assertiveness, technical sophistication, willingness to challenge the user.
- Analytical: skepticism, curiosity, contrarian thinking, patience, evidence preference, adaptability, decisiveness.

Methodology is a short structured choice of approach and how contradictions are reported. Model, source, and tool values must already exist in the provider registry and the tool gateway. A configuration cannot name a provider, a tool, or a source the process does not already run. Budget fields (`maxModelCalls`, context size, research depth) are capped by server-side ceilings. Memory policy selects which existing reads are included. It does not create a second memory store.

## What a research run records

Every new research run names the agent, the configuration version, and the mandate version. Those are record ids, resolved on the server, and checked so both versions belong to that `ResearchPartner`. A caller-supplied mix of another agent's versions is rejected before evidence is loaded or a model is called.

```text
agentId                 ResearchPartner.id
configurationVersionId  AgentConfigurationVersion.id
mandateVersionId        ResearchMandateVersion.id
```

`ResearchSession` already stores `partnerId` and integer `mandateVersion`. The configuration MR adds `configurationVersionId` and `mandateVersionId`. The integer mandate version stays so existing reads keep working. Existing sessions are left unresolved on configuration rather than given an invented one. New sessions write the full tuple before evidence is collected, and retries keep that tuple. `ResearchMessage` remains the transcript on that session.

Later, a stock-trader or momentum cycle writes the same three identifiers into its existing `BotEvent` research metadata. The event stays the trader's record. It does not become a `ResearchSession`.

## What already exists

- `ResearchPartner`, `ResearchMandateVersion`, `ResearchSession`, `ResearchMessage`, `ResearchConversationDraft`, and `ResearchThesis` are the ownership, objective, conversation, and hypothesis records. Drafts do not apply themselves (`executesAutomatically` is false). Mandate dialogue already refuses to continue when `currentMandateVersion` changes.
- AI Stock Trader and Personal AI Trader share `tmpl_ai_stock_trader@2.0.0`, `researchToolGateway.js`, and `decisionMemory.js`. Their philosophy is still a code constant in `server/src/services/ai/botDefinitions.js`. Orders go through `queueStockTraderPaperOrders` and `evaluateStockTraderPaperProposal`.
- AI Momentum uses its own prompt constant and `aiBotService.js`. It is not in the definition registry.
- Four of the five stock-trader tools re-read the snapshot already sent to the model. `get_historical_prices` is the one that fetches bars. Research Partner uses the news and filings registry and does not use the tool gateway.
- Alpha Engine forecasts are shown in the research console. Neither AI path consumes them. Technical scores stay in `stockScreener.js` and `researchContext.js`. Agents call published engine output. They do not recompute it.
- `server/src/services/ai/aiFleetClock.js` is the AI schedule. The worker tick loop is the rule-bot schedule. `ResearchMonitor.cadence` is drained by the existing partner job. No second clock is added.
- The evaluation lab replays frozen trade signals. It does not yet compare two personalities against one evidence bundle.

## Execution safeguards, left in place

Rule bots and historical runs share `legacyRiskChecks` in `worker/src/risk/riskCore.js`.

`riskPerTrade = (quantity * price) / accountEquity`, and the order passes only when that ratio is `<= maxRiskPerTrade`.

The default is `0.02` in `DEFAULT_RISK_SETTINGS`. Live and backtest merge `User.riskSettings` over that object. Nothing in the app writes `maxRiskPerTrade`. Emergency stop preserves stored JSON, so a stored value would replace `0.02` in either direction. The numerator is this order only. The denominator is account equity, not the bot's working capital. Failure sets quantity to 0, including when `RISK_RESTRICT_MODE=reduce`. A $10,000 working-capital order fails on a $100,000 account (10%) and passes at $500,000 (exactly 2%) and $600,000. A book whose equity is $10,000 fails this check and the 10% `maxPositionSize` check.

AI paper orders do not call that function. `stockTraderRiskPolicy.js` caps them against allocated capital: 20% of that capital, $2,000 per order, 100% gross exposure, and 5% session realized loss. This initiative does not move those orders onto the 2% gate and does not raise the gate.

## Antigravity, as the working tree stands

`PublicProfile`, `PublishedAgentSnapshot`, `SchedulePackage`, `ScheduleVersion`, and `ProgramInstallation` are in the uncommitted schema and in `server/prisma/migrations/20261129224500_foundational_profiles_and_schedules`. A `ResearchPartner` still does not require a profile. `PublicProfile.researchPartnerId` is an optional opaque link. Profile `philosophy` and `methodologyTags` are community presentation. They are not the analytical configuration, and they are not copied into the research prompt.

`PublishedAgentSnapshot` currently records `sourceResearchPartnerId`, integer `sourceMandateVersion`, and a `portableConfig` document. It has no configuration-version id, because that model does not exist yet. When it does, the snapshot provenance needs `sourceConfigurationVersionId` beside the mandate version. `portableConfig` can carry the sanitized published body. It does not replace the version row the run pins. A published mandate body is included only when the owner publishes that mandate. Watchlists and hypotheses stay off the snapshot otherwise.

`ScheduleVersion.manifest` is the place Antigravity pins activity references. A scheduled run stores the configuration version id and the mandate version id. It does not embed either body, the messages, or memory. The default is a fully pinned pair, so a later private edit does not change an occurrence already admitted. Shared research is reused when that pair and the evidence fingerprint match. `ResearchSession` and `ResearchMessage` stay on the owning partner.

This document does not edit those models. The profile and schedule migration stays Antigravity's, and the configuration migration stays separate so the two schemas are not written in one step.

Stable ids during the migration: `AI_FLEET_CLOCK`, `ENABLE_AI_SCHEDULER`, `bot_platform_ai_stock_trader_v1`, `bot_canonical_ai_catalyst_momentum`, `bot_personal_ai_<userId>`, `exec_ai_`, `exec_stock_`, `exec_cprop_`.

Confirm before either side edits `botDefinitions.js`, `providerRegistry.js`, `researchToolGateway.js`, `decisionMemory.js`, `aiFleetClock.js`, `scheduler.js`, or the Research Partner models.

## Analytical sources

Alpha Engine already publishes rankings, discovery candidates, price-range forecasts, consensus, recommendations, stats, regime, company data, ticker performance, and ticker accuracy through `server/src/clients/engine.js` and `getResearchConsole`. Before this change, agent research called daily bars, session close, candles, tickers, and, for momentum, regime. Screening scores in `stockScreener.js` stay the bot's own point-in-time eligibility check. Agents do not recompute them, and they do not recompute a forecast.

`agentInformationCatalog.js` is the selectable list. `agentAnalyticalContext.js` reads the published payload and drops everything except the fields the tool is allowed to show. `AgentConfigurationVersion.content` selects sources, tools, and optional personality. The field contract is [AGENT_CONFIGURATION_CONTRACT.md](AGENT_CONFIGURATION_CONTRACT.md). A tool is available only when its source is selected. With no `bot.config.configurationVersionId`, the stock trader still uses its definition's tool list. A pinned configuration replaces that list with the selected tools and is refused when it belongs to another user. Platform-owned presets remain readable.

`PublishedAgentSnapshot` should store `sourceConfigurationVersionId` as an opaque id beside `sourceMandateVersion`. It does not embed the configuration body. That column belongs in Antigravity's profile migration. Schedule pinning of the id stays with Antigravity.

Still unpublished to agents, and still not new providers: attribution, prediction traces, the strategy catalog, and the ML console. Each can be added as another source id on this catalog.

The next implementation MRs are: personality and methodology on this same configuration record, then the create-and-converse milestone, then momentum reading the same access resolver. Order checks and paper execution stay unchanged.

## First milestone

The first working slice is a custom agent, a persistent conversation, and a same-evidence comparison. Schedule packages, public profiles, and the trader migration wait until that slice is real.

Done means all three of these:

1. An owner creates a `ResearchPartner`, a mandate, and a configuration. An administrator can store a reusable configuration preset as data. The owner can change personality or methodology and get a new configuration version while the mandate version stays put. The owner can change the objective and get a new mandate version while the configuration version stays put.
2. The owner can continue a conversation on that partner. Turns persist as `ResearchMessage` on a `ResearchSession`. Each session records the partner, the configuration version, and the mandate version. A proposed change to either version is a draft until the owner accepts it, which writes a new version of only that record.
3. Two configuration versions answer the same question under the same mandate and the same evidence bytes. Both sessions store the evidence fingerprint. The comparison is refused when the bytes differ. The two conclusions may differ in emphasis, skepticism, and which hypothesis they pursue. Claims still have to come from that evidence, and uncertainty still has to be stated. A mock-provider test locks the pin, the fingerprint, and the fact that one side's personality text cannot invent a source the bundle does not contain.

## MR roadmap

Each MR leaves paper orders and rule-bot execution on their current paths. An MR is finished when an existing feature reads the shared record, not when Research Partner gains a screen the other features never use.

1. **Configuration record.** Add `AgentConfigurationVersion`, owned by a `ResearchPartner`, and `ResearchPartner.currentConfigurationVersionId`. Add `ResearchSession.configurationVersionId` and `mandateVersionId`. Validate personality, methodology, model, sources, tools, budget, and memory policy in a module beside `mandate.js`. An administrator preset is data on a platform-owned partner. Applying it copies a new version onto the user's partner and stores the preset id as provenance. Seed skeptical and exploratory presets that way. Tests: a configuration edit does not increment `currentMandateVersion`; a mandate edit does not change the current configuration; a tuple whose versions belong to another partner is rejected. No trader changes, and no edit to the uncommitted profile or schedule models.
2. **Create and converse.** Create a partner with a mandate and a configuration in one action. Editing personality writes a configuration version only. Editing the objective writes a mandate version only. Conversation reuses `ResearchSession` and `ResearchMessage`, and the prompt is composed from the pinned pair. Drafts can propose either change and still do not apply themselves. This is the existing Research Partner workspace, not a new product surface.
3. **Same evidence, two configurations.** One stored evidence snapshot is submitted to two configuration versions, one mandate, and one question. Both sessions record the three identifiers and the fingerprint. The second call uses the stored snapshot and does not fetch again. The result is the two reports side by side. This closes the first milestone. Publishing, scheduling, and trader migration stay out of this MR.
4. **Stock trader and personal trader.** The flagship bot and `bot_personal_ai_<userId>` pin a configuration version and a mandate version. Prompt assembly reads those rows. The cycle's `BotEvent` metadata records the three identifiers. `stockTraderRiskPolicy.js` and the `exec_stock_*` queue stay. Personal personality edits go to `AgentConfigurationVersion`, not a new key on the bot config allowlist.
5. **Momentum.** The canonical momentum bot pins a published preset seeded from its current prompt. Remove the momentum-only prompt constant after that preset reproduces the current cycle. `exec_ai_*` stays until an explicit execution change.
6. **One tool list and one memory policy.** The configuration's source and tool allowlist drives the existing gateway and evidence registry for Research Partner, both traders, and momentum. A new source, including published Alpha Engine forecasts, registers once. Tools that only echo the initial snapshot stop being the way an agent investigates. Memory policy turns on the existing `decisionMemory.js` and `ResearchThesis` reads. No new memory table.
7. **Schedule and profile references.** Antigravity adds `sourceConfigurationVersionId` to `PublishedAgentSnapshot` and pins both version ids from `ScheduleVersion`, in their own migration. The fleet clock and the partner monitor remain the schedulers until that dispatch is verified. A shared research result is reused when the configuration, the mandate, and the evidence fingerprint match. Private transcripts stay on the partner. `PublicProfile` stays an optional link, not the owner of the partner.
8. **Historical comparison for the traders.** The evaluation lab replays one frozen input across pinned configuration versions for the stock trader and momentum. Report evidence use, subsequent price outcome, and model cost. Leave model confidence out of the score. Stay in the simulated research environment.
9. **Remove the duplicated constants.** Delete the stock-trader and momentum prompt and tool-list copies after those cycles run from the pinned rows. Risk policies and order services remain.
