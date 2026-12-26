# What Alpha Engine knows, and the Morning Plan it can support

2026-12-26. Written before building the Morning Plan milestone, at the owner's request.

Sources:
- Alpha Engine `main` at `588680c`: `app/contracts/outputs.py` and `app/research/findings_data/*.json`.
- `app/daytrade/*` and the 12-21 setup study.
- The 11-29 predictive assessment.

**Product hierarchy (owner decision, 12-26):** the schedule is the product, Alpha Engine is the intelligence, Partner is the assistant, and Portfolio is the record. Every decision below follows from it.

**Architecture principle (owner, 12-26): one persistent workspace.** CadenceDesk is a single workspace with interchangeable centre views, not a set of pages. The top bar, the month calendar, the day summary, the right rail (same place and width, contextual content), Partner (one instance, floating launcher, conversation kept) and the selected day stay put on every view, Settings included. Each route supplies only its centre content and contextual detail; no page owns its surrounding layout. Rails collapse only when the user asks (for example to give Explore room). Implemented in one layout route (`App.jsx`) mounting `CalendarApp`, with Settings arriving through `<Outlet />`.

**Owner corrections (12-26, second round), which override anything below that disagrees:**
- Keep the **persistent month calendar** in the left rail.
- The **hourly schedule stays the default** centre. An agenda is an optional alternative, mainly for phones.
- Keep the contextual **right rail** for the selected item. With nothing selected it is **Daily planning**.
- Partner becomes a slide-over. Live and News navigation go away once their useful parts live in the schedule.
- Personal items work without Alpha Engine. Alpha Engine enriches the schedule; it is not a prerequisite.
- Do not turn the cockpit into a research dashboard or a generic agenda app. No new dashboards, permanent controls or terminology.
- **Alpha Engine qualifications:**
  - Multi-day volatility findings are not validated intraday findings and must not be labelled as if they were.
  - The 5-day range's 79% coverage means something only next to the band's width, its intended 80% coverage and a benchmark (for example a plain trailing-volatility band).
  - The research track must establish both distinctions, but it does not block the scheduling work.

---

## Part A — Alpha Engine inventory

### A1. What it holds (inputs)

| Data | Coverage | Notes |
|---|---|---|
| Daily price bars | The core universe (10 tickers plus ETFs), years of history | The base for ranges, base rates and regime |
| 1-minute intraday bars (SIP) | 10 tickers, about 13 months, **regular session only** | No pre-market data |
| Earnings dates (FMP) | 10 tickers, 3 days back to 90 days ahead | Time of day is often missing |
| Macro series (ALFRED, vintaged) | 12 series: VIX, rates, credit spreads, claims, unemployment, … with release lags | Point-in-time |
| VIX and VIX3M bars | Daily | Used by grading and term-structure checks |
| Fundamentals and filings | 120 companies, 11 sectors | Multi-week research |
| Macro analog states | 926 historical states (2005–2023, before the hold-out) | "Days like this one" archive |
| Research warehouse (Explore) | 189 datasets, 6.07M observations: GDELT, EIA, BTS, NOAA, USGS, USAspending, … | Runs on the owner's machine (`research-desk-worker`). **Explore is offline whenever that machine is off.** |

### A2. What it produces

| Output | Horizon | Evidence | Where the user sees it today |
|---|---|---|---|
| **Daily Setups** (`daytrade_dayplan`): opening-range break, back above previous-day high, back above day-average price, on SPY, QQQ and NVDA | Intraday, conditional | **No backtest edge** (12-21 study: −0.01 R, −0.04 R and +0.01 R a trade after costs). Fixed practice menu, not selected by past results. | Schedule suggestions |
| Setup outcomes (forward record) | Intraday | A few weeks so far; too few to judge | "Why this trade" |
| **5-day price range** (80% band) | 5 sessions | **The only validated forecast**: about 79% of closes land inside, calibrated out of sample | Live strip only |
| Base rates ("rose in 53% of similar weeks") | 1, 5 and 21 days | Historical frequency, not a forecast; at least 30 episodes | Live strip only |
| Market regime | Daily | Descriptive: SPY above or below its 200-day average. Not predictive. | Partner and Live only |
| Earnings calendar | Reference | Fact | News and Live |
| **Discoveries** (42 tested) | **5 and 21 days only** | **11 supported**, all about *volatility size and correlation*, none about direction. For example: "SPY's 5-day moves are larger when VIX > 25" and "an inverted VIX/VIX3M term structure precedes larger SPY moves." | Old /alpha-engine pages |
| Macro regime contrasts (52 tested) | 21–63 days | 1 supported (WTI after monetary-policy regimes), 2 tentative | Old pages |
| Directional hypotheses (16 pre-registered, survivorship-free panel) | 5–21 days | **0 supported.** No model beats "always up" or zero out of sample. | — |
| Investigations (9), syntheses (7), contradictions (7), lab experiments (45) | Multi-week | Research narrative with verdicts | Old pages, Partner evidence |
| Legacy rankings, recommendations, consensus, ML predictions | — | Retired; no evidence of skill | Nothing (correct) |

