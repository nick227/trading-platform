import { useSection } from './useSection'
import { loadRunLog } from './data'
import { Section } from './parts'

const hhmm = (iso) => new Date(iso).toISOString().slice(11, 16)
const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
function took(a, b) {
  const s = Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`
}
const bad = (st) => st.status === 'failed' || st.failed > 0

export default function LastNightTab() {
  const run = useSection(loadRunLog, [])
  return (
    <Section id="run" title="Last night's run" state={run}
             aside={run.data ? <span className="aep-aside">{day(run.data.session)} · {hhmm(run.data.startedAt)}–{hhmm(run.data.finishedAt)} UTC · {took(run.data.startedAt, run.data.finishedAt)}</span> : null}>
      {(r) => (
        <ol className="aep-timeline">
          {r.stages.map((st) => (
            <li key={st.stage} className={`aep-timeline__item${bad(st) ? ' is-bad' : ''}`}>
              <time className="aep-timeline__time" dateTime={st.finishedAt}>{hhmm(st.finishedAt)}</time>
              <span className="aep-timeline__dot" aria-hidden="true" />
              <div className="aep-timeline__body">
                <div className="aep-timeline__row">
                  <span className="aep-timeline__count">{st.count.toLocaleString('en-US')}</span>
                  <span className="aep-timeline__unit">{st.unit}</span>
                  <span className="aep-timeline__label">{st.label}</span>
                  <span className="aep-timeline__took">{took(st.startedAt, st.finishedAt)}</span>
                </div>
                {st.status === 'failed' ? <p className="aep-timeline__err">Failed · {st.error}</p> : null}
                {st.status !== 'failed' && st.failed > 0 ? <p className="aep-timeline__err">{st.failed} failed · {st.error}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  )
}
