import { useSection } from './useSection'
import { loadAccuracy } from './data'
import { pct } from './rules'
import { Details, Section, Stats, TabIntro, shortDate } from './parts'
import staticData from '../alphaEngine/consoleStatic.json'

/**
 * Accuracy (everyone): how often are the ranges right? Public accuracy route. Layout: CONTENT.md.
 */
const LO = 0.5

/** 50–100% scale: fill = how often it held, line = the 80% target. */
function Meter({ value, target }) {
  const at = (v) => `${Math.max(0, Math.min(100, ((v - LO) / (1 - LO)) * 100))}%`
  return (
    <div className="aep-meter" role="img" aria-label={`${pct(value, 1)} of weeks, target ${pct(target)}`}>
      <div className="aep-meter__track">
        <span className="aep-meter__fill" style={{ width: at(value) }} />
        <span className="aep-meter__target" style={{ left: at(target) }} />
      </div>
      <div className="aep-meter__scale"><span>50%</span><span style={{ left: at(target) }}>target {pct(target)}</span><span>100%</span></div>
    </div>
  )
}

const gap = (v, t) => `${Math.abs((v - t) * 100).toFixed(1)} points ${v < t ? 'below' : 'above'} target`

export default function AccuracyTab() {
  const acc = useSection(loadAccuracy, [])
  if (acc.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  const band = staticData.coverageByMoveSize
  const d = acc.status === 'ready' ? acc.data : null
  const week = d?.backtest.find((c) => c.horizonSessions === 5)
  const month = d?.backtest.find((c) => c.horizonSessions === 21)
  return (
    <>
      {week ? (
        <TabIntro question="How often are the ranges right?" value={pct(week.coverage80)}
                  answer={`of weeks, the price ended inside the weekly range. Target: ${pct(d.target)}.`}>
          <span>Checked on {week.testDates} weeks from the past year.</span>
        </TabIntro>
      ) : null}
      {week ? (
        <Section id="past-year" title="Past year" lede="Each day of the last year, replayed as if it were live.">
          {() => (
            <>
              <Meter value={week.coverage80} target={d.target} />
              <Stats cols={3} items={[
                ['Weekly range held', pct(week.coverage80, 1), gap(week.coverage80, d.target)],
                month ? ['Monthly range held', pct(month.coverage80, 1), gap(month.coverage80, d.target)] : null,
                week.meanWidth80Pct != null ? ['Typical weekly range', `±${pct(week.meanWidth80Pct / 2, 1)}`, 'of the stock price'] : null,
              ]} />
            </>
          )}
        </Section>
      ) : null}
      {d ? (
        <Section id="since-launch" title="Since launch" lede="Ranges made since launch are checked once their week is over.">
          {() => (d.live.length
            ? <Stats items={d.live.map((c) => [c.horizonSessions === 5 ? 'Weekly range held' : 'Monthly range held', pct(c.coverage80, 1), `${c.testDates ?? '—'} weeks checked`])} />
            : <Stats cols={2} items={[
                ['Ranges checked', (d.liveScoring?.scored ?? 0).toLocaleString('en-US'), 'none has finished its week yet'],
                d.liveScoring ? ['Ranges waiting', d.liveScoring.waiting.toLocaleString('en-US'), 'checked as each week ends'] : null,
              ]} />)}
        </Section>
      ) : null}
      <Section id="big-moves" title="After big moves" lede="The current range misses more after a big day. The next version fixes that.">
        {() => (
          <table className="tl-table">
            <thead><tr><th scope="col">How much the stock moved that day</th><th scope="col" className="r">Current range held</th><th scope="col" className="r">Next version held</th></tr></thead>
            <tbody>
              {band.rows.map((r) => {
                const better = Math.abs(r.adjusted - 0.8) < Math.abs(r.v2 - 0.8)
                return (
                  <tr key={r.band}>
                    <td>{r.band}</td>
                    <td className={`r${better ? '' : ' aep-strong'}`}>{pct(r.v2, 1)}</td>
                    <td className={`r${better ? ' aep-strong' : ''}`}>{pct(r.adjusted, 1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Section>
      <Details>
        {week ? (
          <Stats cols={4} items={[
            ['Weekly coverage, 95% interval', week.ci95 ? `${pct(week.ci95[0], 1)} – ${pct(week.ci95[1], 1)}` : '—', `${week.forecasts?.toLocaleString('en-US')} forecasts, ${week.testDates} non-overlapping dates`],
            week.coverage50 != null ? ['50% range coverage', pct(week.coverage50, 1), 'target 50%'] : null,
            month ? ['Monthly coverage, 95% interval', month.ci95 ? `${pct(month.ci95[0], 1)} – ${pct(month.ci95[1], 1)}` : '—', `${month.testDates} non-overlapping dates`] : null,
            week.testWindow ? ['Backtest window', `${shortDate(week.testWindow[0])} – ${shortDate(week.testWindow[1])}`, `${week.testWindow[0].slice(0, 4)}–${week.testWindow[1].slice(0, 4)} · historical simulation`] : null,
          ]} />
        ) : null}
        <p className="tl-section-note">"After big moves": pre-declared holdout test, measured {band.measured}; {band.rows.reduce((s, r) => s + r.n, 0).toLocaleString('en-US')} stock-weeks; current = price_range/v2, next = price_range/v2-cluster/v1.</p>
      </Details>
    </>
  )
}
