// GET /api/public/status — public, no login: XNYS session state and the health of core feeds and jobs.
// No user or account data. Feeds the app shell's /status page.
import prisma from '../loaders/prisma.js'
import { feedHealthView } from '../v2/feedHealth.js'
import { simulationSession, simulationSessionDateAt, nextSimulationOpeningAfter } from '../execution/simulation/calendar.js'

const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function sessionState(now = new Date()) {
  const date = simulationSessionDateAt(now)
  const cal = simulationSession(date)
  let state = 'Closed'
  if (cal && now < new Date(cal.openAt)) state = 'Pre-market'
  else if (cal && now < new Date(cal.closeAt)) state = cal.earlyClose ? 'Open (half day)' : 'Open'
  else if (cal) state = 'Closed for the day'
  let next = null
  try { next = nextSimulationOpeningAfter(now) } catch { next = null }
  return { date, state, nextOpen: next?.openAt ? NY.format(new Date(next.openAt)) : null }
}

/** Public component list from the feed-health view (pure, for tests). */
export function statusComponents(view) {
  const run = view.runs?.[0] ?? null
  const ws = view.live.checks.find((c) => c.id === 'iex_stream')
  const hb = view.live.checks.find((c) => c.id === 'worker_heartbeat')
  const core = view.live.checks.find((c) => c.id === 'core_streaming')
  return [
    { name: 'Web App and API', state: 'Operational', note: 'This page is served by the API' },
    { name: 'Live Quote Stream (Beta IEX)', state: !view.marketOpen ? 'Market closed' : ws?.ok && core?.ok ? 'LIVE' : ws?.ok ? 'Degraded' : 'NO FEED',
      note: view.marketOpen ? `${view.live.counts.streamed} / ${view.live.counts.limit} streamed · ${view.live.counts.overflowCount} polled every 15 s` : 'Streams during regular hours' },
    { name: 'Price Worker', state: hb?.ok ? 'Operational' : 'Down', note: hb?.detail ?? 'Worker heartbeat' },
    { name: 'Feed Health Check', state: run ? (run.status === 'completed' ? 'Completed · pass' : run.status === 'failed' ? 'Failed' : run.status) : 'Pending',
      note: run ? `Last run ${NY.format(new Date(run.startedAt))} ET${run.reason ? ` · ${run.reason}` : ''}` : 'Runs 10 min after the open and 10 min before the close' },
  ]
}

export default async function publicStatusRoutes(app) {
  app.get('/', async () => {
    const view = await feedHealthView(prisma)
    return { data: { session: sessionState(), components: statusComponents(view), incidents: [] } }
  })
}
