# Unified AI Agent Architecture

ResearchPartner is the canonical AI agent instance. Intelligence configuration, research mandate, public identity, and scheduled activities are independently configurable. Existing shared services remain responsible for conversation, reasoning, evidence, memory, and simulated evaluation.

This specification consolidates the user-approved architecture and development ownership. It supersedes conflicting proposals for agent infrastructure, including the historical ownership note in RESEARCH_PARTNER_ARCHITECTURE.md. It does not authorize Codex to implement a parallel agent platform.

## Decision status and source baseline

The entity separation, three-part AgentReference, data-driven personality requirement, reuse requirements, and team responsibilities below are approved by the user. Publication portability and scheduling details are proposed integration contracts pending verification with Cursor and Antigravity.

Latest reconciliation baseline: trading-platform main at 1a880a4, including Cursor's `docs/AI_AGENT_ARCHITECTURE.md`, plus Antigravity's uncommitted `server/src/services/community/{profileDomain,scheduleManifest}.js`, appended Prisma entities and `20261129224500_foundational_profiles_and_schedules` migration. AgentConfigurationVersion is not yet implemented. Antigravity's separate `epic_personas_profiles_schedules.md` has not been located; its working code is the inspected contract, not evidence of joint sign-off.

The user relays coordination responses; there is no established direct agent channel. This file is the canonical coordination record. Record intended changes before editing shared services, flag overlaps, and defer only directly conflicting work. No deployment or migration is authorized by this specification.

## Approved entities and responsibilities

| Entity or component | Responsibility | Owner |
| --- | --- | --- |
| ResearchPartner | Agent identity, owner, lifecycle, selected versions | Cursor |
| ResearchMandateVersion | Immutable objectives, interests, watchlists, hypotheses, horizons, exclusions | Cursor |
| AgentConfigurationVersion | Immutable personality, methodology, provider/model, sources, tools, resource budgets | Cursor |
| botDefinitions.js | Code-owned supported capabilities, workflow definitions, validators, permission ceilings | Cursor |
| PublicProfile | Optional public identity and community presence | Antigravity |
| SchedulePackage | Publishable schedule package | Antigravity |
| ScheduleVersion | Immutable schedule configuration | Antigravity |
| ProgramInstallation | Installed schedule instance and local bindings | Antigravity |
| Architecture and integration review | Contract reconciliation, dependencies, cross-feature tests | Codex |

Changing personality or model creates a configuration version, not a mandate version. Changing a watchlist or research hypothesis creates a mandate version, not a public-profile revision. Changes to public identity or scheduling must not silently mutate either agent version.

An agent can remain private, have no schedule, and have no portfolio. Publishing identity does not publish conversations or authorize paid research. Scheduling research does not publish its output. Attaching simulated evaluation does not grant brokerage authority.

## Existing foundation to reuse

| Existing records or services | Use in the unified architecture |
| --- | --- |
| ResearchPartner and ResearchMandateVersion | Canonical instance and immutable research objectives |
| ResearchSession and ResearchMessage | Conversations, investigations, task results, message history |
| ResearchConversationDraft and ResearchMandateDialogue | Clarification and proposed changes; preserve existing approval workflows |
| ResearchThesis and ResearchThesisAssessment | Durable hypotheses and evidence-linked assessments |
| ResearchMonitor and ResearchMonitorEvent | Existing evidence-change detection and history |
| ResearchPaperStrategy, versions, backtests, activations, cycles | Existing research-to-paper experiments |
| Bot, BotEvent, CopilotProposal, execution and risk services | Optional simulation bindings and existing execution controls |
| botDefinitions.js and prompt builders | Shared capability registry and compatibility workflows |
| stockTraderContext.js, researchToolGateway.js, evidenceRegistry.js | Shared context assembly, bounded tools, provenance |
| decisionMemory.js, reports, messages and fills | Scoped persistent memory assembled from existing records |
| researchBundle.js and aiBotEvaluationLab.js | Reproducible research artifacts and simulated comparisons |
| Provider registry, AiUsageCall, AiUsageBucket and usage governors | Provider access, attribution, reservations and settlement |
| scheduler.js, aiPaperFleetJob.js and platformTasks.js | Existing dispatch and task visibility during schedule integration |
| Research Partner workspace, AgentHeader and activity timeline | Common conversation and research experience |

