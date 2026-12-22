# V2 Member Profiles & Follows Specification

**Status:** Draft (docs-only, ready for implementation after Slice 1 lands)  
**Target Surface:** `/api/v2/profiles`, `/p/:handle`, `/following`, `/settings/profile`  
**Design Baseline:** `DESIGN_SYSTEM.md` & `app/src/styles/tokens.css`  
**Compliance Baseline:** `PARTNER_APPLICATIONS_AND_RIA_BOUNDARY.md`

---

## 1. Scope, Reuse & Hard Boundaries

This slice adds lean, opt-in, closed-only **Member Profiles & Follows** for solo day traders who want to share process discipline and post-close recaps without exposing dollar account balances, live orders, or broker credentials.

### 1.1 Reused Existing Assets

| Asset | Location | How v2 Reuses It |
|---|---|---|
| `PublicProfile` | `server/prisma/schema.prisma` | Stores member identity with `profileKind: 'member'`, `primaryOwnerKey = ownerUserId` (enforces 1 member profile per user), `handle @unique`, `displayName`, `visibility` (default `'private'`), `headline`, `philosophy`, `methodologyTags`, `status`, `revision`. |
| `ProfileFollow` | `server/prisma/schema.prisma` | Stores `(followerUserId, profileId)` unique follow pairs with timestamps. |
| `PublishedPlan` | `server/prisma/schema.prisma` | Stores frozen post-session game-plan cards (`(profileId, session)` unique, `cards Json`). Never published intraday. |
| `JournalStats` | `server/prisma/schema.prisma` | Materialised per-profile period summary (`(profileId, period)` PK: `trades`, `winRate`, `avgR`). Extended additively with discipline and verification counts. |
| `profileDomain.js` | `server/src/services/community/profileDomain.js` | Pure validators reused directly: `formatHandle`, `normalizeHandle`, `RESERVED_PROFILE_HANDLES`, `validatePublicProfileInput`, `validatePublicProfilePatch`. |
| `discipline.js` / `processMonth.js` | `server/src/v2/` | Canonical P&L-free process classification (`clean`, `minor_slip`, `rule_break`, `disciplined_wait`, `missed_trigger`, `inactive`). |
| `review.js` / `position.js` | `server/src/v2/` | Canonical average-cost R-multiple and exit-kind calculation from `TradeFill` + pre-trade `sizingInputs.riskStop`. |

### 1.2 Hard Boundaries (Must Not Touch or Import)

