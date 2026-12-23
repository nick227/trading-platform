# v2 and Alpha Engine calculation overlaps

Audit of four same-named measurements that v2 (`server/src/v2/`) and Alpha Engine both produce, with a recommended single source of truth for each. Inspected against trading-platform `main` @ `df8b61b6` and Alpha Engine day-trade / analogs / `price_range` contracts.

P7 rule still holds: **Alpha Engine measures; Trading Platform interprets and applies policy** (`docs/architecture/CALCULATION_OWNERSHIP.md`). The fault is presenting incompatible measurements as if they were the same. Every figure on the desk or a public profile must name its source, horizon, feed, and basis.

This note does not change code. Implementation belongs in later slices.

---

## Summary of recommendations

| Overlap | Recommended source of truth | Keep the other as |
|---|---|---|
| Idea Lab **Past Days** vs AE historical analogs | **TP `pastDayMatches`** for the same-session Idea Lab card | AE analogs only as labelled multi-week backdrop, never as Past Days |
| `typicalDailyRange` / `pastFiveSessionMoves` vs AE `price_range` | **Split by statistic** (see §2): AE owns calibrated multi-session close ranges; TP owns measured same-day high-to-low and ETF 5-session history | The non-canonical figure, only with a distinct label |
| `v2/orbLevels.js` (IEX) vs AE day-plan SIP ORB levels | **Split by use**: TP IEX for live ticket / alerts; AE SIP for official setup grading | The other level, shown only with its feed label |
| Public-profile R-multiple / outcome basis | **Broker-synced closed fills vs the recorded planned stop** for a member’s own trades | `sip_official` for the impersonal day-plan track record; `iex_quick` desk-only |

---

## 1. “Past Days” (`v2/ideaLab.js`) vs AE historical analogs

### What each one is

**Trading Platform — Past Days** (`pastDayRows`, `pastDayMatches` in `server/src/v2/ideaLab.js`):

- Horizon: **same session**. Outcome is that day’s close vs open.
- Features: gap and first-15-minute range in typical-day units, where the prior close sat in the prior day’s range, and SPY regime.
- Match rule: same regime, standardized distance ≤ 0.75, lookback 252 sessions, at least 60 stored sessions, at least **12** matches or the card is refused.
- Data: Alpaca daily bars plus first-15-minute bars already on the desk. No Alpha Engine call.
- Copy contract: “Past days are examples, not a forecast.” Sample count is shown. Idea Lab tray gloss matches that.
- Used for: Idea Lab tier `past_days` (cap 3), promotion into a normal calendar block.

**Alpha Engine — historical analogs** (`alpha-engine-historical-analogs/v1`, `GET /api/research/analogs`):

- Horizon: **5, 21, or 63 sessions** (default **21**). Not a same-day close-vs-open lookup.
- Modes: `ticker` (canonical session bars) or `macro` (SPY / VIX / VIX3M against an 18-year pre-holdout archive).
- Controls: holdout exclusion, episode thinning of at least `max(21, horizon)` sessions, `descriptive_not_forecast: true`, `sample_quality` sufficient when `n >= 15`.
- TP already proxies this for **legacy** research pages (`engine.getResearchAnalogs`). v2 Idea Lab does not call it.
- Pre-flight: analogs are multi-week. Showing them next to a 5-minute opening-range idea would break the honesty rules unless labelled as backdrop.

These answer different questions. Past Days asks “which recent sessions opened like today, and how did *that same day* finish?” AE analogs ask “which historical episodes looked like this ticker or macro state, and what happened over the next 5 / 21 / 63 sessions?”

### Why they must not share a label

| | Past Days | AE analogs |
|---|---|---|
| Clock | Intraday, after the first 15 minutes | Daily / multi-week |
| Outcome window | Same session | 5–63 sessions ahead |
| Sample floor | 12 matches | `n >= 15` for `sufficient` |
| Holdout policy | Trailing year of desk bars | Locked holdout; ticker lock `2026-05-28` |
| Desk role | Idea Lab practice card | Research backdrop |

Substituting AE analogs into the Past Days card would change the horizon, the sample rule, and the disclosure text already on `/disclosures`.

### Recommendation

**Source of truth for the Idea Lab “Past Days” card: Trading Platform `pastDayMatches`.**

- Keep AE `alpha-engine-historical-analogs/v1` as the source of truth for **multi-session analog distributions**.
- If Context Strip or News later shows AE analogs, title them as multi-week historical episodes, keep `descriptive_not_forecast`, and do not reuse the words “Past Days”.
- Do not average, blend, or “confirm” a Past Days card with an AE analog hit rate.

---

## 2. `typicalDailyRange` / `pastFiveSessionMoves` (`v2/chart.js`) vs AE `price_range`

### What each one is

