# Data acquisition: use Alpha Engine, stop local duplicates

Status: complete, 2026-12-07. Merged TradeLoom #340 and Alpha Engine #121. Initiative closed; no further acquisition infrastructure. P6 scientific research objectives remain separate.

## Decision

Local TradeLoom consumes Railway’s existing Alpha Engine API. It keeps its own application database. Railway continues to run research workflows, paid AI, and acquisition schedules. No new acquisition service, budget ledger, sync protocol, or development-mode framework.

## Approved configuration

| Setting | Localhost | Railway |
|---|---|---|
| `ENGINE_URL` | `https://alpha-engine-staging.up.railway.app` | Existing connection (unchanged) |
| `INTERNAL_READ_KEY` | Matching Alpha Engine read key | Unchanged |
| `ENABLE_AI_PAID_CALLS` | `false` | Preserve current setting |
| `ENABLE_RESEARCH_WORKFLOWS` | `false` | Preserve current setting |
| Automatic market data acquisition | Disabled | Enabled |
| Application database | Local | Railway |
| Direct SEC / FRED / news acquisition | Denied by default | Allowed (`RAILWAY_ENVIRONMENT`) |

Override for intentional local provider tests only: `ALLOW_DIRECT_EXTERNAL_ACQUISITION=true`.

## What already exists

| Need | Mechanism |
|---|---|
| AE reads | `ENGINE_URL` + `INTERNAL_READ_KEY` (`server/src/clients/engine.js`) |
| Paid OpenAI | Opt-in `ENABLE_AI_PAID_CALLS=true` |
| Research / original-source jobs | Opt-in `ENABLE_RESEARCH_WORKFLOWS=true` |
| Local historical warehouse | AE research publisher + signed `GET /api/sync/bars` |
| Direct-fetch gate | `allowDirectExternalAcquisition` in `sourceSecurity.js` |

## Bypass paths (gated locally)

| Path | Providers | Local default |
|---|---|---|
| Original-source SEC | SEC EDGAR | Denied |
| AI evidence SEC | SEC EDGAR | Denied |
| Macro official fallbacks | FRED / BLS / Treasury / FOMC | Denied; AE `macro_series` still used |
| News | Alpaca news | Denied |
| OpenAI | OpenAI | Off via `ENABLE_AI_PAID_CALLS=false` |

Brokerage Alpaca account/stream traffic stays connection-specific.

## Acceptance

- Ordinary local usage with Railway `ENGINE_URL` generates zero direct external provider requests.
- Railway research workflows, AI configuration, and acquisition schedules remain enabled as deployed.
- AE stored-data / research-data reads do not trigger provider work.
- `live_bars` retries after `partial` the same UTC day; publish still requires full success.
- Signed bar sync and the local warehouse remain usable as today.
