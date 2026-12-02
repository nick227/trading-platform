import { useSection } from './useSection'
import { loadTrackRecord } from './data'
import { Section } from './parts'
import { WeeklyCoverageChart } from './TrackRecordCharts'

export function overall(weekly) {
  const n = weekly.reduce((s, w) => s + w.n, 0)
  return n ? { held: weekly.reduce((s, w) => s + w.actual * w.n, 0) / n, n, weeks: weekly.length } : null
}

export default function TrackRecordTab() {
  const tr = useSection(loadTrackRecord, [])
  return (
    <Section id="track" title="Is it right?" state={tr}>
      {(d) => {
        const o = overall(d.weekly ?? [])
        if (!o) return null
        return (
          <>
            <div className="aep-stats">
              <div className="aep-stat">
                <span className="aep-stat__n aep-stat__n--xl">{Math.round(o.held * 100)}%</span>
                <span className="aep-stat__l">of weekly ranges held · target 80%</span>
              </div>
              <div className="aep-stat">
                <span className="aep-stat__n">{o.n.toLocaleString('en-US')}</span>
                <span className="aep-stat__l">ranges over {o.weeks} weeks</span>
              </div>
            </div>
            <WeeklyCoverageChart weekly={d.weekly} />
          </>
        )
      }}
    </Section>
  )
}
