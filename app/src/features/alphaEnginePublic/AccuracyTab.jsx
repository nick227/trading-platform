import { useSection } from './useSection'
import { loadAccuracy } from './data'
import { pct } from './rules'
import { Hero, Section, Stats } from './parts'
import staticData from '../alphaEngine/consoleStatic.json'

const NAME = { 5: 'Weekly range', 21: 'Monthly range' }
const LO = 0.5

/** 50–100% scale: fill = held, light band = likely true rate, line = target. */
function Meter({ value, ci, target }) {
  const at = (v) => `${Math.max(0, Math.min(100, ((v - LO) / (1 - LO)) * 100))}%`
  return (
    <div className="aep-meter" role="img" aria-label={`${pct(value, 1)} held, target ${pct(target)}`}>
      <div className="aep-meter__track">
        {ci ? <span className="aep-meter__ci" style={{ left: at(ci[0]), width: `calc(${at(ci[1])} - ${at(ci[0])})` }} /> : null}
        <span className="aep-meter__fill" style={{ width: at(value) }} />
        <span className="aep-meter__target" style={{ left: at(target) }} />
      </div>
      <div className="aep-meter__scale"><span>50%</span><span style={{ left: at(target) }}>target {pct(target)}</span><span>100%</span></div>
    </div>
  )
}

const under = (v, t) => `${Math.abs((v - t) * 100).toFixed(1)} pts ${v < t ? 'under' : 'over'} target`

export default function AccuracyTab() {
  const acc = useSection(loadAccuracy, [])
  const band = staticData.coverageByMoveSize
  return (
    <>
      <Section id="accuracy" title="Do the ranges hold?" state={acc}
               lede="An 80% range should hold the week-end price 8 weeks in 10. Backtest: the last year, replayed day by day.">
        {(d) => {
          const week = d.backtest.find((c) => c.horizonSessions === 5)
          const month = d.backtest.find((c) => c.horizonSessions === 21)
          return (
            <>
              {week ? (
                <>
                  <Hero label="Weekly ranges held" value={pct(week.coverage80, 1)}>
                    <span>{under(week.coverage80, d.target)}</span>
                    {week.testDates ? <span className="tl-muted">{week.testDates} test dates · {week.forecasts?.toLocaleString('en-US')} ranges</span> : null}
                  </Hero>
                  <Meter value={week.coverage80} ci={week.ci95} target={d.target} />
                </>
              ) : null}
              <Stats cols={4} items={[
                week?.ci95 ? ['Likely true rate (weekly)', `${pct(week.ci95[0], 1)} – ${pct(week.ci95[1], 1)}`, '95% confidence'] : null,
                week?.coverage50 != null ? ['50% weekly ranges held', pct(week.coverage50, 1), 'target 50%'] : null,
                week?.meanWidth80Pct != null ? ['Average 80% weekly range', `±${pct(week.meanWidth80Pct / 2, 1)}`, 'of price'] : null,
                month ? ['Monthly ranges held', pct(month.coverage80, 1), `${under(month.coverage80, d.target)}${month.testDates ? ` · ${month.testDates} test dates` : ''}`] : null,
                week?.testWindow ? ['Test period', `${week.testWindow[0]} – ${week.testWindow[1]}`] : null,
              ]} />
              <h3 className="aep-h3">Live: ranges published since launch</h3>
              {d.live.length ? (
                <Stats items={d.live.map((c) => [`${NAME[c.horizonSessions] ?? c.horizonSessions} held (live)`, pct(c.coverage80, 1), `${c.testDates ?? '—'} test dates`])} />
              ) : (
                <Stats items={[
                  ['Live ranges scored', (d.liveScoring?.scored ?? 0).toLocaleString('en-US'), 'each is scored once its week is over'],
                  d.liveScoring ? ['Waiting to be scored', d.liveScoring.waiting.toLocaleString('en-US'), 'published, week not over yet'] : null,
                ]} />
              )}
            </>
          )
        }}
      </Section>
      <Section id="by-move" title="Ranges held, by move size on the day made" lede={`Measured ${band.measured} on 6 months of data the model never saw. Target 80%.`}>
        {() => (
          <table className="tl-table">
            <thead><tr><th scope="col">Move on the day made</th><th scope="col" className="r">Live model</th><th scope="col" className="r">Next model: wider after big moves</th><th scope="col" className="r">Ranges tested</th></tr></thead>
            <tbody>
              {band.rows.map((r) => {
                const better = Math.abs(r.adjusted - 0.8) < Math.abs(r.v2 - 0.8) ? 'adjusted' : 'v2'
                return (
                  <tr key={r.band}>
                    <td>{r.band}</td>
                    <td className={`r${better === 'v2' ? ' aep-strong' : ''}`}>{pct(r.v2, 1)}</td>
                    <td className={`r${better === 'adjusted' ? ' aep-strong' : ''}`}>{pct(r.adjusted, 1)}</td>
                    <td className="r">{r.n.toLocaleString('en-US')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Section>
    </>
  )
}
