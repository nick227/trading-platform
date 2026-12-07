# Frontend correctness and efficiency

Status: release in progress (December 2026). This document holds the rules the release
establishes, how they are measured, and the log of its pull requests.

## Reading API data: one store

`app/src/data/resource.js` is the one store for API data a screen reads and may keep fresh, and
`useResource` (`app/src/data/useResource.js`) is the way components read it:

```js
const { data, error, loading, refreshing, refresh, mutate } = useResource(
  `bots/${botId}/activity`,
  ({ signal }) => loadBotActivity(botId, { signal }),
  { scope: 'account', refreshMs: running ? 30_000 : 0 }
)
```

| Rule | How the store keeps it |
|---|---|
| Multiple consumers | One entry per key; every component reading the key shares it. |
| Deduplication | At most one request in flight per key. `refresh()` during a request starts one follow-up when it settles, shared by concurrent callers, so data asked for after a change is fetched after it. |
| Stale data | A reader that mounts refetches data older than `staleMs` (15 s by default). A failed refresh keeps the last good data and reports `error` beside it. |
| Polling | One timer per key at the shortest `refreshMs` any current reader asked for, timed from the last attempt (a failing endpoint is not retried in a tight loop). Paused while the tab is hidden; due refreshes run when it is visible again. |
| Cancellation | Fetchers receive an `AbortSignal`; `get`/`getPage` (`api/client.js`), `alphaFetch` and the admin client read functions accept it. A request is aborted when its last reader leaves; a late answer is never applied. |
| Account isolation | `scope: 'account'` keys include the signed-in account. `AuthProvider` calls `setResourceAccount` when the session is known and whenever it changes; the old account's requests are aborted and its data dropped. Account data is not read before the session is known. |
| Cleanup | A key with no readers stops its timer at once and drops its data after five minutes. |

Use `scope: 'account'` for anything private to the signed-in account. `mutate` writes data a
mutation's response confirmed; `invalidateResources(prefix)` marks keys stale and refetches the
ones being read; `prefetchResource` loads a key before it is read.

## Measuring

Both scripts live in `app/scripts/perf/` and are run before and after each pull request.

- `node scripts/perf/bundle.mjs` (after `npm run build`): the JavaScript every first visit downloads
  (entry plus the modulepreloads in `dist/index.html`), all JavaScript, and the largest chunks.
