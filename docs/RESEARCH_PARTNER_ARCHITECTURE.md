# Configurable AI Research Partner

The current agent architecture and development ownership are defined in [Unified AI Agent Architecture](UNIFIED_AGENT_ARCHITECTURE.md). The notes below describe the historical RP-01 implementation.

RP-01 establishes user-owned research-only persistence, immutable versions of the user's mandate, and bounded validation.

## Records
- ResearchPartner: owner, draft/active/archived state, active mandate version.
- ResearchMandateVersion: immutable statement of user objective and hypotheses.
- ResearchSession: investigation with pinned mandate version, lifecycle and result.
- ResearchMessage: user/assistant/tool message timeline with source references.

Research Partner records do not create trading bots, portfolios or executions. Hypotheses are unverified user-supplied questions, not factual evidence.

## Migration
MySQL/MariaDB migration supplied. Deploy via the application's established migration mechanism, not both raw SQL and prisma db push on the same schema. No deployment or migration was performed by this PR.

## Parallel work
Historical RP releases separated flagship work from Research Partner work. Current ownership is superseded by the explicit file ownership map in [Unified AI Agent Architecture](UNIFIED_AGENT_ARCHITECTURE.md): Cursor owns agent infrastructure, Antigravity owns profiles and schedules, and Codex owns architecture reconciliation and integration review.