### A3. What it does not know (the gaps that matter for a day trader)

1. **No intraday edge.** None of the setups beats random entry after costs.
2. **No forecast of today's range.** The validated range is 5-day; a day trader needs "how far might SPY move today?"
3. **No pre-market data**: no gap, pre-market volume or relative volume.
4. **No catalyst understanding.** News is Alpaca headlines, unscored. GDELT is country-level counts only.
5. **A small intraday universe**: 10 tickers of 1-minute history.
6. **No direction.** Every attempt to predict up or down has failed out of sample.

### A4. Honest, usable intelligence for the morning plan today

| Kind | Example on the schedule | Reliability label |
|---|---|---|
| Event calendar | "CPI at 7:30 CT", "NVDA reports Thursday" | **Fact** |
| Measured levels | "Thursday's high $683.49", "first 5-minute high (known 8:35)" | **Measured** |
| Volatility context (a supported finding) | "VIX is above 25. Historically SPY's moves over the next 5 days are larger (5-day study)." | **Tested over days, not intraday** |
| Where price sits in its 5-day range | "SPY opens near the top of its expected 5-day range" | **Forecast · 5-day** (no coverage % shown until width and a benchmark are reported beside it) |
| Regime | "SPY is above its 200-day average" | **Descriptive** |
| Daily Setups | "If SPY trades above $683.50…" | **Practice · no proven edge** |

The volatility findings are the most useful item here and are unused today. Bigger expected moves mean wider opening ranges, wider stops and fewer shares for the same amount at risk. That is relevant to every setup on the day, and it is supported evidence. It needs a daily VIX and VIX3M read, which Alpha Engine already has.

### A5. Relevance is not reliability

- **Relevance** answers "does this match the user?": their stocks, hours and choices.
- **Reliability** answers "how strong is the evidence?": the labels above.

Personalization may change order and visibility. It never changes a reliability label, and never makes a weak item look stronger. Each item carries its reliability label wherever it appears.

### A6. What counts as a validated finding

30 observations is a floor, not proof. Before Alpha Engine may label a finding **validated**, it must pass all of these:

1. **Pre-registration:** the rule, universe, period and metric are fixed before testing.
2. **A benchmark:** beat random entry at the same times, or buy-and-hold for the window, *after* realistic costs (2¢ a share plus slippage at the fill).
3. **Out of sample:** a held-out period untouched during design, tested once.
4. **Uncertainty:** a confidence interval on average R (or the hit rate) that excludes the benchmark.
5. **Multiple testing:** Holm or BH correction across everything tried in the family.
6. **Independence:** enough distinct sessions; overlapping windows are not counted twice.
7. **Forward confirmation:** a live forward record consistent with the out-of-sample result before it can drive an automatic action.

Until then, Alpha Engine scenarios appear as **Practice · untested** or **Tested · not supported**, never as recommendations backed by an edge.

### A7. Alpha Engine Intelligence initiative (runs in parallel with the Morning Plan)

Ranked by value to the schedule:

