import { useSection } from './useSection'
import { loadAccuracy } from './data'
import { pct } from './rules'
import { Section } from './parts'
import staticData from '../alphaEngine/consoleStatic.json'

const NAME = { 5: 'Weekly range (5 trading days)', 21: 'Monthly range (21 trading days)' }

function Horizon({ c, target }) {
  const off = c.coverage80 - target
  return (
    <div className="aep-acc">
      <h3 className="aep-h3">{NAME[c.horizonSessions] ?? `${c.horizonSessions}-day range`}</h3>
      <div className="aep-acc__n">{pct(c.coverage80, 1)}</div>
      <div className="aep-acc__l">of ranges held · target {pct(target)} · {off >= 0 ? '+' : '−'}{Math.abs(off * 100).toFixed(1)} pts</div>
      <div className="aep-meter" aria-hidden="true">
        <span className="aep-meter__fill" style={{ width: `${Math.min(100, c.coverage80 * 100)}%` }} />
        <span className="aep-meter__target" style={{ left: `${target * 100}%` }} />
      </div>
      <dl className="aep-facts aep-facts--tight">
        {c.ci95 ? <div><dt>95% interval</dt><dd>{pct(c.ci95[0], 1)} – {pct(c.ci95[1], 1)}</dd></div> : null}
        {c.forecasts != null ? <div><dt>Ranges tested</dt><dd>{c.forecasts.toLocaleString('en-US')}</dd></div> : null}
        {c.testWindow ? <div><dt>Test period</dt><dd>{c.testWindow[0]} – {c.testWindow[1]}</dd></div> : null}
      </dl>
    </div>
  )
}

export default function AccuracyTab() {
  const acc = useSection(loadAccuracy, [])
  const band = staticData.coverageByMoveSize
  return (
    <>
      <Section id="accuracy" title="Do the ranges hold?" state={acc}
               lede="An 80% range should contain the price 8 times in 10. This is how often it did.">
        {(d) => (
          <>
            <h3 className="aep-h3">Backtest: the last year, replayed day by day</h3>
            <div className="aep-acc-grid">{d.backtest.map((c) => <Horizon key={c.horizonSessions} c={c} target={d.target} />)}</div>
            <h3 className="aep-h3 aep-h3--gap">Live: ranges published since launch</h3>
            {d.live.length
              ? <div className="aep-acc-grid">{d.live.map((c) => <Horizon key={c.horizonSessions} c={c} target={d.target} />)}</div>
              : <p className="tl-muted">0 live ranges have finished their week yet. The first results appear once enough have matured.</p>}
          </>
        )}
      </Section>
      <Section id="by-move" title="Accuracy by size of today's move" lede={`Measured ${band.measured} on 6 months of data the model never saw.`}>
        {() => (
          <table className="aep-table">
            <thead><tr><th>Today's move</th><th className="tl-num">Current range</th><th className="tl-num">Wider after big moves (next)</th><th className="tl-num">Stock-weeks</th></tr></thead>
            <tbody>
              {band.rows.map((r) => (
                <tr key={r.band}>
                  <td>{r.band}</td>
                  <td className="tl-num">{pct(r.v2, 1)}</td>
                  <td className="tl-num">{pct(r.adjusted, 1)}</td>
                  <td className="tl-num">{r.n.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  )
}
