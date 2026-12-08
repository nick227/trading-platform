# RQO5 Session Verifier (`server/scripts/verifyRqo5Session.mjs`)

Read-only operational script for auditing scheduled `researchWorkflowJob` sessions during the RQO5 passive acceptance period (baseline: `2026-12-07`, post-RQO4 acceptance through `2026-12-14`).

## Safety & Read-Only Guarantee
- Performs **only** Prisma `findMany`, `groupBy`, and `count` queries.
- Never triggers `runResearchWorkflows`, `runOriginalSourceWorkflows`, or any paid LLM/external API call.

## Required Environment
- `DATABASE_URL` (MySQL/MariaDB Prisma connection string; provided automatically when run inside Railway via `railway ssh`).
- Optional `SESSION=YYYY-MM-DD` (defaults to CLI date argument or current UTC `YYYY-MM-DD`).

## Usage

From the repository root (or inside `tradeloom-api` via `railway ssh`):

```bash
# Inspect a specific session on staging via Railway SSH
railway ssh -- node server/scripts/verifyRqo5Session.mjs 2026-12-07

# Or using SESSION environment variable
SESSION=2026-12-08 railway ssh -- node server/scripts/verifyRqo5Session.mjs

# Or locally against configured DATABASE_URL
node server/scripts/verifyRqo5Session.mjs 2026-12-07
```

## Expected Output
Prints a single JSON object containing:
- `session`: Audited `YYYY-MM-DD` session date.
- `runs`: Per-analyst `ResearchRun` records (`ownerId`, `workflow`, `status`, `model`, `costCents`, `evidenceCount`, `summary`).
- `runCostCentsTotal`: Sum of `costCents` across all `ResearchRun` rows for the session.
- `findingsCount` / `findings`: Published/retracted `ResearchLedgerEntry` findings opened on `session`.
- `governorBuckets`: `AiUsageBucket` rows for `platform:YYYY-MM` and `research:*:YYYY-MM`.
- `originalSourceCalls`: `AiUsageCall` aggregates (`jobKey` starting with `orig:`) grouped by `botId` and `status`.
- `sessionEvidenceByKindClass`: `ResearchLedgerEvidence` counts grouped by `sourceKind` (`filing`, `engine`, `news`) and `evidenceClass`.
- `ledgerTotals`: Cumulative `entries`, `revisions`, `evidence`, and `links` counts.
