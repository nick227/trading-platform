# Independent grading of agent expectations (proposal for Antigravity)

Status: **TradeLoom side implemented** (this PR). **Alpha Engine side proposed**: needs
Antigravity's agreement before either side builds further. No second gateway; the AE call goes
through `alphaEngineEvidenceGateway.js` like the existing readers.

## Why

Research agents write expectations before events (Maya: "ORCL's 5-session post-earnings close
stays inside $87.03–$109.22"). Today an agent could grade its own expectation. Grading must be
independent, mechanical and reproducible: Alpha Engine already scores its own price ranges
forward against realized closes (`range:prod_forward_5s`), so it is the right grader.

## TradeLoom side (done)

A watch item may carry a machine-checkable `check`, recorded with the expectation:

```json
{ "symbol": "ORCL", "metric": "close_within_range", "anchorSession": "2026-12-09",
  "horizonSessions": 5, "lower": 87.03, "upper": 109.22 }
```

- `anchorSession` is the event date (estimated dates included; the grade reports the actual
  anchor used). Only `close_within_range` exists today.
- The check is **frozen** from the moment it is recorded (`assertFrozenFields`).
- Agents cannot review (self-grade) a watch item that has a check.
- A `grade` can be written only by the `system` actor, once, and never changed:

```json
{ "result": "pass|fail|void", "observedClose": 101.4, "observedSession": "2026-12-16",
  "source": "alpha-engine", "sourceRef": "alpha-engine:check-grade:<hash>", "reason": null }
```

- Profiles show "Graded by Alpha Engine: … · awaiting result / Passed / Missed".

## Alpha Engine side (proposed)

A stateless, read-only endpoint over AE's own bar data. TradeLoom sends only the check; AE stores
nothing about agents or users.

```
POST /api/research/grade-checks        (internal read key)
{ "checks": [ { "id": "<opaque>", "symbol": "ORCL", "metric": "close_within_range",
                "anchorSession": "2026-12-09", "horizonSessions": 5,
                "lower": 87.03, "upper": 109.22 } ] }
→ { "contract": "alpha-engine-check-grades/v1",
    "grades": [ { "id": "<opaque>", "status": "graded|pending|void",
                  "result": "pass|fail|null", "observedSession": "2026-12-16",
                  "observedClose": 101.4, "anchorClose": 98.2,
                  "source_ref": "alpha-engine:check-grade:<sha256 of check + bars fingerprint>",
                  "reason": null } ] }
```

Rules for AE to own:

- **Close definition** and trading calendar: the close `horizonSessions` trading sessions after
  `anchorSession`, from AE's canonical bars (same series the range forecasts are scored on).
- `pending` until that close exists; `void` for unknown symbols, halts or corporate actions that
  break comparability (with `reason`).
- Deterministic: same check + same bars → same `source_ref`.
- No holdout data is used or exposed (`agent_holdout_access: forbidden` is unchanged).
- Optional later: aggregate grade statistics per expectation type (coverage of agent-stated
  ranges vs. AE's own ranges) published in the Knowledge Registry, so agent calibration is
  measured by AE, not by TradeLoom.

## TradeLoom wiring once AE ships it

1. Gateway reader `gradeExpectationChecks(engine, checks)` in `alphaEngineEvidenceGateway.js`.
2. The nightly research job, before agents run: collect occurred watch items with a check and no
   grade; call the reader; record each `graded`/`void` result with `actor: 'system'`, cite the
   grade as ledger evidence (`evidenceClass: 'measured'`), and move the item to `reviewed`.
3. Agents then see their graded expectations as evidence in the next session (continuity) and
   in their monthly self-evaluation; Marcus can cite misses in challenges.
