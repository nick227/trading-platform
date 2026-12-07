# 08. PoC Roadmap

**Owners:** Product, Design, Engineering  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Window:** Four one-week sprints. Phase 2 and Phase 3 start only after the PoC acceptance in doc 01 passes.

The work stays in `trading-platform`: Fastify, Prisma, MySQL, Vite + React. No second stack. No Alpha Engine call. No LLM call. No Redis use by the desk. Recommendation rows, publications, and SEC or fundamental studies stay off the desk in every phase of this epic.

---

## 1. Weeks

### Week 1 — Schema, presets, packs

- Prisma migration for the six desk models in doc 04, including the `User` relation and no other platform foreign keys.
- `playbookPresets`, `db:seed:base`, `db:seed:demo`, `db:reset:demo`, `db:verify`.
- Low-fidelity layouts for Morning Brief, Live Desk, and Post-Session Audit, including the desk candlestick's levels and badges (doc 05).

**Exit.** `db:reset:demo` and `db:verify` pass. Design and product sign the three views, the candlestick marks, and the vocabulary in doc 01.

### Week 2 — Replay adapter and engines

- `ReplayPackAdapter` and the canonical types in doc 03.
- `MorningBriefEngine`, `HourlyCadenceEvaluator`, `FiveMinuteGateEngine`, `StandDownMachine`.
- Tests: two runs of each pack produce the same routing, gate statuses, and stand-down reason.

**Exit.** `pack_01`–`pack_04` match doc 06. A test fails if the run touches an Alpha Engine client or an LLM client.

### Week 3 — Desk UI, candlestick, and stand-down

- Account-menu entry **Session desk** at `/session-desk`.
- `PRODUCT_UNIFICATION.md` updated in that same change.
- Morning Brief and Live Desk, bound to `SessionSnapshotDTO`, including the replay stepper and the desk candlestick (pack bars, bar under review, zone, invalidation, value area, gamma levels when present, provenance badges).
- The checklist stays the decision. A mark that disagrees with a stored gate is corrected to the stored levels.
- Stand-down closes new-risk actions and names the rule.

**Exit.** A person can lock `pack_01`'s plan, see those levels on the figure, step bars, read the four gates, and reach stand-down on `pack_03`. The figure is absent from stock and research pages.

### Week 4 — Audit and acceptance

- Process versus rule-violation counts, skipped setups, hypothetical R labelled Hypothetical.
- Dry-run of all four acceptance checks in doc 01.

**Exit.** The dry-run passes. The desk has written no portfolio, bot, or execution rows.

## 2. RACI

R = responsible, A = accountable, C = consulted, I = informed.

| Work | Product | Design | Backend | Frontend |
|---|---|---|---|---|
| Scope and acceptance (doc 01) | A / R | C | C | C |
| Playbook thresholds (doc 02) | A | I | R | I |
| UX, desk candlestick, and unification note (doc 05) | C | A / R | I | C |
| Schema, packs, verify | C | C | A / R | C |
| Engines and replay adapter | I | I | A / R | I |
| Three views | C | C | C | A / R |
| Disclaimers (doc 07) | A / R | C | C | I |
| Acceptance dry-run | A / R | R | R | R |

## 3. Risks

| Risk | Mitigation in this plan |
|---|---|
| The desk candlestick grows indicators, a footprint, or a second home on research pages | Decision 8. Week 3 exit checks the figure's marks and that stock and research pages do not render it. |
| A daily regime or a model paragraph sneaks into routing | Week 2 test bans Alpha Engine and LLM clients. Routing inputs are pack fields (doc 02). |
| Fixture GEX is described as evidence | Badge `naive` and `REPLAY`. Hypothetical R is labelled. No research export in the PoC. |
| Demo data depends on a vendor quota | The four packs are the only feed. |

## 4. After acceptance

Not scheduled inside the four weeks.

**Phase 2 — one labelled fact.** On the Morning Brief, a secondary line may show `getRegime` for SPY or QQQ with `asOf` (`risk_on` or `risk_off`, close versus the 200-day average). The line does not change playbook pills, gates, invalidation, or stand-down. `GET /api/performance/regime` and `GET /api/consensus/signals` stay unused.

**Phase 3 — paraphrase of stored fields.** After the lock exists, a narrator may restate stored snapshot fields. Any mismatch with those fields drops the paraphrase. The desk candlestick already ships in Week 3. Research citation charts stay unchanged. Footprint rendering stays outside the product. Recommendations, publications, and fundamentals stay off the desk.

**Research export.** A body of real sessions can be proposed later as an experimental finding. `pack_01`–`pack_04` do not qualify.