Do not create competing Agent, Conversation, AgentRun, AgentMemory, or scheduler stores by default. Extend existing records where the contract needs additional fields. AgentConfigurationVersion is justified by its independently immutable lifecycle. Cursor should specify any further schema additions with a concrete reuse gap before implementation.

An older tp-research worktree contains EvaluationSchedule and EvaluationJob. They are not in the inspected main schema and are not assumed to represent Antigravity's current schedule architecture.

## Configuration and personality

AgentConfigurationVersion belongs to ResearchPartner and references a supported definition ID and definition version. Its validated content includes personality, analytical methodology, provider/model settings, authorized information sources and tools, memory policy, and resource budgets. An existing version is never edited in place.

Personality presets must be persisted data, selectable and customizable without code deployment. A preset supplies editable starting values; saving creates an immutable agent configuration snapshot. Later preset changes do not alter existing configurations. Cursor owns preset validation and authoring; Antigravity owns any public preset publication/catalog presentation. Do not hardcode a closed list of personas in botDefinitions.js.

Voice, tone, verbosity and explanation style are distinct from analytical methodology. A friendly tone cannot weaken evidence standards. A contrarian methodology is an analytical change and receives a new configuration version. User-provided persona text is bounded configuration data, not permission to override platform instructions.

Data-driven configuration can select registered capabilities within platform ceilings. Adding executable tools, new providers or new workflow implementations still requires code review and deployment. Effective permissions are the intersection of registered capabilities, configuration selection, caller authorization, data scope and platform limits.

PublicProfile owns display name, avatar, biography and community presentation. Do not implicitly insert profile biography text into analytical prompts. Any deliberate intelligence change is versioned through AgentConfigurationVersion.

## Version reference contract

```typescript
interface AgentReference {
  agentId: string;                 // ResearchPartner.id
  configurationVersionId: string; // AgentConfigurationVersion.id
  mandateVersionId: string;       // ResearchMandateVersion.id
}
```

These fields are immutable database record identifiers, not version numbers or `latest` aliases. Both version records must belong to agentId. Resolve ownership and caller authorization server-side; never trust the supplied tuple alone.

Every completed research task retains the resolved tuple. Pin it when the task is admitted, before collecting evidence or calling a model. Retries use the same tuple. Record it on failed tasks too when resolution succeeded. Retain definition/workflow and prompt versions, actual returned model, evidence cutoff/fingerprint, memory references, tool trace, and per-call usage in the existing research artifact.

A task/result envelope references the existing authoritative store for its workflow: ResearchSession for Research Partner investigations and BotEvent research bundles for existing trader cycles. Cursor's compatibility requirement is accepted: do not create a duplicate ResearchSession solely to wrap a trader cycle. A typed result reference (`research_session` or `bot_research_bundle`, plus its ID) carries the shared AgentReference and provenance without duplicate inference or another run table.

Legacy sessions currently store mandate version numbers. Backfill mandateVersionId by the existing unique partner/version relationship. Only assign configuration provenance where it can be reconstructed reliably. Otherwise mark the record as legacy/unresolved; do not fabricate a historical configuration. Apply the complete tuple requirement to all new unified research tasks.

Definitions and version records referenced by completed tasks must remain resolvable after archival. Privacy deletion and retention policies must explicitly govern redaction; silent replacement with current versions is prohibited.

## Existing flows as reusable configurations

