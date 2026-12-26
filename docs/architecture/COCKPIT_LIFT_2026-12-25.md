# Cockpit lift — 2026-12-25

The user's UAT notes on the 12-24 build, what is behind each complaint, and the fix. This is the plan for branch
`feat/v2-cockpit-lift`. Rule for every change: **one screen, one task, plain words. If a line of text does not help the user act, delete it.**

## 0. What the system really does today (facts checked before planning)

| Setting set at signup | Where it is used | Verdict |
|---|---|---|
| Risk per trade | Sizes every suggested trade (`sizeLong`) | **Used.** Keep, as a suggestion the user can change on each trade. |
| Daily loss limit | Budget bar and a hard lock: once losses hit it, "Start watching" is refused (`canEnter`) | Used as a **hard block**. User does not want hard blocks. Becomes a soft daily budget. |
| Max trades per day | Hard block on watching (`canEnter`) and "2 of 3 trades" copy | Becomes **"trades suggested per day"**: how many suggestions go on the schedule. Never blocks. |
| Stop after consecutive losses | Locks the day | Automated-agent concept. **Remove from the cockpit.** |
| Cooldown after a loss | Blocks watching for N minutes after a loss | Automated-agent concept, confusing. **Remove from the cockpit.** |
| Close-out buffer | Close-out reminder before 3:00 PM CT | Keep the default (5 min). Not asked at signup. |