- `BASE=http://localhost:4191 node scripts/perf/runtime.mjs` against a Vite dev server: API requests
  and React render work for public pages (from the API the server proxies to), and for signed-in and
  admin pages from mocks (no real account is touched); polling over ten simulated minutes visible and
  ten hidden (Playwright's clock); the admin search typing a five-letter query and paging once.
  Renders count function and class components whose render ran, read from the DevTools hook React
  already calls.

### Baseline (main at 20f9883, 2026-12-06)

| Measure | Baseline |
|---|---|
| Initial JavaScript (every first visit) | 2 files, 491.6 KB (150.0 KB gzip) |
| All JavaScript | 56 files, 1074.6 KB (330.4 KB gzip) |
| Running bot dashboard, 10 min visible / 10 min hidden | 60 / 60 requests |
| Admin shell, 10 min visible / 10 min hidden | 20 / 20 requests |
| Hovering the primary navigation | 1 request (to a malformed URL) |
| Admin bot search, typing "alpha" | 15 requests |
| Admin order symbol filter, typing "NVDA" | 12 requests |
| Admin orders, one page forward | 4 requests across three tables |
| Admin customer search, typing "alice" | 5 requests, 1,060 component renders |
| Signed-in portfolio, first load | 12 requests, 60 component renders |
| Public pages, first load (requests / renders) | Home 4 / 123 · Analysts 2 / 124 · Evelyn 5 / 95 · NVDA 5 / 122 · Community 5 / 60 · Research 2 / 113 |

### After the release (FC1–FC9, 2026-12-07)

Same scripts; public pages against live data, so their render counts move with which answer arrives
first (Home measured 124–205 on main across three runs).

| Measure | Baseline | After |
|---|---|---|
| Initial JavaScript (every first visit) | 491.6 KB (150.0 KB gzip) | **253.4 KB (81.6 KB gzip), −46%** |
| All JavaScript | 1,074.6 KB in 56 files (330.4 KB gzip) | 1,077 KB in 91 files (345.1 KB gzip: more, smaller chunks compress less well; each page loads only its own) |
| Running bot dashboard, 10 min visible / hidden | 60 / 60 | 60 / **0** |
| Admin shell, 10 min visible / hidden | 20 / 20 | 20 / **0** |
| Hovering the primary navigation | 1 request (malformed URL) | **0** (route code preloads instead) |
| Admin bot search "alpha" | 15 requests | **1** |
| Admin order filter "NVDA" | 12 requests | **1** |
| Admin orders, one page forward | 4 requests, three tables | **1**, its own table |
| Admin customer search "alice" | 5 requests, 1,060 renders | **1**, 742 |
| Stocks catalog search "nvidia" | 6 requests | **1** |
| Stock chart 1Y → 1M → 1Y | 2 history requests | **1** |
| Stock page → trade page | 1 dashboard request | **0** |
| Research pulse, Home → Analysts → Home | 3 requests | **1** |
| Signed-in portfolio, first load | 12 requests, 60 renders | 12, 59 |
| Public pages, first load (requests / renders) | Home 4 / 123 · Analysts 2 / 124 · Evelyn 5 / 95 · NVDA 5 / 122 · Community 5 / 60 · Research 2 / 113 | Home 4 / 125–154 · Analysts 2 / **102** · Evelyn 5 / 77–91 · NVDA 5 / 131 · Community 5 / 58 · Research 2 / **81** |

NVDA stays above its baseline: 131 renders against 122. FC2 split the stock page into three
independent store entries (dashboard, dossier, history), and each answer re-renders the page as it
lands, which was 144 renders. FC9 removed the part that was pure overhead: the store no longer
publishes "fetching" before an entry has data, because readers only show it as `refreshing`, so a
first load no longer renders every reader once before any answer exists (144 → 131 on NVDA, and
fewer renders on every page that reads through the store). The remaining difference is one render
per independent answer; merging the reads would trade away independent loading, so it stays.

Visible polling is unchanged on purpose: a running bot refreshes every 10 s and the admin overview
every 30 s while someone is looking.

Correctness fixes along the way: account switches no longer show the previous account's data; a late
profile answer no longer redirects back to the previous profile; backtests no longer time out while
the tab is hidden; an order being checked no longer vanishes from Portfolio; the admin order filter
lists the statuses the server sets; strategy bots are no longer listed or badged as AI analysts.

## Known architectural debt

**The analyst roster is hardcoded.** `app/src/ui/research/analysts.js` lists the eight analysts, and
`isAnalystProfile` classifies a profile as an analyst by membership in that list (FC7). This is a
temporary measure, not the classification model: the server gives analysts and platform strategy bots
the same profile kind (`platform_personality`), and nothing in the profile says which one it is. The
lasting fix is for the server to state the classification in the profile it serves (for example an
explicit analyst/strategy field derived from its own roster, `personalityRoster.js`), after which the
frontend list and `isAnalystProfile`'s lookup should be removed. Until then, adding or renaming an
analyst requires updating `analysts.js` as well as the server roster; the eight-portrait design is
kept provisionally on the same terms.

## Release log

| PR | # | What changed | Measured |
|---|---|---|---|
| FC1 | #311 | One store for polled and shared reads (above). Removed 102 modules unreachable from the app entry, among them seven polling or caching implementations (`useSharedPolling`, `usePolling`, `usePortfolio`, `useExecutions`, `usePendingOrders`, `useAlphaEngine`, `useDashboardBootstrap`), the unused WebSocket hook, and the `sharedCache` layer whose only caller was a hover prefetch of a malformed URL. Bot dashboard, admin shell and market-data health now read through the store. Sign-in and a failed sign-out no longer keep the previous account's cached user or broker status. | Hidden polling: bot dashboard 60 → 0, admin 20 → 0 requests per 10 min. Nav hover 1 → 0. |
| FC2 | #312 | Lifecycle and cancellation. A late answer for a previous profile could replace the page and, through the canonical-handle redirect, send the reader back to it; profile pages now read through the store keyed by handle (regression test fails on the old page). The stock and trade pages read through the store (one shared dashboard answer; ranges cached; the drawn line stays while another range loads), retiring `loadOnce`. The account menu's profile link is account-scoped (a switch could keep the previous account's link). Backtest polling is abortable and pauses while the tab is hidden, so hidden time no longer spends its attempts. Ticker search and quote lookups cancel superseded requests. Admin feedback and "Link copied" timers are owned by their component (`useTimeout`). No live WebSocket remains after FC1. | Stock range 1Y→1M→1Y: 2 → 1 history requests. Stock → trade page: 1 → 0 dashboard requests. |
| FC3 | #313 | Route-level lazy loading. Every page but Home now loads on first visit: the bot builder, bot dashboard, both stock pages, the trade page, account, bots, lists and sign-in were in the entry chunk. One default `Suspense` boundary in the layout covers lazy pages. The navigation preloads a destination's code on hover, focus or touch (`app/routePreload.js`), replacing the removed data prefetch. `chart.js` and `react-chartjs-2` are listed dependencies that nothing imports (removal left for a dependency update, since it rewrites the shared install). | Initial JavaScript 491.6 → 253.4 KB raw, 150.0 → 81.6 KB gzip (−46%); entry chunk 315 → 77 KB. All JavaScript unchanged (1,075 KB), now in 90 chunks. |
| FC4 | #322 | Context and re-renders. `AppProvider` had no readers (its reducer state was never used) and is removed; #318 had memoized its value. The auth context value is memoized with stable actions, and drops two unused legacy fields. Analyst portraits, marks, avatars and research teasers are memoized (primitive or stable props), so a session or data update skips them. Home, Analysts and the research network share one research-pulse read (`useResearchPulse`); Home's three sources each render only their own sections. | Research pulse, Home → Analysts → Home: 3 → 1 request. Renders on load (three runs each, live data): /research 114 → 81; /analysts 125 → 114; Home 124–205 → 127–172. Home varies with arrival order; a later answer now re-renders 18 components instead of 86. |
| FC5 | #323 | Search amplification. Admin Trading reloaded all three tables (orders, fleet status, bots) on every keystroke and on paging, because its refresh depended on every filter. Each table now reads the store under its own applied query: a filter or page change reloads only that table, the superseded request is cancelled, and the rows stay while the next page loads (`useLastDefined`). Typed text applies once typing pauses (300 ms; Enter applies at once). Admin Users sent one uncancelled request per keystroke; it now follows the same pattern, and a later account drilldown wins over an earlier one. The Stocks catalog search waits for a pause (`useDebouncedValue`) and cancels superseded requests. | Admin bot search "alpha": 15 → 1 request. Order ticker "NVDA": 12 → 1. Next page: 4 requests on 3 endpoints → 1. Users search "alice": 5 → 1 request, 1,060 → 848 renders. Stocks search "nvidia": 6 → 1. |
| FC6 | #324 | One formatting and status vocabulary. Thirteen local money, percent and signed-percent helpers now delegate to `ui/format.js`; a local wrapper stays only where a caller needs a distinct fallback (`null` to hide a row, `?`, `Unavailable`). Admin money shows a dash for a missing amount, not $0.00. Chart summaries use the typographic minus like every other signed figure. New `ui/status.js` mirrors the server's execution statuses: bot labels (two tables merged), open-order set, order labels and tones. Fixes: Portfolio dropped an order being checked (`needs_reconciliation` was missing from its waiting set); the admin order filter offered `pending_fill`, which the server never sets, and lacked submitted, partly filled and being checked. | Behaviour only; regression test for the dropped order fails on the old page. |
| FC7 | #325 | Strategy bots among the analysts. Platform strategy bots share the analysts' profile kind (`platform_personality`): that kind is what lets members follow and sync them, and the server's broadcasting, sync and fleet code depend on it, so the kind stays. The analyst classification now comes from the roster (`ui/research/analysts.js`, `isAnalystProfile`), not the profile kind: the Community Analysts tab lists only the eight, and a strategy profile gets the standard profile page labelled "Rules-based strategy", never "AI analyst". Sync stays, since the strategy page has none. The eight-portrait design is unchanged. | Live data: Analysts listed the eight plus Take profit and rebuy; now the eight. |
| FC8 | #326 | Before-and-after measurements (above). | — |
| FC9 | #327 | Release close. `e2e/visual-admin-foundation.spec.js` had failed since before this release: its mock lacked the market-data health response added with `MarketDataHealthPanel`, so the panel threw and blanked the admin AI page. The mock now carries the server's response shape, the panel treats a partial answer as empty lists instead of crashing the page, and the spec joined both CI browser suites. Removed `chart.js` and `react-chartjs-2` (nothing imported them; charts are plain SVG). The store no longer renders readers before an entry's first answer. Documented the analyst roster as debt (above). Verified that work preserved from the parallel remediation session is in `main` or archived (`archive/remediation-series-20261206`, `archive/security-private-caching-20261206`; the FC4 snapshot in `archive/feat-fc4-renders` matches #322). | NVDA 144 → 131 renders; Analysts 114 → 102; admin customer search 848 → 742. |
