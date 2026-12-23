# Counsel redline: read-only broker sync, unplanned imports, member profiles

**Status:** proposed text only. Not legal advice. Do not paste onto the live pages until securities counsel reviews this packet.

**Pages in scope (current `main` @ `df8b61b6`):**

- `app/src/pages/DisclosuresPage.jsx` (`/disclosures`)
- `app/src/pages/TermsPage.jsx` (`/terms`)
- `app/src/pages/PrivacyPage.jsx` (`/privacy`)

This file does not edit those pages. Each section quotes the **before** string exactly, then the proposed **after** string.

Related counsel packet: `PARTNER_APPLICATIONS_AND_RIA_BOUNDARY.md` §5 (RIA / broker-dealer boundary). Working brand: CadenceDesk.

**Product facts these drafts assume (release with read-only sync, before any execution release):**

- Optional broker links: Alpaca Paper, Alpaca Live (read), Schwab commercial OAuth, SnapTrade.
- OAuth / tokens encrypted at rest (AES-256-GCM). Broker passwords are never collected.
- Sync imports executions, positions, and open orders for journaling and daily loss-limit tracking.
- Fills that do not match a planned calendar block are stored as `UNPLANNED_BROKER` imports.
- A mental stop is invisible to the broker. The product may ask the user to acknowledge “I use a mental stop.”
- Member profiles are opt-in, Broker-Verified only when closed trades come from a linked broker, show R-multiples rather than raw dollars by default.
- **Order execution remains disabled.** CadenceDesk does not place, route, modify, or cancel brokerage orders in this release.

---

## Questions for counsel (send with the redlines)

1. Does optional read-only OAuth fill sync, with no order routing, change federal or state broker-dealer or adviser analysis for a flat SaaS planning tool?
2. Is “Broker-Verified” acceptable for closed-trade R-multiples on an opt-in public profile, or should the badge be limited to “Imported from your broker”?
3. Are `UNPLANNED_BROKER` imports and a recorded “I use a mental stop” acknowledgment sufficient disclosure that the platform cannot see or enforce a mental stop?
4. Should raw dollar P&amp;L on a public profile require a separate opt-in from R-multiples?
5. Confirm the future-execution sentence: users must be told that linking a broker today does not authorize later order routing without a new consent.

---

## A. Disclosures — `DisclosuresPage.jsx`

### A1. Nav anchors

**Before**

```text
What it is not
Morning setups
Ask AI boundaries
Data labels
Risk notice
```

**After**

```text
What it is not
Morning setups
Ask AI boundaries
Data labels
Broker sync
Member profiles
Risk notice
```

### A2. “What CadenceDesk is not” — execution sentence

**Before**

```text
It does not place, route, modify, or cancel live brokerage orders in version 1.
```

**After**

```text
It does not place, route, modify, or cancel brokerage orders. Order execution remains disabled until a future release, and linking a broker does not turn execution on.
```

Keep the other three bullets in that list unchanged (not a broker-dealer or investment adviser; no custody; no pooling of broker-authenticated market data).

### A3. New section after “Honest data and feed labels” — broker sync

**Before**

```text
(no Broker sync section; the only sync sentence is under “Risk notice and future read-only sync”)
```

**After** (new `<section id="sync">`)

```text
Read-only broker sync

You may optionally link Alpaca Paper, Alpaca Live, Charles Schwab, or a SnapTrade-supported broker. Linking uses the broker’s OAuth or connection flow. CadenceDesk never asks for your broker password.

A linked connection is read-only. CadenceDesk may read account identifiers, balances, positions, open orders, and executions so your journal, daily loss limits, and session review can use what actually filled. CadenceDesk does not send orders to the broker.

OAuth access tokens, refresh tokens, and any legacy API secrets are encrypted at rest and stored only for your user account. Disconnecting a broker wipes those stored secrets.

Imported fills that do not match a planned calendar block are recorded as unplanned broker imports. They can still count toward your daily loss limit. They are not treated as a planned trade.

A broker can show a protective stop only when a stop, stop-limit, or bracket/OCO order is working at the broker. A mental stop is invisible to the broker and to CadenceDesk. If you rely on a mental stop, the product may ask you to acknowledge “I use a mental stop.” That acknowledgment is a record of what you said. It is not a broker order and it is not protection.

Pending securities counsel review: confirm read-only fill sync and unplanned-import handling do not change federal or state registration analysis.
```

### A4. New section — member profiles

**Before**

```text
(no member-profile section)
```

**After** (new `<section id="profiles">`)

```text
Opt-in member profiles

Member profiles are off until you publish one. You choose whether a profile is private or public.

A Broker-Verified profile may show closed trades only. Open positions are not published. The default public figures are R-multiples and process facts, not raw dollar profit or loss. Raw dollar amounts stay private unless you separately opt in to show them.

Broker-Verified means the closed fills on that profile were imported from a linked broker connection. Manually typed fills are not Broker-Verified. Setup track records published by CadenceDesk are impersonal rule results; they are not your personal trading results.

Pending securities counsel review: confirm public closed-trade R-multiples and the Broker-Verified label.
```

