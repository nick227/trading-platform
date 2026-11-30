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

Named presets `balanced`, `skeptical`, and `exploratory` are data in `server/src/services/ai/agentPersonality.js`. Applying a preset writes a new configuration version. It does not deploy code.

The server composes the prompt from these variables. Personality may change emphasis and which supplied claim is challenged. It cannot add an evidence id.

## Who may read a row

The partner owner, or a platform owner (`usr_platform_canonical` or `usr_platform_*`) when the row is a preset. `bot.config.configurationVersionId` uses that rule in `informationAccessForBot`. With no pin, a stock trader keeps its definition tool list.

## Antigravity

`PublishedAgentSnapshot` is not in this schema. When that table exists, add a nullable opaque column and do not copy the configuration body:

```sql
ALTER TABLE `PublishedAgentSnapshot`
  ADD COLUMN `sourceConfigurationVersionId` VARCHAR(191) NULL;
```

A schedule pins that id beside the mandate version. Private messages stay on the partner.

## Left to Codex

Further source adapters, forecast-contract checks, and evidence-quality rules. Do not register a new provider here.
