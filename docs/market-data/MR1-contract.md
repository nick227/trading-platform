# Market data reliability: persistence contract (MR 1a)

`LiveQuote` remains the shared latest-observation store. `observedAt` is provider event time; `receivedAt` and `persistedAt` are separate operational times. Existing write-time rows retain their price with unknown observation time. Missing change and volume are null, never fabricated zero. Quotes are never deleted for age. Older events cannot overwrite newer observations. Replay cache entries are excluded from persistence.

Quote API reads are database-only, including stale results. `freshness` is live (<5s), fresh (<30s), stale, unknown or missing. Stale is elapsed observation age, including market closures; it does not by itself mean provider failure. `updatedAt` in the response aliases verified observation time (null for legacy rows). Consumers must display age/source and must not treat stale data as executable. Existing session-close simulation contracts remain authoritative.

Cursor integration: Stocks and Portfolio should consume these fields without replacing null change/volume with zero. `/api/market/subscribe` remains a compatibility acknowledgement and does not schedule provider work. Durable universe/watchlist coverage follows in MR 1b. No Stocks or Portfolio UI files changed.

Rollout: apply the Prisma migration and deploy server and worker together; stop old worker versions before starting the new writer (old versions delete stale prices and persist write timestamps). Production processing is not verified by local unit tests. Verify worker heartbeat, provider credentials, new observedAt values and retained stale quotes after deployment. No production data mutations or deployments performed here.

Validation: mocked database failure/recovery, restart ordering, concurrent flushes, quote-vs-trade freshness, replay exclusion, repeated cached HTTP reads without provider calls. MySQL integration and production runtime measurements remain separate rollout checks.
