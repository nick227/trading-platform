# Alpha Engine integration: manual verification (P3, P7)

These checks replace the background monitors used during the P0–P8 roadmap. Run them by hand after a session
completes. They only read data: none of them changes simulation, research or schedule state.

`D` is the public Alpha Engine API on the production (`staging`) TradeLoom service:

```sh
D=https://tradeloom-api-staging.up.railway.app/api/alpha-engine/public
```

The same data is on the Admin → Alpha Engine page (Sessions, Schedule, Evidence usage).

## P3: evidence provenance after a research run

Research runs at 00:30 UTC (7:30 PM ET), after the session it serves. Check the next morning.

**1. Did the research jobs run, and what did they record?** Both jobs should show the expected session. The
status is one of `completed`, `gave_up`, `skipped` (with a reason) or `failed`.

```sh
curl -s "$D/schedule" | python3 -c "
import json,sys; j=json.load(sys.stdin)['data']['jobs']
for k in ('original_source_research','research_workflows','regime_timing_shadow'):
    for r in j[k]['recentRuns'][:2]: print(k, r['session'], r['status'], r.get('reason'), r['startedAt'])"
```

**2. Was the evidence offered and cited?** Per session: total citations, and how many came from Alpha Engine
(`alphaEngine`), from the original-source analysts (`originalSource`) and from inference. The per-output table
shows offered, cited, declared and observed counts. Outputs with no use show as zero.

```sh
curl -s "$D/usage?sessions=3" | python3 -c "
import json,sys; d=json.load(sys.stdin)['data']
for s in d['sessions']: print(s['session'], s['citations'])
for k,v in d['outputs'].items():
    if v.get('offered') or v.get('cited'): print(k, 'offered', v['offered'], 'cited', v['cited'], 'last', v.get('lastCited'))"
```

**3. Optional: the raw run rows.** Run this with Railway CLI access. It prints each scheduled run since a
date, with its details.

```sh
railway ssh --service tradeloom-api "sh -c 'cd /app/server && node --input-type=module -e \"
import { PrismaClient } from \\\"@prisma/client\\\"; const p = new PrismaClient();
const rows = await p.scheduledJobRun.findMany({ where: { startedAt: { gte: new Date(\\\"2026-12-09T00:00:00Z\\\") } }, orderBy: { startedAt: \\\"asc\\\" } });
for (const r of rows) console.log(r.jobId, r.session, r.status, r.reason, r.startedAt.toISOString());
await p.\\\$disconnect()\"'"
```

**Pass:**
- `research_workflows` has a run for the session, with a recorded outcome.
- `original_source_research` ran without waiting for Alpha Engine's readiness.
- The usage report shows offered and cited counts for that session.

## P7: session-close cache (#358)

Before #358, the worker read `getSessionClose` about 1,100 times an hour (8,402 by 07:41 UTC on 2026-12-08). With
the cache, it reads each symbol's close once per session and cache window. Compare full days:

```sh
curl -s "$D/usage" | python3 -c "
import json,sys
for x in json.load(sys.stdin)['data']['observed']['days'][-4:]:
    m=x['byMethod']; print(x['day'], 'getSessionClose', m.get('getSessionClose'), 'getDailyBars', m.get('getDailyBars'))"
```

**Pass:**
- A full day after the deploy (2026-12-09 or later) shows about 1,500–2,000 `getSessionClose` reads, against
  7,000–8,000 before. Measured on 2026-12-09: about 80 an hour (863 by 11:23 UTC), against about 1,100 an hour
  before, a cut of about 88%. Each symbol's close is still re-read once per 10-minute cache window, so the
  count doesn't fall to one read per symbol per session.
- `errors` stays near zero.
- Simulated fills keep happening. They are on the Admin → Fleet page and in each bot's orders.

The unit test `server/test/unit/replayCloseCache.test.js` checks that results are identical with and without the
cache.

## P8.5: deprecated routes

`/api/alpha-engine/public/stock/:ticker` and `/my-stocks` log `deprecated Alpha Engine route called`. After an
observation window with no such log lines, remove them using the P5 checks.

```sh
railway logs --service tradeloom-api | grep "deprecated Alpha Engine route called"
```