**`typicalDailyRange`** (`server/src/v2/chart.js`):

- Mean **high−low** of the last 20 sessions **before** `session`, from Alpaca `1Day` bars.
- Also returns the last five sessions’ high / low / close (`fiveDay`) for the ETF backdrop.
- Requires at least 10 of 20 sessions. Cached per `symbol:session`.
- Consumers: chart levels, Live “Typical day … high-to-low”, Idea Lab quiet-day and Long Shot stop distance, ticker warmup, News backdrop.

**`pastFiveSessionMoves`** / `fiveSessionMoves`:

- Measured **close-to-close** moves over every overlapping 5-session window in up to 250 sessions.
- Reports 80% / 50% absolute-move quantiles, largest drop / rise, overlapping `windows`, and `independent_windows`.
- Copy in Ask AI: history, not a forecast. Used when Alpha Engine has **no production range for ETFs**.

**AE `price_range/v2`** (production; P7 owner of “Price ranges”):

- At the close of session T, **5- and 21-session** close ranges: `lower80`/`upper80`, `lower50`/`upper50`, median historical drift.
- `sigma_daily` is a volatility blend, not a 20-day high-to-low average.
- Validated coverage near 80%; the range is a band around the close, not a same-day dollar range.
- Served on `/market/research-context` as `price_range`. v2 Ask AI already reads it (`readAeContext`). ETFs: production range is not served; Ask AI falls back to `pastFiveSessionMoves`.
- Shadow ETF methods exist (`price_range_etf_shadow`) and must not be shown as production.

AE day-plan `static_levels.typical_range` is a **third** typical-range figure: average high−low over AE’s `TYPICAL_SESSIONS`, from AE daily bars, used to place `pd_reclaim` / `vwap_reclaim` stops. It is the same *kind* of statistic as TP `typicalDailyRange`, different owner and possibly different session count / feed.

### Why they overlap in the UI

A trader can see “typical day $X high-to-low”, Ask AI “5-session 80% range”, and a News 5-day high/low, and treat them as one volatility number. They are not:

| Statistic | Unit | Horizon | Forecast? |
|---|---|---|---|
| TP `typicalRange` | Dollars, high−low | Same session vs last 20 | No; measured average |
| AE day-plan `typical_range` | Same kind | Setup stop placement | No |
| TP `pastFiveSessionMoves` | Percent close-to-close | 5 sessions, overlapping windows | No; history |
| AE `price_range/v2` | Price band around last close | Next 5 or 21 sessions | Calibrated range, not direction |

P7 already says Trading Platform **reads, never recomputes** Alpha Engine price ranges. v2 currently recomputes a different range for the live desk, which is allowed only while the labels stay distinct.

### Recommendation

Use **three named sources of truth**, not one blended number:

1. **Same-session “typical day” high-to-low on the desk**  
   - AE-universe tickers, when today’s ingested day-plan includes `static_levels.typical_range`: **Alpha Engine day-plan typical range**.  
   - Watchlist names outside the AE day-trade universe, or when the day-plan field is missing: **TP `typicalDailyRange`**, labelled as measured from daily bars.  
   - Do not silently replace one with the other mid-session.

2. **Calibrated multi-session close range (stocks)**  
   - **Alpha Engine `price_range/v2`**.  
   - Context Strip / Ask AI should read this, not `pastFiveSessionMoves`, whenever AE returns a production 5-session horizon.  
   - Never recompute `price_range` on TP.

3. **ETF 5-session move history**  
   - **TP `pastFiveSessionMoves`**, labelled history-not-forecast, until AE promotes a production ETF range.  
   - Do not show shadow ETF ranges as if they were `price_range/v2`.

`typicalDailyRange.fiveDay` high/low for the SPY/QQQ/IWM backdrop can stay TP-measured history. If AE later publishes ETF ranges, the backdrop still must not be labelled as a forecast.

---

## 3. `v2/orbLevels.js` (IEX) vs AE day-plan SIP levels

### What each one is

Both implement the same opening-range rule: first 5 minutes, entry = high + $0.01, stop = low − $0.01, goal = entry + 2 × risk, refuse incomplete range (&lt; 3 bars) or stop tighter than `max($0.05, 0.1% of entry)`.

**Trading Platform** (`server/src/v2/orbLevels.js`):

- Bars: `IntradayBar` with `feed: 'iex'`.
- Filled at about 8:35 CT onto planned Morning Breakout blocks (`fillOrbBlocks`), `sizingInputs.levelsFrom = 'iex_opening_range'`.
- Comment in code: AE full-market bars arrive **16 minutes late**; live IEX is what the desk can trade against.
- Chart SIP delay constant: `SIP_DELAY_MS = 16 * 60_000`. Finished sessions may be backfilled from Alpaca SIP history.

