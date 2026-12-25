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
| W6 Research integrity audit + fixes | F11 F9 | done | (next) |
| W7 Partner audit + mocked AI tests | F12 | todo | |
| W8 Legacy agents inventory | F13 | todo | |
| W9 Quality pass: auth, isolation, responsive, a11y, dead routes | F15 | todo | |
| W10 Full journey UAT (new + returning user), fix what it finds | F14 | todo | |

## Blocked / external

(none yet)

## Optional enhancements (not required for this release)

(filled in as found)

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
