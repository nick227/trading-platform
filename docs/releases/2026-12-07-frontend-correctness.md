# 2026-12-07 — Frontend correctness and efficiency (v1.5.1-frontend-correctness)

Nine pull requests, merged in order: #311–#313, #322–#326 and #327. The rules, measuring method,
full before-and-after table and release log are in `docs/architecture/FRONTEND_CORRECTNESS.md`.

## What changed
- **One store for API reads** (`app/src/data/resource.js`, `useResource`): one entry per key shared by
  every reader, one request in flight per key, polling at the shortest interval asked for and paused
  while the tab is hidden, cancellation when the last reader leaves, and account isolation.
- **Lifecycle and cancellation:** superseded requests are aborted; timers die with their component.
- **Route-level lazy loading:** every page but Home loads on first visit; the navigation preloads code.
- **Re-renders:** stable auth context, memoized portraits, one shared research-pulse read.
- **Search:** admin and Stocks searches send one request per pause; a table reloads alone.
- **One vocabulary:** formatters in `ui/format.js`, bot and order statuses in `ui/status.js`.
- **Classification:** platform strategy bots are no longer listed or badged as AI analysts.
- **Close (#327):** admin layout regression spec repaired and added to CI; unused chart libraries
  removed; no render before a store entry's first answer.

## Measured (before → after)
- JavaScript on first visit: 150.0 → 81.6 KB gzip (−46%).
- Polling while the tab is hidden, 10 minutes: bot dashboard 60 → 0 requests; admin shell 20 → 0.
- Admin bot search 15 → 1 request; order filter 12 → 1; next page 4 → 1; customer search 5 → 1.
- Stocks search 6 → 1 request; research pulse across Home → Analysts → Home 3 → 1.

## Fixes
Account switches no longer show the previous account's data. A late profile answer no longer
redirects back to the previous profile. Backtests no longer time out while the tab is hidden. An order
being checked no longer vanishes from Portfolio. The admin order filter lists the statuses the server
sets. A partial market-data health answer no longer blanks the admin AI page.

## Known limitations
- The analyst roster is hardcoded in the frontend (temporary debt; see the architecture document).
- The NVDA stock page renders 131 components on load against 122 before the release: one render per
  independent answer, kept so its dashboard, dossier and history load independently.
- A Community → Strategies row does not link to its strategy's broadcasting profile (needs the
  template id on directory rows).

## Preserved work
Work from the parallel remediation session is in `main` via #314 or archived:
`archive/remediation-series-20261206`, `archive/security-private-caching-20261206`; the FC4 snapshot
in `archive/feat-fc4-renders` matches #322.
