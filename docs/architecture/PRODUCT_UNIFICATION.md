# TradeLoom product unification: canonical decisions

The source of truth for information architecture, vocabulary, routes and cross-feature journeys. Read it before adding a page, a navigation entry or user-facing terminology. Update it in the same MR when a decision changes.

## Principles

- **Boldly simple, mobile-first, single-focus.** Each page answers one question. Single column on phones and no horizontal overflow.
- **Signing in adds, never removes.** Public destinations are identical for guests and members.
- **One name per concept** (see Vocabulary). Internal names may differ, but they never reach the UI.
- **One home per kind of content.** Other pages summarise and link to it; they do not re-render it.
- **No new functionality for its own sake.** Simulation and research safeguards (paper only, risk limits, grading, AE evidence gates) are never loosened by UX work.

## Navigation

| | Bar |
|---|---|
| Guest | Research · Stocks · Analysts · Community · Alpha Engine · Sign in |
| Member | **Portfolio** · Research · Stocks · Analysts · Community · Alpha Engine · account menu |

- The **account menu** (avatar) holds Your profile, Research Partner, Bots, Lists, Account settings, Admin (staff) and Sign out.
- **Research Partner stays in the account menu while partner AI is off.** It moves to the bar only when it is enabled.
- **Below 900px** the bar shows the logo, Sign in or the avatar, and one menu button. The menu lists the destinations.
- The **logo** always goes to `/`, the home page, for guests and members alike.
- **After auth** people land on the safe `next` destination, otherwise `/portfolio` (`app/src/app/authDestination.js`).

The six member destinations are accepted provisionally. Analysts and Community justify themselves only while their purposes stay distinct (below).

## Page purposes

| Page | Route | Answers | Owns |
|---|---|---|---|
| Home | `/` | What is TradeLoom, and what is happening now? | Living overview: latest publications, analyst outlooks, debates, track-record headline. Summaries only. |
| Portfolio | `/portfolio` | What is happening in my account? | Balances, holdings, waiting orders, activity, transactions. |
| Research | `/research` | What have the analysts found? | Every publication, filterable by analyst; Upcoming research; Analyst track record. |
| Stocks | `/assets/:ticker` | Everything about one company | Price, company overview, analyst perspectives, publications about it, entry to AE evidence. |
| Analysts | `/analysts` | Who are the analysts and how do they work? | Personalities, methodologies, outlooks, research histories, the flagship AI bot record. |
| Community | `/profiles` | Who else is here, and what are people sharing? | Members, published Research Partners, strategies, lists, the research network between participants. |
| Alpha Engine | `/alpha-engine` | What evidence supports the conclusions? | Scientific records, methodology, statistical validation, full company research files. |
| Research Partner | `/research-partners` | What am I investigating? | The member's private questions and findings. |

**Analysts vs Community.** Analysts is the *editorial* view: who the eight AI personalities are and how they think. Community is the *participation* view: people, what they publish and how participants connect. An analyst appears in both, as subject (Analysts) and as participant (Community), and their profile `/u/:handle` is the shared home.

**Stocks vs Alpha Engine.** The stock page is the single company overview. AE pages are linked from it as deeper evidence ("Full research file"), never as a competing profile.

## Vocabulary

| UI term | Meaning | Not in UI |
|---|---|---|
| Analyst | One of the eight public AI research personalities | AI Trader, persona, agent |
| Research Partner | A member's private AI research assistant | agent |
| Strategy | A defined method (AI strategy or Rule strategy) | template, rule (as an entity), program |
| Bot | A strategy running automatically on a paper account | program |
| Portfolio | The paper account: cash, holdings, orders, activity | |
| Publication | A published analyst finding | |
| List | A published collection of stocks | |
| Analyst track record | How analysts' graded expectations came out | research accuracy |
| Statistical validation | AE methodology evaluation | |
| Upcoming research | Scheduled publications | research calendar |
| Lab experiment | AE experiment | commissioned |

`app/src/test/unit/productVocabulary.test.js` fails the build when *commissioned, beta initialization, model budget, grade queue* or *program(s)* appear in user-facing strings. Admin screens and `alphaEnginePublic/*` are excluded; the latter is owned by the Alpha Engine maintainer, so raise changes with them.

## Routes and redirects

| Canonical | Old (redirects, keep query and hash) |
|---|---|
| `/analysts` | `/ai-stock-trader` |
| `/profile/bots` | `/profile/programs`, `/bots` |
| `/u/:handle/bots/:slug` | `/u/:handle/programs/:slug` |
| `/research-partners/new` | `/agents/new`, `/my-agents` |
| `/profiles?group=analysts\|members\|strategies\|lists` | `?group=people\|person\|following` → members; `agents\|bots\|rules` → strategies; `/strategies` → `/profiles` |

API paths (`/public/ai-stock-trader`, `programs`, `agents`) are internal contracts and are unchanged.

## Key journeys

1. **Visitor → analyst → account → back.** Profile → Follow → `/auth?next=/u/:handle` → returns to the profile.
2. **Visitor → stock → trade.** `/assets/:t` → Trade → `/auth?next=/trade/:t` → order ticket.
3. **New member.** Portfolio shows balances and one clear next step, without empty tables.
4. **Reader.** Research → publication → evidence → AE record; stock chip → stock page → full research file.
5. **Personal research.** Account menu → Research Partner. Availability is stated first, the question box is central and settings are secondary.

## Release log

| MR | PR | Scope |
|---|---|---|
| 1 | #288 | Auth destination preserved through sign-in, registration, protected routes |
| 2 | #289 | Vocabulary copy pass + vocabulary guard test |
| 3 | #290 | Stable nav, account menu, `/analysts`, Community tabs (Research network · Analysts · Members · Strategies · Lists) |
| 4 | #291 | Route renames (`/profile/bots`, `/u/:h/bots/:slug`, `/research-partners/new`); this document |
| 5 | #293 | Portfolio: sections render only with content; Holdings · Waiting orders · Activity (declined orders, sync events) · Transactions (fills) — each record listed once |
| 6 | #294 | Research Partner: availability stated first (`aiAvailable` on configuration-schema), question desk first, personality/sources folded, views split into primary + More, AI-only options hidden while AI is off |
| 7 | #295 | Analysts = roster (method, outlook, latest work, profile) + "How their work is checked" + flagship AI bot record + personal AI bot; live investigations/debates/track record stay on Home and Research |
| 8 | #296 | Community: participation-first intro, "Publish a list" for members, per-tab empty states that invite contribution (Members → publish your profile, Lists → publish one) |
| 9 | #297 | Stocks is the company overview: "Company overview" section with "Full research file →" to Alpha Engine as deeper evidence; analyst perspectives link to /research?symbol= (Research filters by ticker, combinable with analyst) |
| 10 | #298 | Visual consistency: one page edge (1180px, 20px phone gutter) and one page-title / section-title face (Space Grotesk) across product and research pages; one primary button height (42px); Stocks table keeps Symbol · Name · Last · Change on phones and omits quote columns with no data; Community shows only filters that apply (no disabled controls); Analysts single rule under masthead; AI bot status Q&A styled as ruled rows |