| # | Work | Why |
|---|---|---|
| AE1 | **Today's expected range** for each schedule stock: a calibrated intraday band, built and graded like the 5-day range | It gives every setup a sense of scale, and it is measurable daily (one observation per stock per day, so it validates in weeks) |
| AE2 | **Daily volatility context feed**: VIX level and VIX/VIX3M term structure, mapped to the supported findings | Supported evidence that is unused today; cheap |
| AE3 | **Pre-market context**: gap and pre-market volume at 8:15 CT | Basic context every day trader expects |
| AE4 | **Scenario discovery pipeline**: Alpha Engine proposes new intraday conditional scenarios and runs them through A6. Only survivors become **Suggested · validated**. | The owner's long-term goal: Alpha Engine generates scenarios, not just commentary. The gate keeps it honest. |
| AE5 | **Catalyst tagging of news** (earnings, guidance, downgrade, macro) for schedule stocks | Turns a generic feed into schedule events |
| AE6 | **Widen the intraday universe** beyond 10 tickers | Needed for the user's own stocks |

**Architectural note (owner, 12-26):** "Alpha Engine findings never create trades" is withdrawn as a permanent rule. The rule becomes: **anything Alpha Engine proposes carries its reliability label, and nothing is labelled validated until it passes A6.**

---

## Part B — The Morning Plan (schedule at the centre)

### B1. What a user wants at 8:15 CT

1. What's happening in the market today, in three lines.
2. What the desk suggests, at what times, and why.
3. What the desk is already watching for them.
4. What to do next, and when.

The six comprehension questions map to fixed places on the page:

| Question | Answered by |
|---|---|
| What does CadenceDesk do for me? | The day header's first line. For a new user: "We plan your trading day and watch the market for you." Shown only until the user schedules their first trade. |
| What did the system find today? | **Today's brief** at the top of the schedule. Each line carries its reliability label. |
| Why these stocks? | Each suggestion's one-line reason with its label, e.g. "Practice menu · no proven edge" or "Your stock · earnings Thursday" |
| Is anything being monitored? | The **status line** in the day header: "Watching 2 · Practicing 1 · Market opens in 1 h 12 m". The status chip on each item shows the live distance to its trigger. |
| What happens if I add this? | The action names its result: **Watch**, then "We'll alert you when SPY trades above $683.50"; **Practice**, then "The simulator buys at the trigger and follows the plan". |
| What do I do next? | The status line always ends with the next moment, e.g. "Next: SPY window opens 8:35" |

### B2. Statuses (owner decision: five, no formal levels)

| Status | Meaning | How it's reached |
|---|---|---|
| **Suggested** | The system identified a scenario | The plan arrives |
| **Watching** | The system monitors the conditions and alerts you | **Watch** |
| **Practicing** | The simulator evaluates the plan automatically | **Practice** (watching is included) |
| **Completed** | The outcome is available: simulated, recorded by you, or from your broker | Trigger, then exit |
| **Expired** | The conditions were never met | Window ends |