### A5. Risk notice heading and future-sync paragraph

**Before** — heading

```text
Risk notice and future read-only sync
```

**After** — heading

```text
Risk notice
```

**Before** — first paragraph (keep)

```text
Day trading US stocks and ETFs carries substantial risk of loss. You remain solely responsible for every order placed at your broker.
```

**Before** — second paragraph

```text
Optional future read-only broker OAuth sync imports executions solely for personal journaling and daily loss-limit tracking. Pending securities counsel review: confirm read-only fill sync does not change federal or state registration analysis.
```

**After** — second paragraph

```text
If you link a broker, read-only sync imports executions for personal journaling and daily loss-limit tracking. You must still monitor open orders and positions in the broker’s own platform. Order execution in CadenceDesk remains disabled until a future release. Pending securities counsel review: confirm read-only fill sync does not change federal or state registration analysis.
```

### A6. Page description (optional, if counsel wants the header to mention sync)

**Before**

```text
Plain-English description of what CadenceDesk provides, what it does not provide, and which items remain under review by securities counsel prior to public launch.
```

**After**

```text
Plain-English description of what CadenceDesk provides, what it does not provide, how optional read-only broker sync works, and which items remain under review by securities counsel prior to public launch.
```

---

## B. Terms — `TermsPage.jsx`

Current page is an eight-section outline. Proposed replacements keep the same numbering and add three sections after §2, then renumber. Counsel may prefer to keep eight sections and fold the new text into §§2, 4, and 6. Both shapes are below; **preferred after** is the expanded outline.

### B1. Preferred after: expanded outline

**§2 Software-only service — Before**

```text
CadenceDesk provides self-directed planning, alerting, and journaling software. It does not provide brokerage execution, investment advice, tax advice, or legal advice.
```

**§2 — After**

```text
CadenceDesk provides self-directed planning, alerting, and journaling software. It does not provide brokerage execution, investment advice, tax advice, or legal advice. Order execution remains disabled until a future release.
```

**New §3 Optional read-only broker connections — After** (insert; later sections shift by +1, then +2 more inserts)

```text
You may optionally link Alpaca Paper, Alpaca Live, Charles Schwab, or a SnapTrade-supported broker through that provider’s authorization flow. You authorize CadenceDesk to read account, position, order, and execution information for your own linked account. You do not authorize CadenceDesk to place, route, modify, or cancel orders. We may suspend or refuse a connection that requests trading permission. Disconnecting a broker ends further reads and deletes stored tokens for that connection.
```

**New §4 Unplanned imports and mental stops — After**

```text
Executions imported from your broker that do not match a planned calendar block are stored as unplanned broker imports and may affect your daily loss-limit tracking. CadenceDesk cannot see a mental stop. If you acknowledge that you use a mental stop, that acknowledgment records your statement only. It does not create a broker order. You remain solely responsible for orders and protective stops at your broker.
```

**§4 Market data and non-redistribution — Before** (becomes §6 if inserts are kept)

```text
You may not scrape, pool, resell, or redistribute quotes, bars, or setup feeds displayed inside the workspace. Any broker OAuth connection you link is strictly for your own authenticating account.
```

**After**

```text
You may not scrape, pool, resell, or redistribute quotes, bars, or setup feeds displayed inside the workspace. Any broker OAuth or SnapTrade connection you link is strictly for your own authenticating account. Tokens and secrets from that connection are stored encrypted and are not shared with other users.
```

**New section Opt-in member profiles — After**

```text
Member profiles are optional and private until you publish them. If you publish a Broker-Verified profile, you instruct CadenceDesk to show closed trades only, using R-multiples by default. Raw dollar results stay private unless you opt in to show them. You may unpublish a profile. Broker-Verified figures require a linked broker import; they are not a CadenceDesk endorsement of future results. You are responsible for what you choose to publish.
```

**§6 Service availability — Before**

```text
Alerts depend on live market data feeds and network delivery. Always monitor open orders and positions directly inside your brokerage platform.
```

**After**

```text
Alerts and broker sync depend on live market data, broker APIs, and network delivery. Sync can lag, fail, or require you to reconnect (Schwab refresh authorization expires on a short broker-imposed cycle). Always monitor open orders and positions directly inside your brokerage platform. CadenceDesk order execution remains disabled until a future release.
```

**§7 Termination — Before**

```text
You may delete your account anytime from Account settings. Accounts that violate these terms or security rules may be suspended.
```

**After**

```text
You may disconnect a broker or delete your account anytime from settings. Disconnecting a broker deletes stored tokens for that connection. Deleting your account revokes sessions and broker tokens and queues removal of personal data, subject to records we must keep for security or law. Accounts that violate these terms or security rules may be suspended.
```

