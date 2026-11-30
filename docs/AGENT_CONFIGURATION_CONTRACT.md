# Agent configuration contract

For Codex. This is the content of `AgentConfigurationVersion`. It does not change evidence quality, source adapters, or execution safeguards.

## Record

`AgentConfigurationVersion` belongs to one `ResearchPartner`. Rows are immutable. A change inserts the next integer `version` and moves `ResearchPartner.currentConfigurationVersionId`. It does not change `currentMandateVersion`.

`ResearchMandateVersion` remains objectives, interests, watchlists, hypotheses, horizon, and exclusions.

A research session pins `mandateVersion` and, when the partner has one, `configurationVersionId`. Retries keep that pair.

## Content

```json
{
  "sources": ["news", "filings"],
  "tools": ["get_research_evidence"],
  "personality": {
    "conversational": {
      "tone": "plain",
      "humor": "low",
      "verbosity": "medium",
      "assertiveness": "medium",
      "technicality": "medium",
      "challenge": "medium"
    },
    "analytical": {
      "skepticism": "medium",
      "curiosity": "medium",
      "contrarian": "low",
      "patience": "medium",
      "evidencePreference": "balanced",
      "adaptability": "medium",
      "decisiveness": "medium"
    }
  },
  "methodology": "evidence_first"
}
```

`sources` and `tools` are required. A tool is valid only when one of its sources is selected. The map is `AGENT_INFORMATION_SOURCES` in `server/src/services/ai/agentInformationCatalog.js`. Unknown keys are rejected. A raw system prompt is not a field.

Personality is optional for a stock-trader pin that only selects sources. Creating or revising a Research Partner configuration requires personality. Scales are `low`, `medium`, `high`. Tone is `formal`, `plain`, or `direct`. Evidence preference is `primary`, `balanced`, or `contrarian`. Methodology is `evidence_first`, `hypothesis_seeking`, or `contradiction_seeking`.

Named presets `balanced`, `skeptical`, and `exploratory` are data in `server/src/services/ai/agentPersonality.js`. A preset fills the same fields a person can edit: tone, verbosity, skepticism, curiosity, contrarian thinking, patience, adaptability, evidence preference, the other stored scales, methodology (analytical outlook), sources, and tools. Saving the edited object writes the next configuration version. It does not deploy code and does not rewrite existing sessions.

`POST /api/research-partners/:id/configurations/proposals` returns a proposed content object and a change list. It does not insert a version. The next version is written only by `POST /api/research-partners/:id/configurations` after the person approves that object. `GET /api/research-partners/configuration-schema` returns the allowed values and preset bodies.

The server composes the prompt from these variables. Personality may change emphasis and which supplied claim is challenged. It cannot add an evidence id.

## Who may read a row

The partner owner, or a platform owner (`usr_platform_canonical` or `usr_platform_*`) when the row is a preset. `bot.config.configurationVersionId` uses that rule in `informationAccessForBot`. With no pin, a stock trader, personal trader, or momentum run keeps its definition prompt and tool list. A pin selects that row's tools and, when personality is present, appends the same instruction text. Paper order paths and risk checks stay on their current functions.

## Antigravity

`PublishedAgentSnapshot` is not in this schema. When that table exists, add a nullable opaque column and do not copy the configuration body:

```sql
ALTER TABLE `PublishedAgentSnapshot`
  ADD COLUMN `sourceConfigurationVersionId` VARCHAR(191) NULL;
```

A schedule pins that id beside the mandate version. Private messages stay on the partner.

## Viewer conversations

Antigravity calls `openViewerConversation` only after its public profile authorizes that viewer. The function is not an owner route. It stamps `ResearchSession.viewerUserId` and pins the published configuration version id supplied by the caller. The owner's session list, activity feed, and interpreter context require `viewerUserId` null, so one viewer's messages are not returned to the owner or to another viewer. A viewer conversation does not revise the mandate or the configuration.

## Scheduled research

Antigravity owns recurrence, calendars, and installation state. Cursor admits one queued research session through `admitScheduledResearch`:

```json
{
  "ownerUserId": "user id",
  "installationId": "opaque",
  "scheduleVersionId": "opaque",
  "occurrenceId": "opaque",
  "activityId": "opaque",
  "agent": {
    "agentId": "ResearchPartner.id",
    "configurationVersionId": "AgentConfigurationVersion.id",
    "mandateVersionId": "ResearchMandateVersion.id"
  },
  "question": "optional"
}
```

Both version rows must belong to that partner, and the partner must belong to `ownerUserId`. The admission key is `installationId:occurrenceId:activityId`. A retry returns the original session and does not re-resolve versions or place an order. Running the model remains the existing explicit research action.

## Left to Codex

Further source adapters, forecast-contract checks, and evidence-quality rules. Do not register a new provider here.