- "I bought" / "I sold" remain for trades the user places at their own broker. Those trades are recorded, not practiced.
- Personal items (the user's own trades) use the same statuses.

**Practice simulator (approved, isolated):**
- **Separate ledger:** simulated fills live in their own ledger, never mixed with broker or recorded trades, and are always labelled **Simulated**.
- **Fill assumptions:**
  - the buy fills at the first trade at or past the trigger (the price is not rounded in the user's favour), plus 2¢ a share;
  - the stop fills at the stop or at the gap price, whichever is worse, minus 2¢;
  - the target fills at the target;
  - sell-by fills at the price at that minute.
- **Testing:** it is tested on the replay harness (recorded days) before it goes live.
- **Exposure:** simulated results are available for analysis. They never change amounts and never strengthen a reliability label.

### B3. Schedule content (owner decision: three kinds on one schedule)

| Kind | Look | Actions |
|---|---|---|
| **Suggested** (Daily Setups, later Alpha Engine scenarios) | Dashed outline, reliability label | Watch · Practice · Not today |
| **Personal** (the user's own plans) | Solid outline | Same statuses |
| **Market events** (earnings, CPI, jobs, Fed, options expiry) | A thin flag row at its time; no box | None. Read-only, linked to affected items. |

### B4. Layout: one shell for every page

> **Superseded in part by the owner's corrections above.** As built in MP1: month calendar left (collapsible), hour grid centre (default), right rail = Daily planning or the selected item; the agenda appears only in the phone layout. The original proposal is kept below for the record.

- **Top bar:** brand · Schedule · Portfolio · Explore · (Settings in the Account menu) · status pill · Ask.
  - **Live and News stop being destinations.** Their content moves into the schedule (below).
- **Schedule page: two columns.**
  - **The day (wide, about 60%):**
    - Today's brief.
    - The status line.
    - An **agenda** of items in time order with a slim time gutter. Height follows content, so an empty hour takes no space.
    - The hour grid becomes an optional "Timeline" view.
    - Month navigation moves into the date control in the day header, so the month calendar column is gone.
  - **Daily Planning rail (about 40%, never truncated text):**
    - **Nothing selected:**
      - **Your day:** counts by status and today's trades **− N +** (the only control on the rail).
      - **Why these:** the selection rules in plain words.
      - **More findings:** brief lines that didn't fit, other setups.
      - A link to **Preferences**.
    - **Item selected:**
      - **The plan:** If, Then, Stop, Target, Sell by.
      - **The evidence:** Alpha Engine up front, never collapsed, with the reliability label, source and date.
      - **Live:** current price and distance to the trigger, plus a small price line for watching or practicing items.
      - **Headlines:** for that stock (formerly the News tab).
      - **Actions.**
      - **Ask about this:** opens Partner with the item as context.
- **Partner:** a slide-over opened from **Ask** (top bar) or **Ask about this** (rail). It no longer has a permanent column.
- **Portfolio, Explore, Settings:** the same shell width, type scale and panel style. Portfolio is a two-column workspace (holdings or history list, and the selected trade's detail in the rail).
- **Explore offline:** finished studies and the dataset list stay readable from the last published catalog. Only new runs wait for the worker, and that is stated once.

### B5. Settings: separate money from activity (owner: "risk style confuses exposure with activity")

| Today | Becomes |
|---|---|
| Risk style (6 presets of amount *and* trades a day) | **Trade size:** amount at risk per trade (the 6 presets name amounts only) |
| Trades suggested per day (inside risk style) | **Daily plan:** trades a day, hours you trade, your stocks |
| Your stocks | Moves under **Daily plan** |

Preferences are explicit choices. Take/skip history may reorder suggestions, with the reason shown ("First, because you usually trade the open") and a **Reset** button. Simulated outcomes never adjust anything.

### B6. Build order

**Morning Plan:**

| # | Slice | Done when |
|---|---|---|
| MP1 | **Shell and right rail** (revised): month left, hour grid centre, Daily planning rail and the selected item in the rail, Partner slide-over, the same shell on every page; phone agenda | A new user can name what is scheduled, and when, in 10 seconds |
| MP2 | **Statuses and the practice simulator:** Suggested, Watching, Practicing, Completed, Expired; Watch and Practice actions; isolated simulated ledger; replay-harness tests | A suggestion can be practiced end to end on a recorded day with no manual input |
| MP3 | **Today's brief and reliability labels:** events, levels, volatility context (after AE2), 5-day range position; labels everywhere; time-ordered list, no performance ranking | Every number has a label and a source |
| MP4 | **Live and News folded in:** price and distance on items; headlines and events in the rail and agenda; then remove the Live and News tabs | No routine task needs another page |
| MP5 | **Preferences:** the Trade size / Daily plan split; explicit preferences; take/skip ordering with reasons and reset | Settings never mixes money and activity |

Alpha Engine Intelligence runs AE1–AE6 in parallel. MP3 uses AE2 when it lands and shows only what is already available until then.

### B7. Progress

Branch `feat/v2-morning-plan`, cut from tag `cockpit-baseline-pr473` (PR #473's last commit, the recoverable baseline).

| Slice | Status |
|---|---|
| MP1 | **Done.** Suggestions in time order; backtest numbers no longer rank anything. Month left, hour grid centre, Daily planning rail: status line ("Market opens Mon 8:30 AM CT" / "Next: SPY window opens 9:00 AM"), counts, − N +, why these, market events, other setups, unscheduled trades. Selecting an item opens it in the rail and the grid stays in view. Alpha Engine evidence is always visible, with a reliability label. "Add to schedule" says what it does. Partner is a slide-over. Grid cards show their status. "Waiting to buy" is now "Watching". Settings, Portfolio and Explore use the desk shell. Phones show the day as a list in the rail. |
| Workspace | **Done.** One persistent workspace (architecture principle above). Only the centre changes on navigation: top bar, month, day summary, right rail and Partner stay mounted on every view, Settings included. The selected day survives navigation. Rails collapse only when asked. Partner is one shell-level instance with a floating launcher and an attention badge; its conversation survives navigation. Writes to Settings refresh the mounted readers once. |
| MP2 | **Done.** Isolated practice simulator (`server/src/v2/practice.js`, table `PracticeTrade`, never `TradeFill`). **Practice this** from a suggestion or a scheduled plan; **Stop practicing** until the simulated buy. Statuses on cards and in the rail: Suggested, Scheduled, Watching, Practicing, Holding, Practice done, Expired. Facets (type, source, status, environment) kept separate in `scheduleItem.js` and sent with every block. Personal items: **reminders** and **price alerts** run by the alert loop and pushed like any alert (§B8). Eleven replay tests on the recorded Alpha Engine day, plus guards and isolation tests. |
| MP3 | **Done for what can be sourced today.** Today's brief above the grid: market closed today, half day, scheduled releases and earnings (with sources), and the plan's provenance (published when, for which stocks, reliability label). It shows the date when the plan was published on an earlier day. No forecasts. The 5-day range position waits for AE2 and the width and benchmark rule. |
| MP4 | **Done.** The top bar is Schedule · Portfolio · Explore. A selected trade's rail shows its three latest headlines and links to all news. Open chart and All news still reach the chart and headline views, each with ← Schedule. Nothing was deleted. |
| MP5 | **Done.** **Trade size** (amounts only) is separate from **Daily plan** (trades a day, hours you trade, your stocks). Hours you trade is an explicit preference: it narrows what is suggested, and the rest stays listed. One term everywhere: onboarding, Settings, top bar, Partner, palette. |
| Partner | Its context marks every trade's environment and the simulator's record, and lists reminders and price alerts. Its instructions say a simulated result is never money or evidence. Tested with fixtures; production AI stays off. |

**Decisions taken while building (reversible):**
- **Simulator friction** follows Alpha Engine's backtest: $0.02 a share round trip, so 1¢ each side. The target fills at the target less 1¢, never at a better observed price. A stop fills at the observed trade that hit it (the gap price when it gapped) less 1¢. Sell-by uses the last live price and records its age; with no live price it records no result. §B2's earlier draft said 2¢ each side, but one friction figure, the same as the evidence, is easier to defend.
- **Take/skip reordering** is not built. There is no selection history to learn from yet, and the rule is that nothing learned may make evidence look stronger. Revisit once real take/skip history exists; it must show its reason and offer **Reset**.
- **Practice is not offered** for setups whose price moves during the day (back above the average price), because a fixed simulated fill would be fiction.

### B8. Scheduling audit (message 7): one model, separate facets

Before adding abstractions we audited what the schedule already had. Everything is a `CalendarEvent` with immutable `CalendarEventVersion`s. Four facets that used to be implied by one `state` field are now derived separately (`server/src/v2/scheduleItem.js`) and sent with every block:

| Facet | Values | From |
|---|---|---|
| Type | trade · price_alert · reminder · sit_out · note | `kind` |
| Source | suggested · personal · broker | `predictionId`, `origin` |
| Status | draft · scheduled · watching · open · completed · expired · skipped · cancelled · archived | `state`, fills, the practice record |
| Environment | none · manual · broker · simulated | version `mode`, fills, practice record |

- **Reminders** (`kind: reminder`): fire once at a time, pre-market included. **Price alerts** (`kind: alert`, version `side` = above/below, `entryPrice` = level): fire once on the first live trade across the level, until the close; otherwise they end quietly. Both follow watching → done (or cancelled) and are pushed by the same dispatcher.
- **Simulated activity** lives only in `PracticeTrade`. Real records (TradeFill readers: risk, portfolio, metrics, profiles, broker sync, reviews) cannot see it. Practice checker events are stored with `feed: 'practice'`, never pushed, listed or counted. A manual fill on a practice plan is refused, and broker fills never match one.
- **Market events** stay read-only. They show in today's brief and in Daily planning, and macro sit-out bands remain on the grid.
