# CadenceDesk V2: production stabilization

Status: V2 is feature-complete (release `v2.0.0-cockpit-morning-plan`, main `e5819ccd`; runbook in
[RELEASE_V2_CONSOLIDATION.md](RELEASE_V2_CONSOLIDATION.md)). This phase changes nothing about the workspace architecture
and adds no features. It completes acceptance, fixes defects that production use reveals, and records the debt.

Real-money execution stays disabled: SHADOW mode on, no live broker orders, practice simulator off until the Monday check.

---

## 1. Production acceptance, 2026-12-26 (market closed, Saturday)

Two dedicated accounts were created through ordinary signup on production:
`cd-acceptance-a-20261226@example.test` and `cd-acceptance-b-20261226@example.test`. The `example.test` domain cannot
receive mail. Their passwords live only on the operator's machine.

### Authenticated workflows (account A)

| Check | Result |
|---|---|
| Signup, then onboarding (time zone, Standard trade size, no stocks), then Start now | Lands on `/schedule` |
| First day | Market closed, so it shows Monday 12-28 with 3 suggestions and the brief ("Market closed today · Showing the next trading day") |
| Suggestion detail with the simulator flag off | **Practice this** is hidden (as intended) |
| Add to schedule | Added. **Defect found and fixed**, see below |
| Reminder at 08:35 CT Monday | Created, state `watching` |
| Price alerts on SPY at +0.2% / −0.2% of Thursday's close ($741.59 / $738.63) | Created, state `watching` |
| Edit a reminder (10:00 → 10:30), then remove it | "We remind you once at 10:30 AM CT", then removed |
| Partner launcher on Portfolio, Explore and Settings | Present on all three; panel opens over the workspace; canned answer works with AI off |
| Page errors / 5xx during the run | None |

### Account isolation (account B against A's four item ids)

| Attempt | Expected | Result |
|---|---|---|
| `PUT /api/v2/items/:id` (edit) | 404 | 404 ×4 |
| `DELETE /api/v2/items/:id` | 404 | 404 ×4 |
| `POST /api/v2/events/:id/practice` | 403 or 404 | 403 ×4 (the simulator-off check runs first) |
| B's Monday schedule | no events from A | 0 events |
| A's items afterwards | unchanged | unchanged |

### Defects found and fixed

