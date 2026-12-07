# TradeLoom product unification: canonical decisions

The source of truth for information architecture, vocabulary, routes, cross-feature journeys and the shared visual system. Read it before adding a page, a navigation entry, user-facing terminology or a new layout primitive. Update it in the same MR when a decision changes.

**Status:** the unification release (MRs 1–10, #288–#298) and the visual hierarchy release (VH1–VH9, #301–#310) concluded on 2026-12-06. Everything below describes the experience as implemented and deployed.

## Principles

- **Boldly simple, mobile-first, single-focus.** Each page answers one question. Single column on phones and no horizontal overflow.
- **Signing in adds, never removes.** Public destinations are identical for guests and members.
- **One name per concept** (see Vocabulary). Internal names may differ, but they never reach the UI.
- **One home per kind of content.** Other pages summarise and link to it; they do not re-render it.
- **No new functionality for its own sake.** Simulation and research safeguards (paper only, risk limits, grading, AE evidence gates) are never loosened by UX work.

## Navigation

| | Bar |
|---|---|
| Guest | Stocks · Analysts · Community · Alpha Engine · Sign in |
| Member | **Dashboard** · **Portfolio** · Stocks · Analysts · Community · Alpha Engine · account menu |

- The **account menu** (avatar) holds Your profile, Research Partner, Bots, Lists, Account settings, Admin (staff) and Sign out.
- **Research Partner stays in the account menu while partner AI is off.** It moves to the bar only when it is enabled.
- **Below 900px** the bar shows the logo, Sign in or the avatar, and one menu button. The menu lists the destinations.
- The **logo** always goes to `/`, the public front page, for guests and members alike.
- **After auth** people land on the safe `next` destination, otherwise `/dashboard` (`app/src/app/authDestination.js`).

The six member destinations are accepted provisionally. Analysts and Community justify themselves only while their purposes stay distinct (below).

## Page purposes

| Page | Route | Answers | Owns |
|---|---|---|---|
| Home | `/` | What is TradeLoom? | Guest front page: what the product is and what it can do. No signed-in workspace. |
| Dashboard | `/dashboard` | What is today's plan, and what changed? | Morning note, day helper, and one lower card: the paper book before and during the session, the evening wrap after. `/session-desk` redirects here. It does not write the portfolio, a bot, or research. |
| Portfolio | `/portfolio` | What do I own? | Balances, holdings, waiting orders, activity, transactions, and one line back to Dashboard. |
| Research | `/research` | What have the analysts found? | Every publication, filterable by analyst (`?analyst=`) and stock (`?symbol=`), combinable; Upcoming research; Analyst track record. |
| Stocks | `/assets/:ticker` | Everything about one company | Price, company overview, analyst perspectives, publications about it, entry to AE evidence. |
| Analysts | `/analysts` | Who are the analysts and how do they work? | Roster (personality, method, standing outlook, latest work, link to each profile and its research history), how their work is checked, one line linking the flagship AI bot's record (`/analysts/paper-trading`, its own page since VH5), the personal AI bot entry. Live investigations, debates and the track record stay on Home and Research. |
| Community | `/profiles` | Who else is here, and what are people sharing? | Tabs: Research network · Analysts · Members (incl. published Research Partners) · Strategies · Lists. Members can publish a list from the header; empty tabs say how to contribute. |
| Alpha Engine | `/alpha-engine` | What evidence supports the conclusions? | Scientific records, methodology, statistical validation, full company research files (each links back to its stock page). |
| Research Partner | `/research-partners` | What am I investigating? | The member's private questions and findings. |
| Session desk | `/session-desk` | What is this session's plan, and is new risk still open? | Redirects to Dashboard. The engines, gates, and stand-down stay there. |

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
| Dashboard | The signed-in daily home: morning note, day helper, paper book, evening wrap | charting terminal, bot, session desk |
| Playbook | One desk setup rule locked for the session | strategy, bot |
| Value area | VAH, POC, and VAL for the locked session | fair value, undervalued, recommendation |

`app/src/test/unit/productVocabulary.test.js` fails the build when *commissioned, beta initialization, model budget, grade queue* or *program(s)* appear in user-facing strings. Only admin screens are excluded (they keep raw diagnostics). `alphaEnginePublic/*` is covered too but owned by the Alpha Engine maintainer: raise copy changes there with them rather than editing it.

## Routes and redirects

| Canonical | Old (redirects, keep query and hash) |
|---|---|
| `/analysts` | `/ai-stock-trader` |
| `/profile/bots` | `/profile/programs`, `/bots` |
| `/u/:handle/bots/:slug` | `/u/:handle/programs/:slug` |
| `/research-partners/new` | `/agents/new`, `/my-agents` |
| `/profiles?group=analysts\|members\|strategies\|lists` | `?group=people\|person\|following` → members; `agents\|bots\|rules` → strategies; `/strategies` → `/profiles` |

API paths (`/public/ai-stock-trader`, `programs`, `agents`) are internal contracts and are unchanged.

## Visual system

**Direction (approved 2026-12-06):** a premium scientific financial publication built with the precision of Linear. The goal is exceptional information digestibility: one dominant subject per view, strong hierarchy, generous whitespace, open layouts with subtle dividers instead of repeated cards, and secondary detail behind progressive disclosure. Never shrink content to fit more on screen; remove competing information instead.

| Area | Reference |
|---|---|
| Whole application | Linear: interface precision |
| Home | Financial Times: editorial hierarchy |
| Analysts | Substack: personality recognition |
| Publications | Medium readability; Our World in Data evidence presentation |
| Stocks | Apple Stocks: mobile information hierarchy |
| Portfolio | Stripe: numerical presentation |
| Community | A layout suited to each content type |

Keep the violet accent for actions; use semantic colour (gain, loss, correction) only where it carries meaning. Antigravity owns presentation inside `alphaEnginePublic/*`. This document governs the shared design system and the rest of the application.

**Type scale** (`--tl-fs-*` in product.css). These are the only font sizes; the `visual-density` e2e contract fails on anything else.

| Token | Size | Use |
|---|---|---|
| `title` | 30→44px | L1: page title or lead story (one per view) |
| `lead` | 24→28px | Lead teaser headline, display-m |
| `section` | 22px | L2: section headings, decks |
| `read` | 18px | L3: item headings; reading body (serif) |
| `ui` | 15px | Interface text, tables, buttons |
| `input` | 16px | Form fields (keeps phones from zooming) |
| `meta` | 13px | Labels, captions, metadata. Never a heading. |
| `figure` | 40→64px | The view's one dominant number (price, account value, headline metric) |

A heading is never smaller than the text it introduces. Paragraphs keep a 68ch reading measure (about 75 characters). AI-written prose passes through `plainText()` (`app/src/ui/plainText.js`, applied in `api/client.js` to research and profile endpoints): `risk_off` becomes "risk-off" and long decimals are rounded. Single-token codes are never changed.

Shared by product (`tl-*`) and research (`rk-*`) pages. Change the token, never one page.

| Element | Rule | Where |
|---|---|---|
| Page edge | Max width 1180px; gutter `clamp(20px, 4vw, 40px)`, 20px on phones. Every page starts content on the same left edge. | `--tl-width`, `--tl-gutter` (product.css) = `--rk-page`, `--rk-gutter` (research.css) |
| Page title | Space Grotesk 500, `--tl-fs-title` | `.tl-title`, classless page `h1`, `.rk-display-l`, `.rk-display-xl` |
| Section title | Space Grotesk 500, `--tl-fs-section` | `.tl-section-title`, `.rk-section-head h2`, `.rk-article__block > h2` |
| Radius | Controls 7px, cards 10px, small 6px; no shadows on resting content | `--tl-control-radius`, `--tl-card-radius`, `--tl-radius-*` |
| Body / reading | Inter for UI; Source Serif for reading text (decks, publications) | |
| Buttons | Primary 42px / 14px; small 34px / 13px. One primary action per view. | `--tl-control-height(-sm)`, `.tl-btn`, `.rk-btn--primary` |
| Navigation | Destinations collapse into one menu below 900px | `Nav.jsx`, `AccountMenu.jsx` |

Content rules:
- **Render only what has content.** Sections, table columns and filters with nothing to show are omitted, not shown empty or disabled.
- **Empty states say what belongs there and the next step**, in one sentence (e.g. Community Members: "Publish yours").
- **Phones get the essential columns.** Wide tables hide secondary columns (`.is-wide`) instead of scrolling or squeezing.
- **No horizontal overflow** at 320–1440px. The `visual-contracts` CI e2e set (including `public-home.spec.js`) enforces geometry, and `visual-density.spec.js` enforces the type scale, heading order, reading measure and plain language.

## Key journeys

1. **Visitor → analyst → account → back.** Profile → Follow → `/auth?next=/u/:handle` → returns to the profile.
2. **Visitor → stock → trade.** `/assets/:t` → Trade → `/auth?next=/trade/:t` → order ticket.
3. **New member.** Portfolio shows balances and one clear next step, without empty tables.
4. **Reader.** Research → publication → evidence → AE record; stock chip → stock page → full research file → back to the stock page.
5. **Company.** Stock page → analyst perspectives → "All publications about {T}" (`/research?symbol=T`) → publication.
6. **Personal research.** Account menu → Research Partner. Availability is stated first, the question box is central and settings are secondary.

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

## Open questions for hands-on evaluation

These are subjects to evaluate in use, not development assignments. Record conclusions here before acting on them.

| Subject | What to evaluate |
|---|---|
| Navigation density | Whether six primary destinations are justified |
| Analysts vs Community | Whether their purposes are sufficiently distinct in practice |
| Mobile navigation | Whether putting every destination behind one menu below 900px reduces discoverability |
| Home | Whether the product's purpose is immediately understandable |
| Research Partner | Whether the paused AI makes the experience frustrating despite the availability notice |
| Research discovery | Whether publications and their supporting evidence are easy to navigate |
| Visual quality | Whether the standardized geometry reads as an attractive, cohesive application |

## Visual hierarchy release log

Plan: subtraction and emphasis (VH1–VH9). Each MR captures before-and-after screenshots at 375 and 1280 px and is judged by eye as well as by the contracts.

| MR | PR | Scope |
|---|---|---|
| VH1 | #301 | Type scale (35 ad-hoc sizes → 8 tokens; 8–12 sizes per page → 3–8), headings never smaller than their text, 68ch measure, `plainText()` for AI prose, radius 7/10px, no resting shadows, stock price as the dominant figure, `visual-density` contract |
| VH2 | #302 | Publication as one reading column (Medium): sidebar removed, author card, correction record, Share and disclaimer move to an end footer; conclusion first, correction directly after it (retraction still leads); related research at item size so it never outranks the article |
| VH3 | #303 | Home (FT): one concise product statement with a single sign-up action above the lead story; the lead story is the dominant subject and its conclusion is never cut; analysts as an identity strip (method, standing posture) instead of eight clamped paragraphs; section intros removed; one Alpha Engine item treatment; closing sign-up band removed. Desktop 3136→2567px, phone 5164→4150px |
| VH4 | #304 | Analyst profile (Substack): Follow is the one header action; Sync moves to "Trading the research" beside the portfolio it mirrors; the portfolio, activity and bots open on request (one line + disclosure); "How the thinking changed" collapses behind a ruled disclosure (it repeated the theses and debate above); empty aside blocks omitted. Evelyn 1280: 3652→2522px; phone 6.3→4.6 screens |
| VH5 | #305 | Analysts page: one drawn portrait system for all eight analysts (`ui/research/portraits.jsx`: the same cream instrument on a dark ground, lit in the analyst's hue, silhouette by method), used everywhere avatars appear; the embedded flagship-bot dashboard moved intact to `/analysts/paper-trading`, so Analysts keeps one line and a link; roster cards carry identity and method, and the selected outlook shows once; on phones the selection scrolls to its panel. Desktop 3803→1934px |
| VH6 | #306 | Numbers (Stripe) and settings (Vercel): shared sortable tables lose the box and header fill (one hairline per row, muted header labels, tabular figures, sort glyph only on the sorted column or hover, right-aligned labels meet their figures, rows 82→~56px); holding symbols in ink; phone transactions use short dates and fit; Account is ruled settings rows (identity + Sign out, one link list, unboxed password form, labelled portfolio list). Strategy detail unchanged (already restrained) |
| VH6b | #307 | Stocks on a phone (Apple Stocks): identity stacks — symbol line, name, price, then one full-width Trade (the kicker no longer wraps beside the button); the price chart stands unboxed; volume reads 296.1M, not 296,129,930. Analyst marks are their portraits at every size (bylines, agendas, perspectives), so one face per analyst across the product |
| VH7 | #308 | Community layouts by content type: Analysts is a roster (portrait, method, open research, latest evaluation — no capital or fill columns); Lists read as a list (name, author, symbols, proposed total); Strategies stay a comparison table without the activity column; Members keep the full comparison table. Tables lose the box and header fill (as VH6); on a phone the roster stacks the time under the identity |
| VH8 | #309 | Chart standard (OWID/FRED): every research chart names its source under the plot (Alpha Engine daily closes / calibrated range, SEC filings via Alpha Engine, Alpha Engine studies as cited); axis, end and note labels carry a paper halo so the series never strikes through them. The existing standard is kept: one series in the analyst’s hue, neutral context, plain caption, accessible summary, numbers on request |
| VH9 | #310 | Linear precision: motion capped at 150 ms (duration tokens 200/320→150 ms; chevrons, sheets, network fades), a global reduced-motion rule; border audit — the analyst’s trading disclosure is ruled rather than boxed, bot links styled instead of raw browser blue; existing focus-visible treatments kept |
| AE | #310 | Recommendations for the Alpha Engine maintainer recorded in `docs/architecture/ALPHA_ENGINE_PRESENTATION_NOTES.md` (one conclusion in the lede, prose dates and money, neutral percentile bars, "SEC filings", disclosures, type tokens, chart source line); no Alpha Engine code changed |
