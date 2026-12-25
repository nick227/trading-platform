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
| W5 Paper vs real labelling | F10 | done | (next) |
| W6 Research integrity audit + fixes | F11 F9 | todo | |
| W7 Partner audit + mocked AI tests | F12 | todo | |
| W8 Legacy agents inventory | F13 | todo | |
| W9 Quality pass: auth, isolation, responsive, a11y, dead routes | F15 | todo | |
| W10 Full journey UAT (new + returning user), fix what it finds | F14 | todo | |

## Blocked / external

(none yet)

## Optional enhancements (not required for this release)

(filled in as found)
