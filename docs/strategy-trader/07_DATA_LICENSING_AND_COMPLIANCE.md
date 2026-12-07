# 07. Data Licensing, Compliance, and Disclaimers

**Owners:** Product and Operations, with Engineering  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Purpose:** Keep the PoC inside replay fixtures, and state the rules that apply before any live feed exists.

---

## 1. What the desk is

The Session Desk is a personal process tool. It checks a locked plan against replay telemetry and records what the user logs. It does not give personalized investment advice, does not recommend a position size, and does not send orders.

Journal trades are the user's records. They are not broker fills and they are not paper-simulator fills. Skipped-setup R is hypothetical and is labelled that way wherever it appears.

The Morning Brief lock and the stand-down screen show a short disclosure: replay fixtures are for process practice; futures and related markets can lose more than the amount budgeted on the session profile. The PoC has no path that places live capital from a fixture.

## 2. PoC data

Weeks 1–4 read `ReplayPack` rows seeded in the platform database. They do not call a market-data vendor, Alpha Engine, or an LLM. There is nothing to redistribute.

Packs may use an MNQ price scale. That scale is a fixture. It is not a CME entitlement and it is not a claim that the desk is connected to a futures exchange. `isReplay` is true on every pack. The UI badge is `REPLAY`.

Naive GEX levels ship inside the pack with `calculationType: "naive"`. The UI shows `naive`. Those levels are not a production calculation and are not sent to Alpha Engine.

## 3. Rules before any later feed

These apply only when a post-PoC change introduces a provider. They are not Week 1–4 work.

| Feed | Rule before anyone else can see it |
|---|---|
| Equity or ETF REST/WebSocket | Obey the vendor's rate limits and license. A personal or free key is limited to local development. Displaying it to other users requires the vendor's redistribution license. |
| Crypto trades used as a stand-in for index order flow | `isProxy: true` on every snapshot, and the badge `PROXY`, so the tape cannot be read as CME. |
| CME futures, OPRA, or a commercial GEX product | A paid license or a licensed pass-through, in place before the feed is enabled. No scraping and no paywall bypass. |

Every bar, footprint, and GEX snapshot keeps `DataMetadata` (`isDelayed`, `isProxy`, `isReplay`, `provider`). The strip shows the matching badge. A delayed or proxy snapshot is never presented as a live executable price.

## 4. Audit integrity

The locked plan and the stand-down reason are append-only. A re-seed of demo data replaces demo slugs in local and test databases. It is not a path for editing a user's locked session in place.

The desk does not write research findings. Promoting an audit to an experimental finding waits on a real sample and a separate decision (doc 01, decision 5).