Unchanged unless counsel edits them: §1 eligibility, subscriptions (currently §3), acceptable use (currently §5), limitation of liability (currently §8). Update the visible numbers if sections are inserted.

### B2. Compact after (if counsel wants to keep eight sections)

Fold B1 new §3 and §4 into current §2, fold profiles into current §2 or §5, and use the §4 / §6 / §7 **After** strings above in the current §4 / §6 / §7 slots.

---

## C. Privacy — `PrivacyPage.jsx`

### C1. §1 Data we collect

**Before**

```text
We store account details (email, name, password hash), preferences (display time zone, alert settings), watchlist symbols, risk rules, trade plans, manual fills, check-ins, and basic session security metadata such as browser label and IP address.
```

**After**

```text
We store account details (email, name, password hash), preferences (display time zone, alert settings), watchlist symbols, risk rules, trade plans, manual fills, check-ins, and basic session security metadata such as browser label and IP address. If you link a broker, we also store connection metadata (provider, paper or live environment, broker account identifier, granted scopes, token expiry times, connection status) and imported broker records needed for journaling and daily loss limits, including executions, positions, open orders, unplanned broker imports, and any “I use a mental stop” acknowledgment you submit. If you opt in to a member profile, we store the profile fields you publish and the closed-trade figures you choose to show.
```

### C2. §2 Broker OAuth tokens and quotes

**Before**

```text
OAuth tokens are encrypted at rest and scoped strictly to your user account. We never collect or store your broker password. Quotes fetched using your OAuth token are never written to shared tables or shown to any other user.
```

**After**

```text
Broker OAuth tokens, SnapTrade connection secrets, and any legacy API secrets are encrypted at rest (AES-256-GCM) and scoped strictly to your user account. We never collect or store your broker password. We use those credentials only to read the linked account for your journaling and risk tracking, or, in a later quotes release, to fetch quotes for your own session. Quotes fetched using your credentials are never written to shared tables or shown to any other user. Disconnecting a broker wipes the stored secrets for that connection. Schwab refresh authorization expires on the broker’s cycle; we store the expiry time so we can ask you to reconnect. Order execution remains disabled until a future release; stored tokens are not used to place orders.
```

### C3. New section — unplanned imports, mental stops, profiles

**Before**

```text
(no section)
```

**After** (insert as new §3; current §§3–6 become §§4–7)

```text
Unplanned imports, mental-stop acknowledgments, and profiles. Unplanned broker imports are stored on your account like other fills. A mental-stop acknowledgment stores the time and the statement you confirmed; it does not store a broker stop order that does not exist. Member profiles are private by default. If you publish, we show only the fields you opt in to show. Closed-trade R-multiples may appear on a Broker-Verified public profile; raw dollar profit and loss stay private unless you opt in to show dollars.
```

### C4. §5 Export and deletion (number shifts if C3 is inserted)

**Before**

```text
You can export your records as JSON or CSV and delete your account anytime from Account settings. Deletion revokes active sessions and broker tokens immediately and queues personal data removal.
```

**After**

```text
You can export your records as JSON or CSV, disconnect a broker, unpublish a member profile, and delete your account anytime from Account settings. Disconnecting a broker deletes stored tokens for that connection. Unpublishing a profile removes it from public view. Deletion revokes active sessions and broker tokens immediately and queues personal data removal, including imported broker records and profile publications, subject to records we must keep for security or law.
```

### C5. §6 Sub-processors and contact

**Before**

```text
The final public list of hosting, email delivery, error monitoring, AI API, billing, and broker-sync vendors will be published before general availability. Contact: support@cadencedesk.app.
```

**After**

```text
The final public list of hosting, email delivery, error monitoring, AI API, billing, and broker-sync vendors will be published before general availability. Broker-sync vendors may include Alpaca, Charles Schwab, and SnapTrade when those connections are enabled. Contact: support@cadencedesk.app.
```

Ask AI handling and cookies sections stay unchanged unless counsel edits them.

---

## D. Cross-page consistency checklist (after counsel markup)

- [ ] Every page that mentions broker linking also says execution remains disabled until a future release
- [ ] No page says CadenceDesk can see or enforce a mental stop
- [ ] No page says manual fills are Broker-Verified
- [ ] Public profile copy says closed trades only, R by default, raw dollars private by default
- [ ] Privacy lists encrypted token storage and disconnect wipe
- [ ] Terms say the user still monitors the broker’s own platform
- [ ] Disclosures keep the amber “pending securities counsel review” notes until counsel clears them
- [ ] Live JSX is updated only after this redline is accepted; this docs PR does not change the pages

---

## E. Out of scope for this redline

- Ask AI “Take / Wait / Skip” wording (already on `/disclosures`; separate counsel item)
- Publisher’s exclusion for morning setups
- A future order-execution release (requires a new consent, new Terms section, and a new privacy purpose)
- Marketing site copy outside these three pages