1. **A trade added for a later day never started watching** (PR #476, deployed 72fb8c5b). *Add to schedule* promises
   "We watch NVDA from 8:35 AM and alert you". The client only armed trades for *today* that already had a computed
   size. So planning Monday from the weekend (the desk's default view whenever the market is closed) left the trade
   `planned`, and so did every Morning Breakout added before 8:35. The alert loop watches only `watching` trades, so
   no alert would have come. The client now asks the server to watch. The server already accepts a later day and an
   unfilled Morning Breakout, and still refuses moving prices, closed windows and plans without prices. Regression
   test: `CalendarApp.test.jsx` "a Morning Breakout added before its levels exist…" (fails without the fix).
2. **The price-alert form started empty on weekends** (PR #476). With no live price it now starts at the previous close
   from the day plan.
3. **The 5-day range tooltip quoted a coverage percentage** (this PR). The chart view's tooltip said "In past tests the
   price ended inside ranges like this 79% of the time". That breaks our own rule (AE inventory A4): no coverage
   figure without the band's width and a benchmark beside it. The live forward record is also lower: 75.9% of 2,085
   forecasts (95% CI 69–82%), which Alpha Engine itself marks as insufficient history. The sentence was removed.

After the fix, A's NVDA Morning Breakout was armed (`planned` → `watching`) through the same API call the fixed
client makes. Monday's schedule for account A:

| Item | Fires when |
|---|---|
| NVDA Morning Breakout (trade, watching) | Levels filled when the first 5 minutes close (8:35 CT); alerts on a break inside 8:35–9:30 CT |
| Reminder "Acceptance reminder" | 08:35 CT |
| SPY at or above $741.59 | First live SPY trade at or above that level |
| SPY at or below $738.63 | First live SPY trade at or below that level |

## 2. Monday 2026-12-28 acceptance runbook

All checks are read-only except step 4, which flips one flag the owner already approved.

1. **Feed health (after 9:40 ET).** `v2_feed_health` reports fresh IEX quotes for SPY, QQQ and NVDA (worker logs).
2. **Notification firing (by 9:45 CT).** Sign in as account A:
   - the 08:35 reminder appears in the alert list;
   - the NVDA levels are filled after 8:35 and its trigger alert fires if NVDA breaks out before 9:30;
   - each SPY alert fires the first time SPY crosses its level (one of them almost certainly will at ±0.2%).
   - Cross-check the worker logs for the alert loop and dispatcher lines, and `GET /api/v2/alerts` for A.
   - **Pass:** every condition that was met produced exactly one alert, at the first qualifying live price, and nothing
     fired outside its window.
3. **Delivery channels.** In-app delivery is what can be verified today. Browser push needs the operator's own
   subscription: open Settings → Alerts in a real browser, allow notifications, and add a reminder two minutes ahead.
   Email cannot deliver: `RESEND_API_KEY` and `EMAIL_FROM` are unset (§3, D2).
4. **Simulator (only if steps 1–2 pass).** Set `V2_PRACTICE_ENABLED=true` on **tradeloom-api and tradeloom-worker**,
   restart both, then as account A practice one suggestion.
   - **Pass:** the practice buy fills at the first trigger price plus slippage, the sale at stop, target or sell-by.
   - **Pass:** the trade shows the *Practice* label everywhere.
   - **Pass:** Portfolio keeps it separate from recorded and broker trades.
   - **Pass:** account B sees nothing of it.
   - **Rollback:** unset the flag on both services and restart. Practice rows stay labelled and never mix into
     recorded totals.
5. **Afterwards.** The two acceptance accounts can stay; they are inert, and their mail domain is undeliverable.
   Removing them is the owner's call: it is a production data change.

## 3. Technical-debt register (prioritised, no scope expansion)

**P1** means it can cause a user-facing failure or a security exposure soon.
**P2** means it limits operation or adds cost.
**P3** means hygiene.
Nothing here is scheduled into a new feature release; each item is a small, separate PR when picked up.

| # | Pri | Item | Why it matters | Smallest fix |
|---|---|---|---|---|
| D1 | P1 | **Signup is open and email verification is skipped** by default (`betaFlags.js`) | Anyone can create production accounts; there is no proof of address | **Partly done (#479):** in production, if verification is required but email isn't configured, signup refuses (503) rather than create unverifiable accounts, and the API logs `[auth_readiness]` at start. Remaining: an owner decision. Invite-only (`ALLOW_OPEN_REGISTRATION=false`), or `SKIP_EMAIL_VERIFICATION=false` after D2 |
| D2 | P1 | **No email transport** (`RESEND_API_KEY`, `EMAIL_FROM` unset) | Password reset and invites send nothing; a locked-out user cannot recover | **Needs owner setup.** Code is complete (`services/auth/email.js`: hashed single-use tokens, reset revokes sessions, no account enumeration). Steps: (1) a Resend account; free tier 3,000 emails a month (100 a day), Pro $20/month if ever needed. (2) A sending domain you own, verified with DNS records, about $10–15 a year if a new one is bought; a `railway.app` address can't be verified. (3) Set `RESEND_API_KEY`, `EMAIL_FROM` and `APP_BASE_URL` on the api service. (4) Then `SKIP_EMAIL_VERIFICATION=false` |
| D3 | — | ~~Duplicate-submit protection is in-process~~ | — | **Done (#479):** `DeskLock` table lease (15 s, takeover of expired holders, deadlock-safe), checked against real MySQL in CI with 8 racing writers. Still correct with more than one API instance |
| D4 | P2 | **Lint sits at exactly 50 of 50 warnings** | Any new warning fails CI; most are `setState` in effects | Fix ~10 warnings, then lower the cap |
| D5 | P2 | **V1 server routes and tables still mounted** | Attack surface and maintenance cost; some are read by workers, Alpha Engine and Session Desk | A route-by-route caller audit (logs plus code search), then unmount in small PRs. Never touch Session Desk |
| D6 | P2 | **Explore depends on the owner's machine** (`research-desk-worker`) | Explore shows "unavailable" whenever that machine is off | Accept and document, or move a read-only snapshot to Railway (cost decision) |
| D7 | P2 | **Alpha Engine is the largest resident cost** (peak 2.0 GB memory, 0.06 vCPU on average; the nightly lifecycle runs about 3 minutes) | It pays for idle memory between nightly runs | Profile startup memory; see the roadmap's Phase 0 |
| D8 | P2 | **Trading calendar ends in 2028** (`dayView.js` guards 2020–2028) | Hard failure on 2029-01-02 | Extend the holiday table and the guards before 2028-Q4 |
| D9 | P3 | Unused V2 endpoints: `/ai/thread`, `/events/agenda`, `/events/archived`, `/execution/*` | Dead surface | Remove after one release with no hits in the logs |
| D10 | P3 | Prisma 5.x is outdated | Missed fixes | Planned upgrade on a branch with the migration-history CI job |
| D11 | P3 | Known schema drift (legacy `BuyListVersion` defaults) recorded in `prisma/known-drift.sql` | Masks future drift on that table | Fold into the V1 table retirement (D5) |
| D12 | P3 | Main bundle 380 KB (113 KB gzipped), +24 KB in V2 | Slower first load on phones | Lazy-load Explore and Settings |
| D13 | P3 | `/v2/settings` is re-read on every Settings visit | One extra request | Share the shell's copy |
| D14 | P3 | Archived drafts have no restore UI | Accepted removal; data is kept | Leave unless asked |
| D15 | P3 | Schwab connection is waiting on Schwab's approval; push needs VAPID keys per environment | External | Owner |

## 4. Production safeguards (unchanged)

- SHADOW execution mode on; no live broker order path is enabled.
- `V2_PRACTICE_ENABLED` unset; it fails closed: the API refuses practice and the worker skips practice blocks.
- `V2_AI_ENABLED` unset; Partner answers canned questions only, with no paid AI calls.
- The CI migration-history job checks every migration against a fresh MySQL 8 before promotion.