- **Do NOT touch or import** `server/src/services/community/profileViewService.js` (1,282 lines coupled to legacy bots, portfolios, executions, and research bundles).
- **Do NOT touch or mount** `server/src/routes/publicProfiles.js` (`/api/public/profiles`, handled in PR #0 cleanup).
- **Do NOT expose** `platform_personality` or `agent` profiles through `/api/v2/profiles` — every query filters strictly on `profileKind: 'member'` and `status: 'active'`.
- **New code location:** thin pure/repo modules under `server/src/v2/profiles/` and route registration in `server/src/routes/v2/profiles.js` (or mounted directly under `/api/v2/profiles`).
- **No copy-trading / broadcasting / signals:** `broadcasting`, `featuredPortfolioId`, `featuredScheduleId`, `researchPartnerId`, and `publishedAgentSnapshotId` are rejected on v2 member profile writes. No live open positions, armed triggers, or watch prices are ever returned.

---

## 2. Data Model & Additive Schema Extensions (Deferred to Implementation PR)

> No changes are made to `server/prisma/schema.prisma` in this spec PR. The additive schema below ships in the member profiles implementation PR after Slice 1 merges.

### 2.1 New Model: `MemberProfilePrivacy` (1:1 with `PublicProfile`)

```prisma
model MemberProfilePrivacy {
  profileId          String   @id @db.VarChar(191) // PublicProfile.id
  showDollarPnl      Boolean  @default(false)      // Raw $ P&L & Tilt Tax $
  showProcessScore   Boolean  @default(false)      // 30d clean-day %
  showRuleStreak     Boolean  @default(false)      // Current / longest clean streak
  showRMultiples     Boolean  @default(false)      // avgR + per-recap R-multiple
  showClosedRecaps   Boolean  @default(false)      // Closed-only trade recaps
  recapDelayMode     String   @default("next_session") @db.VarChar(16) // after_close | next_session
  showBrokerVerified Boolean  @default(true)       // Shown only when server-derived badge != 'none'
  updatedAt          DateTime @updatedAt @db.DateTime(3)

  profile PublicProfile @relation(fields: [profileId], references: [id], onDelete: Cascade)
}
```

*Fail-closed rule:* If a `PublicProfile` has no `MemberProfilePrivacy` row yet, the API treats every opt-in field as `false` (and `recapDelayMode` as `'next_session'`).

### 2.2 New Model: `PublishedTradeRecap` (Immutable Closed-Trade Snapshot)

```prisma
model PublishedTradeRecap {
  id                 String   @id @default(cuid()) @db.VarChar(191)
  profileId          String   @db.VarChar(191) // PublicProfile.id
  eventId            String   @db.VarChar(191) // CalendarEvent.id (source provenance; never returned publicly)
  session            String   @db.VarChar(10)  // YYYY-MM-DD
  symbol             String   @db.VarChar(16)
  setupId            String?  @db.VarChar(32)  // e.g. orb | pd_reclaim | vwap_reclaim | custom
  exitKind           String?  @db.VarChar(16)  // stop | goal | manual
  checkIn            String?  @db.VarChar(24)  // followed | late | moved_stop | other
  processState       String   @db.VarChar(24)  // clean | minor_slip | rule_break
  rMultiple          Decimal? @db.Decimal(8, 3)
  pnlCents           Int?                      // Stored server-side; omitted publicly unless showDollarPnl == true
  tiltTaxCents       Int?                      // Stored server-side; omitted publicly unless showDollarPnl == true
  fillSource         String   @db.VarChar(16)  // broker | manual | mixed
  verificationTier   String   @db.VarChar(24)  // none | paper_verified | live_verified (frozen at publish)
  note               String?  @db.VarChar(280) // Optional trader post-mortem (redacted for secrets/links if needed)
  visibleAfter       DateTime @db.DateTime(3)  // Enforces after_close or next_session delay
  publishedAt        DateTime @default(now()) @db.DateTime(3)

  @@unique([profileId, eventId])
  @@index([profileId, visibleAfter, session])
}
```

### 2.3 Additive Columns on `JournalStats`

Extend existing `JournalStats(profileId, period, trades, winRate, avgR, updatedAt)` with nullable/defaulted columns:

- `cleanDays Int @default(0)`
- `minorSlipDays Int @default(0)`
- `ruleBreakDays Int @default(0)`
- `processScorePct Decimal? @db.Decimal(5, 2)` — `cleanDays / (cleanDays + minorSlipDays + ruleBreakDays) * 100`, `null` when zero traded days.
- `currentCleanStreak Int @default(0)`
- `longestCleanStreak Int @default(0)`
- `verifiedTrades Int @default(0)` — closed trades in period where 100% of fills have `source: 'broker'`.
- `totalClosedTrades Int @default(0)`

---

## 3. Per-Field Privacy Opt-Ins & Fail-Closed Redaction Matrix

| Field / Surface | Default | User Can Opt In? | Server Behavior When `false` or Restricted |
|---|---|---|---|
| Whole profile (`visibility`) | `private` | Yes (`public`) | Non-owners receive `404 PROFILE_NOT_FOUND` (no handle-existence leak). |
| Account size / equity / buying power | **Always private** | **No** | Never queried, stored, or serialized in `/api/v2/profiles`. |
| Share quantities & notional `$` exposure | **Always private** | **No** | Never stored in `PublishedTradeRecap` or returned publicly. |
| Live open positions / armed orders / triggers | **Always private** | **No** | Rejected at publish time (`TRADE_NOT_CLOSED`); never queried on public reads. |
| Raw `$` P&L & Tilt Tax `$` (`showDollarPnl`) | `false` (private) | Yes | Fields **omitted** from JSON (not just hidden in CSS). |
| Process score (`showProcessScore`) | `false` | Yes | `processScore` block returned as `null`. |
| Rule streak (`showRuleStreak`) | `false` | Yes | `streak` block returned as `null`. |
| R-multiples (`showRMultiples`) | `false` | Yes | `avgR` on stats and `rMultiple` on recaps **omitted** (never leaked via ratios). |
| Closed-only trade recaps (`showClosedRecaps`) | `false` | Yes | `GET /:handle/recaps` returns `{ items: [], nextCursor: null, enabled: false }`. |
| Recap delay (`recapDelayMode`) | `next_session` | `after_close` \| `next_session` | Queries enforce `visibleAfter <= now`. `after_close` = session close + 15 min; `next_session` = next XNYS session open (09:30 ET). |
| Broker-Verified badge (`showBrokerVerified`) | `true` | Yes (hide allowed) | Shown only when server-derived verification is active; user can never self-grant it. |

### 3.1 Rule-Streak Semantics (Reusing `discipline.js`)

Evaluated sequentially across XNYS trading sessions (strictly decoupled from P&L):

- `clean` (traded session with zero slips and zero hard breaks): **increments** streak by `1`.
- `disciplined_wait`, `missed_trigger`, `inactive`: **preserves** current streak without incrementing.
- `minor_slip` or `rule_break`: **resets** current streak to `0`.

### 3.2 Canonical R-Multiple Provenance

Publicly surfaced R-multiples are computed from the trader's own `TradeFill` rows against the pre-trade `CalendarEventVersion.sizingInputs.riskStop` via `review.js` / `position.js`. They are **never** merged with Alpha Engine's `SetupOutcome` (`sip_official`) theoretical setup results.

---

## 4. Broker-Verified Badge Derivation (Slice 1 Integration)

The badge is **100% server-derived** from Slice 1's `BrokerConnection` and `TradeFill` records. Clients can only hide it (`showBrokerVerified: false`), never set or forge it.

### 4.1 Eligibility Inputs

1. **Active connection** on `BrokerConnection` for `profile.ownerUserId`:
   - `status === 'active'`
   - `revokedAt === null`
   - `disconnectedAt === null`
   - `lastVerifiedAt !== null`
   - `environment IN ('alpaca_paper', 'alpaca_live')`
2. **Broker-synced fills** on `TradeFill`:
   - `source === 'broker'` (paired with Slice 1's `(brokerConnectionId, externalFillId)` provenance).
   - A closed trade (`CalendarEvent`) is counted as **broker-synced** if and only if **100% of its fills** have `source === 'broker'`. Mixed manual + broker fills produce `fillSource: 'mixed'` and do **not** increment `verifiedTrades`.

### 4.2 Tier Derivation & Honest UI Labels

| Derived Tier | Condition | Exact UI Label | Notes |
|---|---|---|---|
| `none` | No active verified `BrokerConnection`, or `0` broker-synced closed trades. | *(omitted)* | Unverified profiles remain valid; no warning badge. |
| `paper_verified` | Active `alpaca_paper` connection + `>= 1` broker-synced closed trade in the last 90 days. | `Paper broker-synced · Alpaca Paper` | **Never** labelled "Live Verified" or "Real Money". |
| `live_verified` | *(Future, after `ALLOW_LIVE_TRADING` / live read-only OAuth)* Active `alpaca_live` connection + `>= 1` broker-synced closed trade in the last 90 days. | `Broker-verified · Live` | Distinct from `paper_verified`. |

### 4.3 Coverage, Staleness & Disconnect Rules

- **Coverage count:** Whenever a period summary is visible, include `verification: { tier, provider, environment, verifiedTrades, totalClosedTrades, lastSyncedAt }` so viewers see honest coverage (e.g., `14 of 18 closed trades broker-synced`).
- **Staleness:** If `lastSyncedAt` is older than 7 days while connected, keep the factual label with a muted `last synced Xd ago` note.
- **Disconnect / revoke:** When a user disconnects their broker in `/settings/connections`:
  - The profile header badge immediately drops back to `none` on the next read.
  - Already-published `PublishedTradeRecap` rows retain their immutable frozen `fillSource` and `verificationTier` as historical provenance (`synced at time of trade`).

---

## 5. Exact `/api/v2/profiles` Endpoints

All routes are mounted at `/api/v2/profiles`. Errors follow the existing v2 envelope: `{ error: { code, message, field? } }`.

### 5.1 Owner & Authenticated Endpoints (`authenticate` + `requireVerified`)

| Method & Path | Purpose | Body / Query | Response (`200` / `201`) | Key Errors |
|---|---|---|---|---|
| `GET /me` | Fetch owner's member profile, privacy settings, derived verification, and follow counts. | — | `{ data: { profile, privacy, verification, counts } }` (`profile: null` if not created) | `401` |
| `POST /me` | Create the user's single `member` profile (default `visibility: 'private'`). Validates via `profileDomain.validatePublicProfileInput` (forcing `profileKind: 'member'`). | `{ handle, displayName, headline?, philosophy?, methodologyTags? }` | `201 { data: { profile, privacy } }` | `400`, `409 HANDLE_TAKEN`, `409 PROFILE_EXISTS`, `422 RESERVED_HANDLE` |
| `PATCH /me` | Update editable profile fields via `profileDomain.validatePublicProfilePatch`. Rejects legacy agent/broadcast fields. | `{ displayName?, visibility?, headline?, philosophy?, methodologyTags? }` | `{ data: { profile } }` | `400`, `404 PROFILE_NOT_FOUND` |
| `PUT /me/privacy` | Replace per-field privacy opt-ins atomically. | `{ showDollarPnl, showProcessScore, showRuleStreak, showRMultiples, showClosedRecaps, recapDelayMode, showBrokerVerified }` | `{ data: { privacy } }` | `400`, `404 PROFILE_NOT_FOUND` |
| `POST /me/recaps` | Publish an immutable closed-trade recap from an owned closed `CalendarEvent`. Computes `rMultiple`, `pnlCents`, `fillSource`, `verificationTier`, and `visibleAfter` server-side. | `{ eventId, note? }` | `201 { data: { recap } }` | `404 EVENT_NOT_FOUND`, `409 ALREADY_PUBLISHED`, `422 TRADE_NOT_CLOSED` |
| `DELETE /me/recaps/:recapId` | Remove a published recap owned by the caller. | — | `{ data: { deleted: true } }` | `404` |
| `GET /following` | List member profiles the caller follows. | `?limit=50&cursor=` | `{ data: { items: [PublicCard], nextCursor } }` | `401` |
| `GET /following/recaps` | Chronological closed-only recap feed from followed public member profiles (privacy-redacted per author). | `?limit=20&cursor=` | `{ data: { items: [RecapCard], nextCursor } }` | `401` |
| `POST /:handle/follow` | Follow a public member profile (idempotent). | — | `{ data: { following: true, followerCount } }` | `404 PROFILE_NOT_FOUND`, `422 CANNOT_FOLLOW_SELF` |
| `DELETE /:handle/follow` | Unfollow a member profile (idempotent). | — | `{ data: { following: false, followerCount } }` | `404 PROFILE_NOT_FOUND` |

### 5.2 Public Read Endpoints (Public if `visibility = 'public'`; Owner preview if `'private'`)

| Method & Path | Purpose | Query | Response (`200`) |
|---|---|---|---|
| `GET /` | Minimal directory of public `member` profiles (no global P&L leaderboard, ordered by recent activity or alphabetical). | `?q=&tag=&verifiedOnly=false&limit=20&cursor=` | `{ data: { items: [PublicCard], nextCursor } }` |
| `GET /:handle` | Fetch redacted member profile, period stats (`30d` default), follower count, and `isFollowing`. | `?period=30d` (`30d` \| `90d` \| `YYYY-MM`) | `{ data: ProfileView }` |
| `GET /:handle/recaps` | Fetch paginated closed-only recaps where `visibleAfter <= now` (empty if `showClosedRecaps === false`). | `?limit=20&cursor=` | `{ data: { enabled, items: [RecapCard], nextCursor } }` |
| `GET /:handle/plans` | Fetch frozen post-session `PublishedPlan` entries strictly for **completed past sessions** (`session < today` or after session close + 15 min). | `?limit=14&cursor=` | `{ data: { items: [{ session, publishedAt, cards }], nextCursor } }` |

### 5.3 Example Redacted `ProfileView` Response

```json
{
  "data": {
    "handle": "alex_day",
    "displayName": "Alex",
    "headline": "Morning breakout and reclaim setups, fixed $100 risk.",
    "philosophy": "Two trades max before noon CT.",
    "methodologyTags": ["orb", "reclaim"],
    "visibility": "public",
    "isOwner": false,
    "isFollowing": true,
    "followerCount": 14,
    "verification": {
      "tier": "paper_verified",
      "provider": "alpaca",
      "environment": "alpaca_paper",
      "label": "Paper broker-synced · Alpaca Paper",
      "verifiedTrades": 14,
      "totalClosedTrades": 18,
      "lastSyncedAt": "2026-12-22T21:10:00.000Z"
    },
    "stats": {
      "period": "30d",
      "trades": 18,
      "winRate": 0.5556,
      "processScore": { "pct": 83.33, "cleanDays": 10, "minorSlipDays": 1, "ruleBreakDays": 1 },
      "streak": { "current": 4, "longest": 7 },
      "avgR": 0.42
    },
    "capabilities": {
      "showClosedRecaps": true,
      "recapDelayMode": "next_session"
    }
  }
}
```

When an opt-in is `false`:
- `showProcessScore: false` → `"processScore": null`
- `showRuleStreak: false` → `"streak": null`
- `showRMultiples: false` → `avgR` key **omitted**
- `showDollarPnl: false` → `pnlCents` / `tiltTaxCents` keys **omitted**
- `showBrokerVerified: false` or unverified → `"verification": null`

---

## 6. Single-Column UI Layout (Flat Minimal Design System)

Matches `DESIGN_SYSTEM.md` and `app/src/styles/tokens.css`:
- Single reading column (`max-width: var(--container-640)`, centered) on `--bg-canvas`.
- Flat surfaces (`--bg-surface`), `1px solid var(--border-hairline)` horizontal dividers only, `box-shadow: none`, `border-radius: var(--radius-md)` on controls only.
- Fixed-width digits (`font-variant-numeric: tabular-nums`) on every stat, date, R-multiple, coverage ratio, and follower count.
- Functional color roles only: `--accent-green` for `Clean` / `Follow` active state, `--state-amber` for `Minor slip` / paper-synced indicator note, `--state-red` for `Rule break` / validation errors.
- `6px` status dots paired with plain text labels. Zero decorative badges, avatars with glows, trophy icons, or P&L leaderboards.

### 6.1 Public / Member Profile Page (`/p/:handle`)

```text
┌────────────────────────────────────────────────────────────────┐
│ @alex_day                                  [Follow] / [Edit]   │  Band 1: Identity
│ Alex                                                           │
│ Morning breakout and reclaim setups, fixed $100 risk.          │
│ ● Paper broker-synced · Alpaca Paper  (14/18 closed trades)    │  (omitted if none/hidden)
│ 14 followers · orb · reclaim                                   │
├────────────────────────────────────────────────────────────────┤
│ 30d  ·  90d  ·  This month                                     │  Band 2: Period Summary
│                                                                │  (only opted-in cells render)
│ Trades    Process score    Clean streak    Avg R               │
│ 18        83% (10/12 d)    4 sessions      +0.42R              │
├────────────────────────────────────────────────────────────────┤
│ Closed recaps                                    next session  │  Band 3: Closed-only table
│ ────────────────────────────────────────────────────────────── │  (horizontal hairlines only)
│ 2026-12-18   NVDA   Morning Breakout   ● Clean      +1.2R  ✓   │
│ 2026-12-17   AMD    Reclaim High       ● Minor slip −0.4R  ✓   │
│ 2026-12-16   SPY    Morning Breakout   ● Clean      +0.8R  ·   │
├────────────────────────────────────────────────────────────────┤
│ Past game plans (frozen after close)                           │  Band 4: PublishedPlan list
│ 2026-12-18 · 2 planned blocks                                  │
├────────────────────────────────────────────────────────────────┤
│ Factual closed-trade records only. Not investment advice       │  Band 5: Quiet footer note
│ or a copy-trading service.                                     │
└────────────────────────────────────────────────────────────────┘
```

### 6.2 Following Feed (`/following`)

- Same `640px` single column with two hairline tabs: `Recent recaps` | `Following (N)`.
- `Recent recaps` lists chronological closed-only `RecapCard` rows separated by `1px` bottom borders (`Date · @handle · Symbol · Setup · ● Process state · [opt-in R] · [broker-synced mark]`).
- Empty state uses a quiet dashed rule box: `You aren’t following any traders yet.` + link to browse public member profiles.

### 6.3 Settings Tab (`/settings/profile` inside `SettingsLayout`)

Fits inside the existing `640px` `SettingsLayout` column with flat stacked sections:
1. **Visibility & handle** — `Private` (default) / `Public` toggle, handle, display name, headline, methodology tags (max 8).
2. **What others can see** — plain checkboxes with default labels:
   - `[ ] Process score (clean-day %)` *(off by default)*
   - `[ ] Rule streak (consecutive clean sessions)` *(off by default)*
   - `[ ] R-multiples (result relative to planned risk)` *(off by default)*
   - `[ ] Closed-only trade recaps` *(off by default)* + radio `After close` / `Next session (default)`
   - `[ ] Raw dollar P&L and Tilt Tax` *(off by default — note: account size and share counts are never shown)*
   - `[x] Show broker-synced status` *(server-derived from Slice 1; read-only preview of current tier)*
3. **Preview** — single link `Preview public view` (`/p/:handle`) showing the exact redacted output visitors see.

---

## 7. Security, Anti-Abuse & Compliance Checklist

- **Default private & zero enumeration:** Private profiles return identical `404` bodies to non-owners as nonexistent handles.
- **Fail-closed serialization:** Public DTO builders allowlist explicit keys; raw `CalendarEvent`, `TradeFill`, `BrokerConnection`, `RiskProfile`, and `User` objects are never spread into responses.
- **Closed-only enforcement:** `POST /me/recaps` rejects any block with open quantity (`openQty > 0`), missing sell fills, or an unfinished session.
- **No leaderboards / return hype:** Directory endpoints never sort by dollar P&L, win rate, or R-multiple.
- **Rate limits:** Apply standard authenticated rate limiting to `POST /me`, `POST /:handle/follow`, and `POST /me/recaps`.
- **Legacy isolation:** Zero imports from `profileViewService.js` or `publicProfiles.js`; verify with a contract test that no `platform_personality` or `agent` record is ever returned by `/api/v2/profiles`.

---

## 8. Future Implementation PR Verification Plan

1. **Unit tests (`server/test/v2/profiles.test.js`):**
   - Privacy matrix: every opt-in `false` omits the corresponding key from both profile and recap payloads.
   - Private profile returns `404` to non-owners and `200` to owner.
   - `showDollarPnl: false` omits `pnlCents` / `tiltTaxCents`; account size / share qty are never present even when `true`.
   - Broker-verified badge derivation: `none` vs `paper_verified` vs `live_verified`, mixed-fill trade excluded from `verifiedTrades`, disconnect clears header badge while preserving frozen recap provenance.
   - Delay gate: `after_close` and `next_session` hide recaps until `visibleAfter <= now`.
   - Streak rules: `clean` increments, `disciplined_wait` / `inactive` preserve, `minor_slip` / `rule_break` reset.
   - Rejects `platform_personality`, `agent`, and open trades on publish.
2. **UI tests (`app/src/v2/__tests__/profiles.test.jsx`):**
   - Renders `/p/:handle` cleanly with opted-in and opted-out states.
   - Confirms `paper_verified` always renders `Paper broker-synced · Alpaca Paper` (never "Live Verified").
   - Confirms `/settings/profile` privacy checkboxes default to private/off for P&L, score, streak, R, and recaps.
3. **ESLint + Vite build + full server/app suite pass.**