- **Recommendations exist and are real.** Alpha Engine publishes 9 setups per trading day (SPY, QQQ, NVDA ×
  opening-range break, back above yesterday's high, back above today's average price). Each is a **conditional rule**:
  the entry price is either known in the morning (yesterday's high), set at 8:35 CT (first 5-minute high) or moving
  (average price). The 12-28 plan is already published in production.
- The UI hides them in an "Ideas" tab and the schedule says "No trades scheduled". The sample day hard-codes
  "Buy NVDA @ $141.72", a price nobody can know in advance. **That is the "confidently incorrect" screen.** The engine
  is right to say "if it breaks above X"; the UI drops the "if".
- Track record: every setup's verdict is `no_proven_edge` (backtest n≈214 days, average ≈ +0.02 of the risk per trade).
  We show that plainly and don't oversell it.
- "Stock lookup isn't connected": the local API has no Alpaca market-data keys. Production has them. There is no search
  endpoint at all, so no autocomplete is possible today.
- "AI is off": `V2_AI_ENABLED` is not set on production `tradeloom-api`. Turning it on is a spend decision for the user
  (OpenAI key exists). The panel must not advertise that it is off.
- Automated agents (legacy rule bots + AI personas) are paused since 12-21. Not part of this lift.

## 1. Onboarding

| Complaint | Fix |
|---|---|
| "Risk caps" asks 6 numbers, half of them unused or agent-only | Step becomes **Risk style**: 6 cards, one click. Each sets a suggested risk per trade, a daily budget and how many trades we suggest a day. Fine-tuning happens later, per trade. |
| Scale: tens for micro, hundreds standard, thousands for large | Micro $10 · Small $25 · Standard $100 · Active $250 · Large $1,000 · Very large $2,500 risk per trade. Daily budget = 3× that. Suggested trades/day 2–4. |
| Watchlist lets users remove our core assets; "Reset core 10" | Core desk assets are always watched and are not shown. Step becomes **Your stocks**: connect a broker, import a CSV, or search-and-add symbols. Skipping is fine: the desk still suggests trades on the core list. |
| Symbol input accepts anything | New `GET /v2/symbols/search?q=` (Alpaca asset list cached a day; falls back to known symbols). Autocomplete dropdown; you can only add a real, listed US stock or ETF. |
| "Stock lookup isn't connected" | Local env gets the Alpaca keys; search works with or without them. |
| Final screen has 3 buttons and sends people to Settings | Confirmation + short how-to stays. **One button: Start now.** Broker connect already happened in the stocks step. |

## 2. First load of the desk

| Complaint | Fix |
|---|---|
| Two-button screen: "Schedule trade" / "Show sample day" | Deleted. The desk opens straight onto the real day. |
| "Sample data · Exploring example…" banner, sample day | **Sample mode deleted** (code, banner, buttons, Partner actions, Welcome copy). |
| Empty schedule: "No trades scheduled for this session yet." | Today's published suggestions are **drawn on the schedule** as dashed "Suggested" blocks in their time windows, up to the user's "trades suggested per day". A +/− control on the schedule header fine-tunes that number. |
| Market closed (weekend/holiday) shows an empty day | Desk opens on the next trading day automatically, with a one-line note ("Market closed today. Showing Monday, Dec 28."). |
| Plan not published yet | One line: "Today's suggestions publish by 8:00 AM CT." Nothing invented. |
| "Buy NVDA @ $141.72 … close-out 2:55" | Suggestions read as **if / then**: "If SPY trades above $740.48 (yesterday's high) between 9:00 AM and 1:30 PM, buy. Stop $738.07. Target $745.30. Sell by 2:55 PM if neither is hit." Opening-range and average-price setups say the level is set at 8:35 / moves during the day. |
| Close-out block on the grid ("Sell anything you bought… Safety rule") | Removed from the grid. The sell-by time is part of each trade's plan text. |
| Top bar "$250 left · 1 trade" | Removed (it is the hard-limit language). |

## 3. Schedule and details (the biggest problem)

| Complaint | Fix |
|---|---|
| Right rail split into "Schedule" and "Ideas" tabs | One list: **Today**, in time order. Your trades first, then suggestions. The word "Ideas" is gone from the desk. |
| Cramped cards with "Live / Exit / Review" buttons and text jumble | Each row is one line: time, symbol, plain status ("Suggested", "Waiting to buy", "Holding · +$42", "Closed · +$180"). No buttons on rows. |
| Clicking a button swaps the details panel into more text spaghetti | Clicking a row or block opens a **Trade screen**: a full page over the schedule that shows one task for the trade's current step, with a Back button. |
| Exit is overloaded (move stop, half/all, undo, duplicate, copy, rules, chart) | Exit = "I sold": price and shares, one button. Move stop is its own small action. Everything else is cut. |
| Candlestick chart in Review and Exit | Not on the Trade screen. Charts live in the Live view only. |

Trade screen steps (one primary button each):

1. **Suggested**: the if/then plan, "Why this trade" (setup, where each price comes from, track record in dollars, source and publish time), the amount to risk (prefilled from the risk style, editable). Button: **Add to schedule**. Secondary: **Not today**.
2. **Waiting to buy**: "Waiting for SPY to trade above $740.48 until 1:30 PM", live price and distance. Button: **I bought** (price, shares). Secondary: copy order, remove from schedule.
3. **Holding**: shares, average price, profit now, stop, target. Button: **I sold** (price, shares, Half/All). Secondary: move stop.
4. **Closed**: result in dollars and one question, "Did you follow the plan?" Four answers + optional note. Button: **Save**.

## 4. Partner panel

| Complaint | Fix |
|---|---|
| "Today's limits … lose up to $250 … 2 of 3 trades … 1 open position" | Budget card removed. (The "open position" was sample data.) |
| "Welcome to the desk" card and the "Getting started" checklist | Removed, and no longer created for new accounts. |
| "AI is off right now…" | Removed. With AI off, the panel offers the written answers without saying so. |
| "Suggests edits · never trades" subtitle | Removed. |
| Expanding Partner hides the month calendar | The month shrinks to a **week strip** (Mon–Fri, selected day highlighted, days clickable) with a "Show month" button. |

## 5. Server behaviour

- `canEnter` never blocks for daily loss, trade count, losses in a row or cooldown. Planning and watching are always allowed.
  The daily budget is still computed and shown as information where it helps (sizing on the Trade screen).
- Settings bounds stay as they are (no migration). Risk style is derived from the saved risk per trade (exact match to a
  style, else "Custom").
- `maxTradesPerDay` is reused as "trades suggested per day" (bounds 1–20). Documented here and in `risk.js`.

## 6. Not in this lift (parked, need a decision)

- **Settings pages look like a different website.** Needs its own pass. This lift only swaps the risk page onto Risk style.
- **Automated agents.** If they come back, per-trade limits (max trades, losses in a row, cooldown) belong inside each
  agent's settings, together with the rule-based and AI agent configuration, not in signup or the manual cockpit.
- **Turning AI on in production** (`V2_AI_ENABLED=true` on `tradeloom-api`) — spend decision.
- **CSV holdings quantities** are shown in the import preview, but only the symbols are saved (there is no
  manual-holdings table; broker sync is the record of positions).
- **Idea Lab cards** (price level, past days, long shot, sit-out cards from `/v2/ideas/tray`) are no longer shown:
  they lived only in the retired Ideas tab. The server still builds them. Decide whether any belong in the
  "Other setups today" list, with lineage, before showing them again.
- **Dragging a suggestion to a different time.** Suggestions sit at their published window; to change the time,
  add it and then drag your trade (planned trades stay draggable and resizable).
- **Live view metrics strip** still shows 5 days, typical day, earnings and the Alpha Engine backdrop. Only the
  loss-budget and "open heat" wording were removed in this lift.

## 7. What shipped (branch `feat/v2-cockpit-lift`)

| Commit | What |
|---|---|
| `0edbf1b2` | Server: nothing limits trading (`canEnter` always ok; automation keeps its own guard), core stocks always watched, symbol search (`GET /v2/symbols/search`), welcome / checklist / lock cards retired from Partner |
| `b68ddb9c` | Onboarding: Risk style (6 styles), Your stocks (broker connect, CSV, search), one-button welcome |
| `c80a0a97` | `suggestions.js` (picks, if/then steps, lineage), `riskCents` on `POST /v2/events`, stop widening needs only confirmation |
| `2de67ccf` | Cockpit: no sample day, suggestions on the grid, one Today list, Trade screen, quiet Partner, week strip, Sell-by line |

## 8. UAT checklist

1. Sign up a new account → three steps (Time zone, Risk style, Your stocks) → Welcome → **Start now** (only button).
2. On a weekend or holiday the desk opens on the next trading day: "The market is closed today. Showing Mon, Dec 28."
3. The grid shows today's suggestions as dashed cards ("SPY · Above $740.48"); the right side lists the day in one
   list. No "Sample", no "Start here", no tabs, no budget bar, no "$… left" pill.
4. Click a suggestion → Trade screen: If / Then / Stop / Target / Sell by / Otherwise; change the amount and the share
   count updates; **Why this trade** shows where the numbers come from, the track record in dollars and the source.
5. **Add to schedule** → the card turns into your trade (Waiting to buy) with **I bought**, **Copy order**, **Remove**.
6. During market hours: I bought → Holding (I sold, Move stop) → Closed → "Did you follow the plan?" → Save.
7. **Suggest − N +** changes how many suggestions show; the rest are under "Other setups today".
8. Partner: only common questions and real issues; expanding it turns the month into this week with "Show month".
9. Top bar shows "Standard · $100 a trade" (your style), linking to Settings → Risk style.
