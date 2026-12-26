# CadenceDesk V2: release consolidation (PR #473 + PR #474)

Date: 2026-12-26 (a Saturday; markets closed). This is the release note, verification record and runbook for shipping the cockpit lift (#473) and the Morning Plan (#474) to production as one release.

**Product hierarchy (governs every decision):** the schedule is the product, Alpha Engine is the intelligence, Partner is the assistant, Portfolio is the record.

## 1. Recoverable checkpoints

| Tag | What it marks |
|---|---|
| `main-pre-v2-release` | main before this release (`7c01a017`). Rolling back to it is always possible. |
| `cockpit-baseline-pr473` | the end of PR #473's own work |
| `morning-plan-pre-consolidation` | the end of the Morning Plan work, before this consolidation pass |

## 2. Merge sequence and deployment

1. Mark #474 ready and merge it into `feat/v2-cockpit-lift` (a merge commit). This deploys nothing.
2. Wait for CI on #473's new head SHA (all workflows, including **Migration history**).
3. Merge #473 into `main` with a merge commit. That one commit is the whole release, so a rollback is one revert.
4. The **Verified Staging Promotion** workflow tests the exact main SHA, fast-forwards `staging` to it, and waits for all three Railway services (web, API, worker) to deploy that SHA. Then it checks public web and API availability.
5. The API applies the two new migrations on start (`prisma migrate deploy` in `server/package.json` start).

### Migrations (additive only)

| Migration | Change | Risk |
|---|---|---|
| `20270114090000_v2_practice_trade` | `CREATE TABLE PracticeTrade` | None to existing data. |
| `20270115090000_v2_trading_hours` | `ALTER TABLE UserPreference ADD COLUMN tradingHours VARCHAR(12) NOT NULL DEFAULT 'all'` | Instant on MySQL 8 (a column with a constant default). Existing rows read `all`, the previous behaviour. |

**Verified:**
- CI job **Migration history** (new, `.github/workflows/migration-history.yml`) applies the complete history (80 migrations) to a fresh MySQL 8, as production does on start.
- It then checks that a second run applies nothing, and that the database matches `schema.prisma`.
- One drift predates this release and is recorded in `server/prisma/known-drift.sql`: legacy V1 `BuyListVersion` empty-string defaults. Any other difference fails the job.

### Rollback

- **Code:** `git revert -m 1 <release merge SHA>` on main, then push. The same verified promotion redeploys the previous code. Alternatively, redeploy the previous deployment of each Railway service from the dashboard.
- **Database:** nothing to undo. The previous code never reads `PracticeTrade` or `tradingHours`, and Prisma selects only the columns it knows, so the new table and column can stay in place.
- **Feature switches:** the simulator ships off (below). Partner AI stays off (`V2_AI_ENABLED` unset).

### Production switches (unchanged unless stated)

| Switch | Production value | Effect |
|---|---|---|
| `V2_PRACTICE_ENABLED` | **unset → off (new, fails closed)** | The practice simulator stays off until Monday's live-session check passes. While off, the API refuses Practice (403), the worker skips practice plans entirely, and the app hides **Practice this**. |
| `V2_AI_ENABLED` | unset → off | Partner answers setup questions; no paid AI calls. |
| SHADOW execution mode | on | The desk places no orders. No live execution exists. |

**Turning on the simulator after the live check:** set `V2_PRACTICE_ENABLED=true` on both the API and worker services, then restart both.

## 3. What ships

**Workspace**
- One persistent workspace. Only the centre changes on navigation. The top bar, month calendar, day summary, right rail and Partner stay mounted on every view, Settings included.
- The selected day survives navigation. Rails collapse only when asked.
- Partner has a floating launcher on every view and one conversation that survives navigation.

**Schedule** (works without Alpha Engine, Partner AI or a broker)
- The hour grid is the default, with the month on the left and the contextual right rail.
- Today's brief has at most four lines, each labelled with how far to trust it and where it came from:
  - market closed or half day;
  - scheduled releases and earnings;
  - when Alpha Engine published the plan, and its reliability label.
- **+ Add** offers Trade plan, Price alert or Reminder. All three can be created, edited (new), monitored, removed and seen afterwards.
- Price alerts fire once on a live price, until the close. Reminders fire once at their time. Both are pushed like any alert and listed in the day list.
- Every block carries separate facets: type, source (suggested, personal, broker), status, and environment (simulated, manual, broker).
- Suggestions are in time order. Past test results never rank them, and the evidence is always visible with a reliability label: Tested · supported, Practice · no proven edge, or Untested.
- Live and News are out of the top bar. A selected trade shows its headlines, and the chart and full news are one click away, each with ← Schedule.

**Practice simulator** (ships switched off; see §2)
- An isolated `PracticeTrade` table, never `TradeFill`, so no real record can see simulated activity.
- Fills: the live trade that crossed the price + 1¢; exits − 1¢. That is Alpha Engine's $0.02 round-trip friction.
- Tested on recorded sessions: target, stop, sell-by, expiry, stale prices, restart, and duplicate events.

**Settings**
- **Trade size** (amounts only) is separate from **Daily plan** (trades a day, hours you trade, your stocks).
- The settings use the desk's own layout and components.

**Portfolio** (the record)
- Open positions and Trade History.
- Trade History restores the plan-adherence scorecard: followed the plan in N of M checked-in trades, with profit or loss when followed and when not.

**Partner**
- Accurate context: simulated trades are marked simulated, and reminders and alerts are listed.
- Its instructions forbid presenting simulated results as real.
- Provider failures, malformed replies and prompt injection are covered by controlled tests. No paid AI is enabled.

## 4. Consolidation pass (this phase)

| Area | Finding | Resolution |
|---|---|---|
| Dead code | An import-graph scan from `main.jsx` found no unreachable modules. CSS for deleted components remained (week strip, budget lock bar, old detail lists, day-plan intro). | Removed. |
| Lost functionality | The weekly review's discipline-vs-outcome scorecard lost its screen. Only the AI path, which is off in production, still reached it. | Restored in Trade History over the same filtered trades. |
| Lost functionality | The archived-drafts restore list was removed. | Accepted: drafts are unscheduled plans the nightly sweep archives. The endpoint stays, so nothing is deleted. |
| Unused V2 endpoints | `/ai/thread` (replaced by `/v2/feed`), `/events/agenda`, `/events/archived`, `/review/weekly` (still used by Partner's weekly-review read), `/execution/*` (SHADOW controls). | Kept. They are harmless and some guard execution, so removing them is deferred to a later cleanup with server-side owners. |
| Scheduling | Reminders and alerts couldn't be changed, only removed. | **Edit** added: a new immutable version, the same validation, owner only, and only while still waiting. |
| Past days | The brief and summary spoke in the present tense ("closes early", "hasn't published… yet"), and an empty past day showed three empty messages. | Past tense throughout; one empty message. |
| First-visit intro | Shown on every empty day. | Shown once per browser. |
| Phone | Reminders and alerts were missing from the day list. | Listed with the trades. |
| Accessibility | The item dialog didn't take focus; on close, focus fell to the skip link. | Focus goes to the first field and back to what opened the dialog. |
| Requests | `/v2/alerts` and `/v2/feed` each loaded twice at startup. | One each (see §5). |
| Research down | — | Verified in the browser with every research call failing: the schedule, reminders and alerts work, and Explore says the research service is unavailable. |
| Logout | — | Verified: zero API requests in the 30 seconds after signing out. |

## 5. Efficiency (measured on the production build, closed market)

Method: a returning user on `vite preview` of the production build against the local API. Steps: first load of `/schedule`, 5 minutes idle (tab visible), 3 minutes hidden, then in-app navigation to Portfolio, Explore, Schedule and Settings. Byte counts are decompressed bodies.

| | #473 (12-25) | This release |
|---|---|---|
| Initial load | 10 requests, 45.6 KB | **8 requests, 46.1 KB** |
| 5 min idle (visible) | 8 requests, 57 KB | **8 requests, 58.3 KB** |
| 3 min hidden tab | 0 | **0** |
| Navigation (Portfolio, Explore, Schedule, Settings) | full page reloads (measured per page) | **4 requests in all:** Portfolio 1 (`/v2/portfolio`), Explore 2 (catalog), back to Schedule **0**, Settings 1 |
| Main JS | 356.8 KB (106.3 KB gz) | 380.4 KB (112.9 KB gz): practice, items, brief, edit |
| CSS | 132.9 KB (34.9 KB gz) | 137.4 KB (35.7 KB gz) |

Worker pacing, compression and database-per-request figures are unchanged from #473 (`RELEASE_HARDENING_PR473.md` §H5). The alert loop now also reloads reminders and alerts each cycle in one bounded query.

## 6. Verification

- App: 271 tests. Server and worker: 2,059 passed, 12 skipped. Lint: 0 errors. Vite production build passes.
- CI on the final SHA: Verified Staging Promotion, Simulation integrity, AI Backend Contracts, Migration history.
- Authorization and isolation: every V2 route sits behind `secured` + `requireVerified` and scopes queries by `request.user.id`. The new item edit is owner-only (tested), as is the simulator setter (tested).
- Simulated vs real: practice lives only in `PracticeTrade`. Manual fills on a practice plan are refused, broker fills never match one, and practice alerts are never pushed, listed or counted. Tested in `practiceReplay.test.js`.
- Browser UAT (1440, 820, 390 px):
  - fresh signup;
  - returning user on today, a future day and past days;
  - add, edit and remove an alert and a reminder (desktop and phone);
  - practice on and off (local, flag on);
  - Partner on every view, with the conversation kept;
  - Settings sections;
  - research service down;
  - logout.

## 7. Known limitations

- **Simulator against a live market:** not yet observed (needs Monday's session). Shipped off in production for that reason.
- **Price alerts and reminders** fire from the same alert loop that runs trade alerts in production. They are verified on recorded sessions, but not yet on a live session.
- **Production smoke test while signed in** needs a real account; the automated post-deploy checks are unauthenticated (§8).
- **Duplicate-submission protection** is in-process; it holds while production runs one API instance.
- **The trading calendar** ends in 2028; extend it before 2029.
- **Email delivery, push keys and Schwab approval** remain external setup.

## 8. Deferred (not this release)

- Removing V1 server routes and tables. They are mounted, and workers, Alpha Engine and Session Desk may depend on them; this needs its own audit with owners.
- Take/skip personalisation: waits for real selection history.
- Today's position within Alpha Engine's 5-day range: waits for the research track's width and benchmark reporting.
- The Alpha Engine research roadmap (AE1–AE6) in `AE_INVENTORY_AND_MORNING_PLAN.md`.

## 9. Deployment record (2026-12-26)

- #474 merged into `feat/v2-cockpit-lift` (`6160f23a`), then #473 merged into main as **`e5819ccd`** (tag `v2.0.0-cockpit-morning-plan`). Merged branches are deleted; the tags in §1 keep their history.
- Verified Staging Promotion run 51924290724 passed every job: build, frontend and backend tests, main gate, fast-forward to staging, and Railway deployment of web, API and worker at that SHA.
- The API log shows `20270114090000_v2_practice_trade` and `20270115090000_v2_trading_hours` applied ("All migrations have been successfully applied"); the next restart reported "No pending migrations to apply".
- Post-deploy checks:
  - Web pages (`/`, `/schedule`, `/login`, `/settings/desk`) return 200 and serve the new bundle.
  - Signed-out V2 reads and writes return 401: `/api/v2/day`, `PUT /api/v2/items/:id`, `POST /api/v2/events/:id/practice`.
  - The public status page reports the API operational and the worker heartbeat fresh.
  - No API or worker errors after the new containers started; the only error lines were the old containers stopping during the switchover.
- `V2_PRACTICE_ENABLED` is not set in production, so the simulator is off.
- Still to do: a signed-in production check by the owner, and Monday's live-session check of alerts, reminders and (after enabling) practice.