**Alpha Engine day-plan / evaluate**:

- Replay and official outcomes use **SIP** 1-minute bars (`feed: "sip"` default in `evaluate.py`).
- Published predictions freeze the rule before the open with unknown numeric levels; AE writes outcomes on basis `sip_final`.
- TP ingest stores those outcomes as `SetupOutcome.basis = 'sip_official'` (`dayplanIngest.js`).

IEX is a minority of consolidated volume. Opening-range high/low can differ from SIP by a few cents. That is enough to change entry, stop, size, and whether a later official score says the setup triggered.

### What `/disclosures` already promises

End-of-day scoring separates **Quick check** (live IEX, partial volume) from **Official check** (full-market SIP after the close). Live ticket levels that the user copies to a broker are a third surface: they have to be the levels the live IEX tape can actually print.

### Recommendation

**Split source of truth by use. Never mix feeds inside one R or one ticket.**

| Use | Source of truth | Label |
|---|---|---|
| Live Morning Breakout entry / stop / goal on the calendar, alerts, and copy-ticket | **TP `orbLevels.js` from IEX** | IEX / Quick |
| Official day-plan setup result and published setup R | **AE SIP opening range and `sip_official` outcome** | Official / SIP |
| Owner desk same-day score | IEX quick check, if/when `iex_quick` is written | Quick check |

Rules:

- Do not rewrite a live IEX ticket to SIP levels at 8:51 without a new calendar version the user can see.
- Do not score the public setup track record on IEX.
- If IEX and SIP levels differ, show both with feed names. Do not pick the prettier number.
- `SetupOutcome` unique key is `(predictionId, basis)`. Keep IEX and SIP as two rows, not one overwritten row.

---

## 4. Canonical R-multiple / outcome basis for public profiles

### Bases that exist today

| Basis | Where | What it measures | Who writes it |
|---|---|---|---|
| `sip_official` | `SetupOutcome` | AE day-plan setup result after the session, SIP bars. AE internal name `sip_final`. R is `(exit − fill − friction) / planned risk` in AE replay | `dayplanIngest.js` only |
| `iex_quick` | `SetupOutcome.basis` enum comment | Same-day IEX quick check | **No TP writer** |
| Review `quick` / `official` | Session review rows | Desk post-trade review basis | Review path |
| Member trade R | `position.js` | Closed long: realized P&amp;L / `(planned entry − planned stop) × shares bought`. Null until the idea is fully closed | Derived from `TradeFill` + calendar version stop |
| Manual fills | `TradeFill.source = manual` | What the user typed | Desk ticket |
| Broker fills | Slice 1 (not on `main` yet) | What the broker reports | Read-only sync |

Public profiles, if launched as **Broker-Verified**, cannot mix these.

A day-plan `sip_official` R is the result of a **published impersonal setup**, including AE friction, independent of whether the member took the trade. A member’s R is the result of **that member’s fills** against **that member’s recorded stop**. Those numbers will diverge whenever the member skipped, chased, used a mental stop, or imported an `UNPLANNED_BROKER` fill.

### Recommendation

**Three public numbers, three sources of truth. Do not publish a single blended R.**

1. **Member profile trade R (opt-in, closed trades only)**  
   - Source of truth: **closed position from fills**, with broker-synced fills winning over manual reports once Slice 1 matching is defined.  
   - Denominator: the **recorded planned stop** on the calendar version that was live for that block.  
   - If there is no recorded stop (unplanned import, or “I use a mental stop” with no price), **omit R**. Dollar P&amp;L stays private by default.  
   - Do not use `sip_official` or `iex_quick` as the member’s personal R. Those grade the setup, not the person.

2. **Public day-plan / setup track record**  
   - Source of truth: **`sip_official`**.  
   - Keep the disclosures Quick vs Official split.  
   - Do not publish `iex_quick` as the official record.

3. **Owner-only desk review**  
   - May show IEX MFE/MAE, slippage vs planned IEX levels, and `iex_quick` when that writer exists.  
   - These stay off public profiles unless a later spec adds a separately labelled Quick figure.

Until broker sync ships, a profile that claims Broker-Verified must stay unpublished. Manual fills alone are not broker-verified.

---

## 5. What not to consolidate in Slice 1

- Do not move Past Days onto AE analogs to “use the engine more.”
- Do not replace Live typical-day dollars with `price_range` 5-session bands.
- Do not wait 16 minutes for SIP before filling ORB ticket levels.
- Do not write `iex_quick` rows solely to have a second public score.
- Do not let Context Strip (AE backdrop) and Idea Lab cards share unlabeled numbers.

Follow-up implementation, when scheduled: one v2 read helper per AE output (`price_range`, analogs, day-plan typical range), with the labels in this note, and a profiles view that reads only closed fills plus recorded stops.