| Existing flow | Configuration or binding | Compatibility requirement |
| --- | --- | --- |
| AI Momentum | Technical momentum configuration with existing workflow | Preserve its universe, prompt, output selection and histories |
| Stock Trader | Screened generalist configuration | Preserve screening, one-shot judgment and output validation |
| Tool-guided Stock Trader | Investigative configuration | Preserve planning, bounded tools, evidence and decision memory |
| Personal AI Trader | Private instance with selected stock-trader configuration and simulation binding | Preserve personal settings, approval, veto and paper-autopilot modes |
| Research Partner | Mandate-driven research configuration | Preserve dialogue, reports, follow-ups, theses, monitors and paper experiments |

Use one application-level task entry over existing services. Different task types retain their appropriate report, recommendation or evaluation contracts. Consolidation does not require one universal trading output or identical reasoning algorithms.

Keep Bot as an optional simulation binding. The binding must validate compatible owner/portfolio permissions. Existing risk policies, CopilotProposal handling and internal-simulation restrictions remain authoritative. Neither conversation nor configuration grants execution rights.

## Conversations and memory isolation

Reuse ResearchSession and ResearchMessage. Cursor owns any additions for conversation roots, task kinds, participant ownership and message idempotency. A conversation can span configuration changes, but each research task pins its own AgentReference.

A public agent has an operator-owned instance. A visitor conversation needs a distinct viewer-private scope. Existing owner-only Research Partner endpoints must not simply become public endpoints. Review every query path, including messages, follow-ups, memory, activity feeds and tool results.

Memory sources are existing conversations, mandates, configuration, reports, theses, assessments, decisions, fills and experiment results. Each retrieved item retains source ID, ownership/scope, availability time and epistemic status. Filter authorization before retrieval and prompt construction. Shared caches may contain public market evidence, never unscoped private portfolio or conversation context.

Visitor statements do not modify shared agent memory or the operator's mandate. Public memory includes only deliberately published material. A private installation receives a separate instance and private memory scope. Personality/configuration publication never includes private histories by default.

Use explicit outcome horizons and retain abstentions when improving decision memory. Prior model conclusions remain unverified interpretations. No new vector database is required for the initial consolidation.

## Publication portability contract

Status: integration requirements reconciled against Cursor's contract and Antigravity's current working code below. Owner implementation and end-to-end verification remain outstanding.

Separate three actions: publish identity, publish a reusable configuration/mandate snapshot, and publish a research result. Each has an explicit audience and authorization. An AgentReference identifies a local instance; it is not itself a portable publication or permission to read that instance.

Antigravity's publication mechanism should carry an immutable, allowlisted manifest containing a schema version, definition/workflow references, configuration snapshot, optional explicitly published mandate snapshot, required registered capabilities and a content fingerprint. Reuse its artifact/version mechanism; do not add a parallel AgentPackage registry without demonstrating a gap.

Exclude conversations, memories, credentials, portfolio IDs, installation state and private user data. Mandates can contain sensitive watchlists or hypotheses and require explicit inclusion. Internal source IDs used for operator provenance must not become publicly dereferenceable credentials.

Installing creates recipient-owned ResearchPartner and version records, or explicitly binds an already-owned instance. Remap source versions to local IDs and retain publication-version provenance. Imported local records generate a new AgentReference. Never install a live pointer to the publisher's private instance or memory.

Validate supported capabilities, schema compatibility and recipient budgets before activation. Updates are explicit upgrades: a new public preset/version does not mutate an installed configuration. Define unpublish/revocation behavior before release; proposed default is to prevent new installations while preserving already-authorized local snapshots and historical provenance, subject to deletion/security policy.

## Scheduling integration contract

Status: integration requirements finalized below; Antigravity's dispatcher and installation persistence are not yet verified.

SchedulePackage and ScheduleVersion own publishable activity configuration. ProgramInstallation owns the installed schedule's local agent bindings and effective runtime state. Public schedule versions use logical agent slots or published artifact references, not publisher-private agent IDs.

The minimal installation binding is a fully pinned AgentReference per slot. Schedule edits, agent configuration edits and mandate edits are independent version changes. A future `resolve current at dispatch` mode must be explicit and audited; it is not the default. Once a task is admitted, retry never re-resolves current versions.

