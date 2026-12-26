# Release hardening — PR #473 (cockpit v3)

Started 2026-12-25. Each finding: root cause → fix → regression test → commit. Status: ✅ fixed · 📌 external / documented.

## Checklist

| # | Area | Status |
|---|---|---|
| H1 | Alpha Engine compatibility: versioned contracts, CI-checkable without a sibling checkout | ✅ |
| H2 | Deterministic lifecycle harness (replay, controlled clock) | |
| H3 | Independent research-integrity trace (AE → API → DB → UI) | |
| H4 | Second UX pass: desktop / tablet / phone, first-time user | |
| H5 | Efficiency measurements, before / after | |
| H6 | Partner readiness: schema, timeouts, malformed replies, isolation, prompt injection | |
| H7 | Removed-legacy audit: orphaned routes, imports, CSS, jobs, schema | |
| H8 | Adversarial review | |
| H9 | Final gate: tests, CI, UAT, safeguards | |

## H1 Alpha Engine compatibility

**Failing test.** `test/clients/engineOutputs.test.js` failed when `alpha-engine` was checked out beside TP; CI skipped it.

**Root cause.** The desk's own Alpha Engine reads (`fetchDayplan`, `fetchSetupOutcomes`, `fetchEarnings`) sit outside `engineClient`, so they were never part of TP's output map. Alpha Engine had declared their outputs (`daytrade_dayplan`, `daytrade_setup_outcomes`, `daytrade_earnings`, `daytrade_setup_replays`, `intraday_bars`), and TP's snapshot was missing all five. So the cockpit's most important integration had no contract on TP's side, and the only check ran on one developer's machine.

**Real compatibility problem found.** Alpha Engine's status rule is that experimental outputs never feed application paths, and `daytrade_dayplan` and `daytrade_setup_outcomes` are `experimental`. TP now declares the desk's use of them as **display**: suggestions and alerts a person acts on, plus SHADOW records that never reach a broker. A test refuses to declare them as application use. Automation (intent `auto`) must not act on them until Alpha Engine promotes the day plan (alpha-engine `docs/contracts/OUTPUTS.md` §5); this is recorded in `engineOutputs.js`.

**Fixes.**
- `scripts/contracts/record_alpha_engine.py` records the contracts with Alpha Engine's own code: synthetic bars, no network, no production data. Output is deterministic; two runs give identical bytes. It writes `server/test/fixtures/alpha-engine/`:
  - `outputs.v1.json`: the inventory, plus the day-trading universe, the menu and the earnings window, with the Alpha Engine commit it was recorded from.
  - `dayplan.v1.json`
  - `setup-outcomes.v1.json`
  - `earnings.v1.json`
- `V2_ENGINE_FETCHES` in `engineOutputs.js` names each desk read with its contract version, endpoint, outputs and use. `dayplanIngest.js` and `marketContext.js` take their version constants from it, so there is one source.
- `test/clients/alphaEngineContracts.test.js` runs in CI with no sibling checkout. It checks:
  - the inventory snapshot equals the recording;
  - the universe and menu match (otherwise earnings would 422 for every stock);
  - the "None in 90 days" wording matches the 90-day window;
  - the recorded payloads parse, contain no look-ahead and render without NaN or invented prices;
  - unknown versions are refused.
- The sibling-checkout test now compares the **recording** to the live inventory and tells you to re-record when they differ.

**Defects the contract tests exposed.**
- `ingestOutcomes` stored the planned entry as `entryPrice` for setups that never triggered (`o.fill ?? o.entry`). Now it stores no entry price without a trigger.
- The "In past tests" line said "No test results" for a setup tested on 34 days that never traded. It now says so plainly.
- At micro risk the track record rounded $0.20 to "+$0"; amounts under $10 now show cents.

**Known naming difference (kept).** Alpha Engine labels outcomes `basis: "sip_final"`; TP stores them under `sip_official`, which is part of its unique key. Renaming would duplicate rows, so it is left as is and noted here.
