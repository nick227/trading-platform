# /alpha-engine content standard

Every tab uses the same layout and the same sentence shapes. Check new copy against this list.

## Layout (every tab, in this order)

1. **Question** (`TabIntro question`): why the tab exists, as a plain question of 7 words or fewer, ending in "?".
2. **Answer** (`TabIntro value` + `answer`): a number first, then one sentence of 14 words or fewer.
3. **Sections** (2 to 4): a title of 2 or 3 words in sentence case, then a note of one sentence of 14 words or fewer
   saying what the section shows.
4. **Technical details** (`Details`): collapsed, always last. Method names, IDs, statistics and raw engine fields
   go here and nowhere else.

## Words

| Say | Not |
|---|---|
| trading day, Dec 1 | session, market_session, 2026-12-01 (outside Technical details) |
| weekly range | 80% range, quantile band (explain once: "the price ends the week inside it 8 weeks in 10") |
| unseen data | holdout, out-of-sample |
| being tested | shadow, experimental |
| out of date | stale |
| done, partly done, failed, not run | succeeded, partial, HEALTHY, completed |
| last report | status file |
| right N% of the time | hit rate |
| no edge | not supported, no_proven_edge |

- Labels: 4 words or fewer. Numbers carry units ("390 MB", "1,112 ranges").
- No judgement words (calm, quiet, strong, weak). Show the number instead.
- No abbreviations outside Technical details (IC, CI, p, VIX is fine as a proper name).