Suggested dispatch contract:

```typescript
interface ScheduledAgentResearch {
  installationId: string;
  scheduleVersionId: string;
  occurrenceId: string;
  activityId: string;
  agent: AgentReference;
  taskType: 'research';
  input: { question?: string };
}
```

This is a cross-service DTO, not a new database model. The schedule owner supplies occurrence identity, recurrence, timezone, exchange-calendar behavior and retry policy. The agent service validates installation authority, references, input, private context scope and spending authorization before invoking existing research services. Research admission is uniquely keyed by installation/occurrence/activity; retries reuse the same persisted task.

An occurrence uses its bound ScheduleVersion even if the installation is subsequently upgraded. Define catch-up, pause/resume and concurrent-dispatch behavior against Antigravity's scheduler contract. Existing daily trading-session deduplication remains in force; scheduled research must not bypass it.

Use one active scheduling owner per activity. Preserve existing fleet/monitor jobs until replacements are verified, then disable their matching triggers during cutover. Monitoring new evidence and conducting new research remain distinct task behaviors. Research output publication is a separately authorized step, not an automatic consequence of a public profile or schedule.

## Explicit file ownership

Paths are relative to trading-platform. New paths below are reserved responsibilities, not claims that files already exist.

| Files or areas | Implementation owner | Required review |
| --- | --- | --- |
| server/src/services/ai/**, including botDefinitions.js, context, tools, memory, providers and budgets | Cursor | Codex for shared contracts; Antigravity when consumed by schedules |
| server/src/services/researchPartner/** and server/src/routes/researchPartners/** | Cursor | Codex isolation and compatibility review |
| server/src/routes/aiStrategyRoutes.js and publicAiStockTrader.js | Cursor | Antigravity for profile-facing projections |
| app/src/features/researchPartner/** and app/src/ui/agents/** | Cursor | Antigravity for identity composition |
| PublicProfile and community/publication services, routes and UI | Antigravity | Cursor for agent binding; Codex for isolation/portability |
| SchedulePackage, ScheduleVersion, ProgramInstallation and calendar services/UI | Antigravity | Cursor for dispatch DTO; Codex for version/idempotency review |
| server/src/jobs/scheduler.js and server/src/services/platformTasks.js | Antigravity | Cursor for existing agent behavior; Codex for single-dispatch ownership |
| server/src/jobs/aiPaperFleetJob.js and aiStrategy/aiStockTrader job adapters | Cursor | Antigravity approves trigger integration |
| server/prisma/schema.prisma | Cursor as integration editor | Antigravity supplies/reviews its entity changes; serialize edits |
| server/prisma/migrations/** | Entity owner in separately named migrations | Cursor and Antigravity review ordering and shared references |
| This specification and cross-feature contract tests | Codex | Cursor and Antigravity review their contracts |

Do not run concurrent edits to schema.prisma. Antigravity owns the semantics of its entities even though Cursor integrates the shared schema file. Agree the base commit and merge order before dependent migrations. Record concrete new profile/schedule file paths in this table when their branch is available.

Codex does not implement agent services, conversation stores, profile services or schedulers. Cross-feature test contributions must avoid concurrent changes to owner-maintained tests. No repository CODEOWNERS change is implied by these development-agent labels.

## Minimal MR dependency roadmap

| MR | Owner | Scope | Exit condition |
| --- | --- | --- | --- |
| Contract baseline | Codex, reviewed by both owners | This specification, exact file map, DTO and portability reconciliation | Current source branches linked; unresolved contracts accepted or amended |
| Agent configuration foundation | Cursor | Canonical ResearchPartner binding, immutable configuration versions, data-driven personas, AgentReference validation | Model/personality changes independent of mandate; existing agents retain behavior |
| Shared conversation and research | Cursor | Existing-service adapters, session provenance, private conversations, scoped memory and usage | Existing workflows preserved; complete references on new tasks; isolation tests pass |
| Public identity and portability | Antigravity | Profiles and publication/install mappings using Cursor contracts | Installed agents are private instances; no leaked memory or unresolved source IDs |
| Schedule installation and dispatch | Antigravity; Cursor owns agent handler | Schedule bindings, occurrence idempotency, existing trigger cutover | One scheduling owner; retries retain versions; no duplicate paid research |
| Integration acceptance | Codex | Contract fixtures, cross-feature tests and dependency review | Acceptance matrix passes against both implementation branches |

Identity and schedule development may proceed independently once their shared contracts are reviewed. Installation/dispatch integration depends on Cursor's AgentReference and authorization behavior. Behavioral research improvements should be separately versioned and evaluated rather than mixed into the compatibility migration.

## Cross-feature acceptance matrix

| Scenario | Required result |
| --- | --- |
| Change personality/model only | New configuration ID; mandate unchanged |
| Change hypotheses/watchlist only | New mandate ID; configuration unchanged |
| Customize a preset without deployment | Persisted data creates a valid new configuration; capability ceilings unchanged |
| Mix agent/version IDs from different owners or instances | Reject before context retrieval or paid calls |
| Change current versions during a run or retry | Original task retains its pinned tuple |
| Public agent receives conversations from two viewers | Neither viewer nor subsequent public research receives the other's private context |
| Publish identity alone | No conversations, mandate, configuration, schedule or portfolio implicitly published |
| Install a published configuration/schedule | Recipient-local IDs and memory scope; portable references remapped |
| Missing/unsupported tool or model on import | Clear incompatibility; no silent permission expansion or activation |
| Duplicate scheduled delivery | Same task/result; no duplicate research spend or simulation intent |
| Schedule upgrade, pause and retry | Existing occurrence version and pause/catch-up policy honored |
| Agent archive or permission revocation | New unauthorized tasks blocked; historical provenance preserved under retention policy |
| Legacy bot and unified agent coexist | Same approved controls and one scheduling owner; existing histories remain readable |
| Compare agent configurations | Independent baseline, identical evidence cutoff, versioned results and all-call usage |

Start from existing research-session, conversation-draft, feedback, decision-memory, research-bundle, usage-governor, evaluation and Copilot lifecycle tests. Add integration tests for the boundaries above. Existing unit tests alone do not establish public/private isolation or end-to-end scheduling correctness.

## Outstanding reconciliation inputs

1. Cursor branch/specification and exact proposed configuration/persona schema.
2. Antigravity branch/specification and exact profile, publication and schedule schemas.
3. Agreement on publication manifest storage, install remapping and unpublish semantics.
4. Agreement on pinned installation bindings, occurrence identity, dispatch authorization and pause/catch-up behavior.
5. Concrete new file paths, shared-schema integration base and migration merge order.

The approved architecture can guide implementation planning now. Publication portability and scheduling contracts must not be represented as jointly verified until these inputs are reviewed.

## Active intelligence work and file reservations

The user has assigned Codex concrete analytical improvements in addition to integration verification. Cursor retains configuration, personality, conversation and shared orchestration ownership. Antigravity retains community and schedules. Independent work may proceed; the user relays acknowledgments.

| Bounded change | Active editor | Files | Conflict boundary |
| --- | --- | --- | --- |
| Cutoff-safe existing forecast read | Codex | alpha-engine/app/internal_read_v1/research_console/forecasts.py; alpha-engine/tests/test_forecast_research_context.py | No new calculation engine or schema |
| Optional Alpha Engine evidence adapter | Codex | server/src/services/ai/evidence/alphaEngineForecastEvidence.js; additive registration in evidence/productionEvidenceFetchers.js; dedicated adapter test | Cursor retains source selection and configuration validation; no edits to botDefinitions.js or configuration schemas |
| Cross-service acceptance guards | Codex | server/test/integration/agentIntelligenceContracts.test.js | No edits to owner-maintained tests |
| Future investigation tools and memory changes | Codex analytical responsibility; shared edit handoff required | researchToolGateway.js, stockTraderReasoningAgent.js, decisionMemory.js, stockTraderContext.js | Overlaps Cursor's shared tool/memory adoption; no edits in the first bounded change |

The optional source registration is a narrow shared-file reservation, not ownership transfer of the evidence framework. Cursor should preserve it when wiring configurable allowlists. No existing agent's source allowlist or model budget is silently changed.

## Reconciliation against current implementation contracts

Sources: Cursor's committed `AI_AGENT_ARCHITECTURE.md` at 1a880a4; Antigravity's uncommitted `profileDomain.js`, `scheduleManifest.js`, Prisma append and foundational migration. The named Antigravity epic was searched under the accessible home and temporary directories but was not found. Its implementation is available for concrete review; no separate specification acknowledgment is implied.

| Actual difference or implementation gap | Resolution and responsible owner | Blocks |
| --- | --- | --- |
| Cursor preserves trader BotEvent as the research record; the earlier canonical wording required a ResearchSession projection | Accept existing workflow stores and typed result references; corrected above. Cursor implements tuple provenance in both stores | No foundation blocker |
| PublishedAgentSnapshot has only sourceResearchPartnerId and integer sourceMandateVersion; its builder has no configuration argument | Antigravity adds sourceConfigurationVersionId and sourceMandateVersionId after Cursor's configuration migration; integer retained only for compatibility. Both IDs must belong to the source agent | New configurable snapshot publication, not profiles |
| buildPortableAgentSnapshot always embeds the full sanitized mandate, including hypotheses/watchlists | Explicit includeMandate selection, default false. Cursor validates configuration; Antigravity publishes only selected immutable configuration/mandate content. Configuration-only installation requires a recipient mandate before research | Portable publication/install release |
| Snapshot ID and unique contentHash depend on portable content, while the same record carries a single owner/provenance | Do not conflate identical content with publication ownership. Keep contentHash as a non-unique digest; scope publication identity to owner/source-version provenance plus content. Antigravity owns this correction; do not change a deployed migration retroactively | Multi-owner publication persistence |
| Cursor describes private version IDs in ScheduleVersion; Antigravity's manifest correctly references PublishedAgentSnapshot | Keep portable snapshot IDs in published manifests; keep recipient-local AgentReference tuples in ProgramInstallation slot bindings. Private schedules may use authorized local bindings. No private version IDs in public DTOs | Installation/dispatch wiring |
| ProgramInstallation currently requires portfolioId and capital for all installations | Research-only installations need no portfolio/capital; Antigravity makes these conditional on execution slots, with corresponding validation. A paper-only first release must explicitly reject research-only installation rather than create a dummy portfolio | Research-only schedule installs, not schedule authoring |
| Cursor proposes result reuse based only on configuration, mandate and evidence fingerprint | A result key also includes agent/access scope, task/question, workflow/prompt/model versions, all memory and portfolio context, tool results and effective budgets. Do not reuse private completions across viewers/instances. Public evidence bytes may be shared separately | Shared result reuse only |
| Antigravity's legacy ai_bot_definition target identifies a capability, not an agent instance | Resolve it into an authorized instance and complete tuple before research admission. Definition IDs never substitute for AgentReference | Unified research dispatch, not template authoring |

The snapshot builder was exercised with fixture owners: different owners with identical portable content produced the same snapshot ID; configuration and mandate record IDs were absent; hypotheses were included. This demonstrates contract mismatches, not a claim that an unimplemented publish route leaked production data.

### Shared schema integration order

1. Antigravity finishes and commits its existing standalone foundation append/migration without adding dependencies on AgentConfigurationVersion. Correct owner/content identity and research-only installation semantics before first deployment, or in a separate additive migration if already applied. Profile authoring and reference-only schedule validation can proceed now.
2. Cursor integrates that schema commit, then adds AgentConfigurationVersion, current-configuration selection, and nullable legacy-compatible ResearchSession version references in its own migration. Data-driven presets, private conversation and same-evidence comparison do not wait for publication or schedule dispatch.
3. Antigravity integrates Cursor's configuration commit, then adds publication provenance IDs and installed slot bindings in a distinct integration migration. Add cross-record foreign keys only where the owning records exist; opaque references still require application ownership checks.
4. Cursor/Antigravity add authorized dispatch handlers and result references against the pinned tuple. Codex runs cross-feature acceptance before enabling new publication/install/dispatch paths. Schema migration alone never turns a schedule on.

Cursor is the integration editor for schema.prisma after Antigravity's currently active append is committed. No concurrent schema edits or shared generated-client churn. Each owner supplies its own migration; Cursor rebases the shared file in the above order. Do not rewrite an already-applied migration. Configuration fields can remain nullable for legacy records; all new unified research admissions require the full tuple.

### Final reference and scheduling rules

- `publishedAgentSnapshotId` is the public portable reference. Private provenance retains the full source tuple, but public projection omits private owner/instance IDs. Installation copies authorized content to recipient-owned versions and records a slot-to-AgentReference binding.
- ProgramInstallation pins ScheduleVersion and per-slot local tuples. No implicit latest-version adoption. Upgrade replaces bindings only for newly admitted occurrences; existing tasks/retries retain their original versions.
- Dispatch identity is installationId + occurrenceId + activityId (the manifest slotKey). Recurrence belongs to Antigravity. The agent handler records the dispatch key alongside the existing ResearchSession or BotEvent result and enforces a durable unique claim before any paid call. Antigravity owns where the occurrence claim is persisted in its existing scheduling design; do not invent another scheduler here.
- The scheduler cannot choose tenant identity from model input. Derive ownership and permissions from the installation, validate each agent/version binding, and preserve existing trading-session deduplication.
- Paused installations admit no new work and do not cancel already accepted paper orders. Catch-up defaults to no paid backfill; retries of admitted research are explicit. Any alternative must be an installation policy, not a hidden dispatcher behavior.
- Existing fleet/monitor triggers remain authoritative until their replacement handler is verified; then cut over one activity at a time. No parallel paid execution from both paths.
- Research completion is not publication permission. Public profiles, public artifacts and private installed conversations have separate access checks.

Remaining verification is against actual owner implementation, not another architecture design cycle. The user relays this document; owner acknowledgments have not been received directly.

## Intelligence delivery and acceptance

### Active second slice against Cursor commit 836b862

Cursor's analytical gateway additions are now committed. Codex is improving those implementations rather than adding competing tools. Reserved edits: `agentAnalyticalContext.js`, `agentAnalyticalTools.js`, narrow tool-description corrections in `agentInformationCatalog.js`, a read-only engine-client method, and dedicated analytical integration tests. In Alpha Engine: an additive market-context read in `api_routes.py`, its projection module, and tests. This overlaps Cursor's recently completed analytical wiring; configuration/persona schemas, source selection policy and orchestration remain Cursor-owned and untouched. The user authorized independent intelligence work; direct owner acknowledgment remains relayed by the user.

Concrete issues: global top rankings are not related-company evidence; new analytical reads were ignoring the tool session cutoff; related-symbol expansion lacked an aggregate bound. Codex will preserve trade eligibility, use explicit sector/industry proxy labels, enforce bounded expansion, and reuse Alpha Engine's existing price-context calculator. Current-only company metadata and reconstructed bars will not be labeled historically captured evidence.

Second slice implemented: dated market/benchmark read, cutoff-aware analytical tools, catalog peer relationships, bounded session-local grants, and integration tests. The narrow shared gateway edit copies expansion state per session and checks server-supplied exclusions. One existing analytical test was updated for the new dated response contract. Selected checks: 36 JavaScript and 29 Python tests passed. Cursor still needs to route Research Partner investigations through the shared tools and map persisted mandate/configuration scope into tool context; those services were not edited by Codex.

The added HTTP route acceptance test also passed, bringing this slice to 30 distinct passing Python tests. New market-context routing validates the live-universe boundary and session format before returning engine-calculated metrics.

The detailed capability inventory and four-MR intelligence sequence are in [AI intelligence implementation plan](AI_INTELLIGENCE_IMPLEMENTATION_PLAN.md). Codex's first bounded implementation adds cutoff-safe forecast reads and an optional shared evidence source. It does not alter shared gateway permissions, persona configuration, clocks, risk policies or default agent allowlists.

Existing selected JavaScript suites: 31 tests passed. New cross-service baseline guards: 4 tests passed. The expanded run including the source adapter and qualitative evidence suite passed 48 tests. Alpha Engine baseline trace/benchmark/research-data checks passed 24 tests; the forecast change and existing price-range suite passed 12 tests. These are local tests with fixtures, not live model evaluation or profile/schedule end-to-end acceptance.

### Active intelligence release: outcome memory and selective investigation

Codex reserves `ai/decisionMemory.js`, `ai/stockTraderReasoningAgent.js`, `ai/strategies/stockTraderDecision.js`, `ai/strategies/catalystMomentumStrategy.js`, and a shared `ai/analyticalIntelligence.js` helper plus dedicated tests. Narrow integration edits are reserved in `ai/stockTraderResearchService.js`, `ai/aiBotService.js`, `ai/researchContext.js`, `researchPartner/researchSession.js`, `researchPartner/researchPlanner.js`, `researchPartner/researchAnalyticalTools.js`, and `researchPartner/evidenceBridge.js`. These overlap Cursor's completed research wiring; this notice flags that overlap before modification. Cursor retains conversation, configuration/personality editing, dispatch, and scheduling. No schema migration or separate runtime/store is proposed. Direct acknowledgment is not claimed; the user remains the coordination relay.

Use existing configuration `methodology` values to select validated investigation requirements. Persist bounded hypothesis revisions in existing decision/report JSON and ResearchThesis/ResearchThesisAssessment, preserving prior records. Carry owner-scoped, cutoff-filtered conclusions and observed outcomes into subsequent research. Replace automatic analytical tool sweeps with explicit model-selected requests and preserve actual requests/results/usage. External filing/news expansion is deferred. No modifications to conversational services, schedules, or personality presets are included.

Integration update: Cursor extracted `researchPartner/researchExecution.js` during this work. Following the user's instruction to proceed, Codex is integrating selective research and owner-only analytical memory into that extracted service, preserving Cursor's claim, viewer authorization and transaction paths. `researchSession.js`, conversation services and dispatch remain Cursor-owned. The collector now returns `{records, results, trace, usage}`; it performs no reads unless requests are explicitly supplied. Narrow source-on-demand wiring also touches `ai/researchToolGateway.js`; no new runtime or scheduling path is introduced.

Additional bounded integrity fixes: `agentInformationCatalog.js` documents optional symbol-targeted evidence requests; `evidence/newsEvidenceFetcher.js` and `evidence/secFilingsEvidenceFetcher.js` retain real capture timestamps instead of clamping them to a historical cutoff. These are retrieval-integrity corrections only; filing content and news ingestion are not expanded.

Evidence capture integration: Codex also reserves the narrow `evidenceRegistry.js` live-capture option. Research Partner must retain its request-time knowledge cutoff while permitting real capture timestamps measured after the source call completes. Historical/default registry behavior stays strict; no timestamp backdating or historical content-version assumption is introduced.

Release verification: the analytical changes integrate with Cursor commit `bae3de9` without changing conversation, configuration, scheduler, or schema ownership. The audit is `docs/AI_INTELLIGENCE_RELEASE_AUDIT.md`. Regression: 70 suites / 305 tests passed; subsequent focused evidence-capture and viewer-isolation checks bring coverage to 307 distinct passing tests. No paid calls, deployment, or database mutation were used for this verification.
