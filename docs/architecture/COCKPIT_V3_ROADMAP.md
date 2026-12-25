# Cockpit v3 roadmap (follows PR #473)

Living document. Updated at the end of every workstream. Status: `todo` · `doing` · `done` · `blocked`.

Product: a day-trading planning and research cockpit backed by traceable market analysis, with a paper
environment for testing. Rules: one task per screen, plain words, no sample or fabricated data, no
unexplained numbers, no limits on manual planning.

Base: `feat/v2-cockpit-lift` (PR #473, CI green). This lift continues on the same branch.

## Findings (review of 2026-12-25)

Checked by screenshotting every route as a returning user and tracing the code.

| # | Area | Finding | Severity |
|---|---|---|---|
| F1 | Settings | All settings pages use the light public-site layout (`cadencedesk.` header, Terms footer), not the dark desk. Looks like a different website. | high |
| F2 | Settings | "After a step-back" alert, "SHADOW execution", "Missing-stop alerts", "Feed health" card and "Coming later" disclosure are leftovers of hard limits and developer diagnostics. | high |
| F3 | Settings | Ask AI usage appears on Account and Billing; drafts archive and calendar-dots options sit under "Desk" next to Your stocks. Redundant / misplaced. | medium |
| F4 | Portfolio | Selecting a trade opens the old DetailsPanel → DecisionSheet with candle chart, rules text and Review block: the exact noise removed from Schedule. | high |
| F5 | Live | "Show illustrative path" draws an invented price path. Fabricated market shape. | high |
| F6 | Live | Context strip shows raw model labels ("Risk_off · Calm VI", "n=61 · risk_off"). Unexplained numbers. | medium |
| F7 | Polling | `/v2/ideas/tray` is polled every 60 s for a tray nobody sees any more. `/v2/ai/usage` is polled every 60 s by Partner and News even when AI is off. | medium |
| F8 | Dead code | DetailsPanel, IdeasPanel, DecisionSheet, TradeSection, Review, tray.js, budgetCopy.js, watchlistCopy.js, gamePlan.js, LockRiskEventsFeed only serve retired flows (after F4). | medium |
| F9 | Explore | Error text names internals: "The local Research API is unreachable … proxy mode". | medium |
| F10 | Simulation | Nothing on the desk says whether a recorded trade or connected account is paper or real money. | high |
| F11 | Research | Need proof that lineage, conditional entries, history-vs-forecast wording, stale/missing data and holidays are right everywhere a setup is shown (grid, list, Trade screen, Live, Partner). | high |
| F12 | Partner | Needs an audit: what it claims, what it reads, failure paths, AI on/off behaviour with a mocked model. | medium |
| F13 | Agents | Legacy rule-based and AI agents: inventory and reuse decision not written down. | medium |
| F14 | Onboarding | Re-test new-user path end to end after the settings redesign (Schwab return, CSV, search). | medium |
| F15 | Quality | Auth/isolation of the new endpoints (`/v2/symbols/search`, `riskCents`), responsive layout of Schedule + Trade screen, keyboard access. | medium |

## Workstreams

| WS | Fixes | Status | Commit |
|---|---|---|---|
| W1 Settings in the desk shell: dark layout, desk top bar, shared form styles; consolidate and remove obsolete controls | F1 F2 F3 | done | `fb84c1b2` |
| W2 Portfolio trade detail uses the Trade screen; remove DecisionSheet stack | F4 F8 | done | `6e02b159` |
| W3 Live: remove illustrative path, plain context strip; Day review replaces Start Day / Close Out rituals | F5 F6 F8 | done | `4e8af69e` |
| W4 Polling and dead requests | F7 | done | `1f6d8410` |
| W5 Paper vs real labelling | F10 | done | `724f3f2d` |
| W6 Research integrity audit + fixes | F11 F9 | done | `9c384825` |
| W7 Partner audit + mocked AI tests | F12 | done | `75fd575a` |
| W8 Legacy agents inventory ([LEGACY_AGENTS_INVENTORY.md](LEGACY_AGENTS_INVENTORY.md)) | F13 | done | `43084e64` |
| W9 Quality pass: auth, isolation, responsive, a11y, dead routes | F15 | done | `b270df20` |
| W10 Full journey UAT (new + returning user), fix what it finds | F14 | done | `f061ef6f` `e32b1cd1` `b1af54a8` |

## Blocked / external

| Item | Why blocked | What unblocks it |
|---|---|---|
| Full buy → sell → check-in walk-through in a browser on real data | Today is a market holiday and the next session (Mon 12-28) is in the future, so fills can't be recorded yet. Covered by automated tests (CalendarApp "records the buy and the sale…", fills integration tests). | UAT during Monday's session. |
| Partner AI answers in a browser | Production AI stays off by instruction; no paid API calls were made. Mocked-model tests cover replies, refusals and failure. | Owner decision to set `V2_AI_ENABLED` and a budget. |
| Schwab real-money read sync | Schwab commercial sign-in not approved; the desk says "Not available yet". | Schwab app approval + env. |
| Push alerts | VAPID keys not set; the section is hidden until it is. | Set push env. |
| Invite / password emails | Email env unset (since 12-22). | Email provider env. |
| Explore studies locally | Research worker is not running locally; the page says so once. | Run the research service. |

## Optional enhancements (not required for this release)

- Agents as simulation-only plan generators (design in [LEGACY_AGENTS_INVENTORY.md](LEGACY_AGENTS_INVENTORY.md)).
- Delete the legacy persona / bot-engine code once a v2 agent exists (one execution path).
- Move the watchlist history helpers out of `ideaLabService.js` into a `symbolHistory.js` (naming only).
- Phone top bar takes three rows; a compact menu would save space.
- Partner "Review my week" is an AI prompt; a written weekly summary could exist with AI off.

## W10 journey UAT (2026-12-25)

Driven with Playwright against the local stack (API :3001, Vite :5173, real 12-28 plan), desktop 1440 and phone 390. A fresh account was created each run.

| Step | Result |
|---|---|
| Sign up → Risk style → Your stocks (search COIN, PLTR; junk ticker refused) → Welcome → Start now | Works; one button on Welcome. |
| First cockpit | Real Mon 12-28 suggestions on the grid and in the list; "market closed, showing Mon" note; no sample data. |
| Suggestion → Trade screen → Add to schedule | Works; toast with Undo; status reads Scheduled. |
| Not today | Asks why (News / Choppy market / Too late / Other). |
| Suggested count | **Fixed:** scheduling used to refill suggestions past "3 a day"; now counts scheduled trades. |
| Terms | **Fixed:** Trade screen said "Waiting to buy" while the list said "Scheduled"; Live strip said Watching / In trade. Now Scheduled / Waiting to buy / Holding everywhere. |
| List rows | **Fixed:** scheduled rows now say what they wait for ("Scheduled · Above $683.50"); other setups are no longer tagged "Suggested". |
| Live | **Fixed:** plan strip had Watch / Pause / I bought / I sold duplicating the Trade screen → one "Open trade"; context strip showed "—" cells and cut-off text → only facts it has. |
| Phone | **Fixed:** grid lanes unreadable → list first; opened Trade screen was below the list and clipped → first and full height. |
| Portfolio, Settings (Risk style, Your stocks, Alerts, Account, Broker, Billing) | Same dark shell. **Fixed:** Billing showed an AI spend meter while AI is off; Alerts showed an empty "Push" section. |
| News | **Fixed:** "the usual $1 PM $CT statement" (JSX template bug) → "1:00 PM CT". |
| Explore | **Fixed:** offline message shown three times → once. |


## W6 research integrity audit (2026-12-25)

| Check | Result |
|---|---|
| Every setup has lineage | Trade screen "Why this trade": the idea, where each number comes from, past tests, source (plan id + publish time). A setup with no test data now says "No test results for this setup yet." instead of omitting the line. |
| Conditionals stay conditional | Cards: "Above $X" / "Above first 5-min high" / "Back above avg price". Plan steps: If / Then / Otherwise. A Morning Breakout scheduled before 8:35 shows no price and no Copy order; once the range is measured, the measured prices appear (fixed: the Trade screen used to ignore `resolved` levels for scheduled trades). |
| Unknown prices never shown as known | No price is printed before it exists. The Holding screen used to print the last feed price as "Now" even when stale; it now says "No live price (last $X)" unless the feed is live or delayed, and labels delayed prices. |
| History vs forecast | Past tests are written in the conditional ("would have triggered … would have made") and end "This is history, not a forecast." Live context: "$X – $Y (forecast)" and "Past: rose in N% of M similar weeks"; tooltip states the forecast's measured coverage. |
| Reproducible statistics | All numbers come from the published SetupPrediction evidence (`backtest.n`, `stock_days`, `goal_rate`, `avg_r`) times the user's risk; nothing is computed client-side beyond that multiplication. |
| Target wording | Was hard-coded "twice what you risked"; now follows the published reward multiple. |
| Missing / stale / unavailable | Missing plan: "Today's suggestions appear before the market opens." (was a hard-coded "8:00 AM CT", wrong for other zones). Research offline: "Research is offline right now. Finished studies are still readable." (was "Research API unreachable … proxy mode"). |
| Calendars, holidays, time zones | `nextTradingDay` skipped weekends only — on Dec 31 the desk would have opened New Year's Day. Now uses the XNYS calendar shared with the server (2020–2028). Times render in the user's chosen zone. |
| Hard limits | The dead `canEnter` call and its "Done for today" / "Step back after a loss" messages were removed from manual watching (canEnter already always allowed). Automation keeps its own guard in `execution/gates.js`. |
| Jargon | "get-out" → "stop", "goal" → "target" in server messages users see. |

## W7 Partner audit (2026-12-25)

**Architecture.** `PartnerPanel` reads `/v2/feed` (60 s, paused in hidden tabs) and `/v2/ai/usage` (once while AI is off, 60 s while on). Issue cards and common questions are written templates (`deskTemplates.js`); they cost nothing and work with AI off. AI turns go `POST /v2/ai/turn` → `service.js` → `governor.js` (off switch `V2_AI_ENABLED`, monthly app and per-user budgets) → `desk.js` (server-chosen reads → model with strict JSON → at most one extra read round → number grounding → stance rule → proposal checks). The raw model output is stored beside the reply for evals.

**Honesty checks already in place.** Every statement carries a source (measured / user / opinion); any number not found in the reads or the user's own words is removed and the reply says so; opinions are marked "not backtested"; the model is told every setup has no proven edge and that ranges are history, not direction.

**Fixed in W7.**
- The system prompt and the desk brief read still described hard limits (daily loss limit, trades left, locked) and the deleted Decision Sheet. Now: no limits, "never tell the user they are out of trades or locked", edit prices on the Trade screen.
- Proposal checks refused changes with "no trades are left today"; removed. The close-out check used a hard-coded 2:55 PM; now uses the day's sell-by time (early closes).
- Case-against cautions "No trades left", "loss budget left", "last trade" replaced by one calm note when a trade goes past the risk style's suggested count.
- End-of-day card: dropped the "Daily limit" row and the second (AI) button; one button, "Review the day".
- User-visible "Ask AI" errors renamed to Partner in plain sentences.
- New mocked test: a failed AI turn shows the server's message and keeps the typed question.

**Not changed.** Production AI stays off (`V2_AI_ENABLED` unset). No live model calls were made; all AI tests use injected mock models.

## W9 quality pass (2026-12-25)

- **Auth / isolation.** All 62 `/api/v2` handlers sit behind `secured` + `requireVerified`; every handler that reads or writes user data passes `userId(request)`. Unscoped handlers are shared market data only (symbols, chart, backdrop, market context).
- **Leak fixed.** `/v2/ai/usage` returned the app-wide AI spend and budget to every user; it now returns only `enabled` and `model`. The AI turn response no longer carries it either.
- **Dead code removed.** Idea Lab tray: `GET /v2/ideas/tray`, `POST /v2/ideas/tray/:cardId/promote`, `loadTray` / `promoteCard` / `trayContext`, the client `promote` action, the `idea_card` drop branch and the `card` kind in the Your own trade form. Nothing produced those payloads since W2. The pure `ideaLab.js` stays because the watchlist backfill counts history sessions with it. Disabled order-routing radios removed from the form (W5). Reachability check: every app module is reachable from `main.jsx`.
- **Responsive.** Grid cards show the stock on line one and the condition on line two, so four lanes stay readable. On phones the Today list (or the open Trade screen) comes before the hour grid.
- **A11y.** Every grid card has a full accessible name (stock · condition · time · state). Partner input placeholder shortened so it is not cut off.
- **Polling / background.** See W4. Worker loops: heartbeat 5 s (feeds production health checks; one upsert), stream allocation 30 s (one demand query), draft sweep once per session. Broker sync and SHADOW execution are gated by env flags. Nothing new was added.
