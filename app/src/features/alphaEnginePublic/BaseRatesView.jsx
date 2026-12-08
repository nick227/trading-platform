import { SectionHead } from '../../ui/research/kit'
import { useSection } from './useSection'
import { loadEvidence } from './data'
import { shortDate } from './parts'

const num = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

function Row({ title, body, status }) {
  return (
    <li className="aep-ed-row">
      <div className="aep-ed-row__main">
        <p className="aep-ed-row__title">{title}</p>
        {body ? <p className="aep-ed-row__body">{body}</p> : null}
      </div>
      <span className="aep-ed-status rk-num">{status}</span>
    </li>
  )
}

/**
 * Historical base rates (Markets → Base rates; moved from the retired Evidence page, P8). A reference dataset:
 * dated by its build, not by today's session.
 */
export default function BaseRatesView() {
  const res = useSection(loadEvidence, [])
  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  const b = res.data?.baseRates
  if (!b) return <p className="rk-meta">Base rates are unavailable right now.</p>
  const cells = b.notable_dispersion_cells ?? []

  return (
    <section className="aep-ed-section" id="base-rates" aria-labelledby="base-rates-head">
      <SectionHead id="base-rates-head" title="Historical base rates" />
      <p className="rk-prose">
        How returns behaved in {b.cells} market and stock conditions, from {b.dataset ?? 'the research dataset'}
        {b.table_as_of ? `, table built ${shortDate(b.table_as_of)}` : ''}.
      </p>
      <ul className="aep-ed-list">
        <Row title="Conditions with enough history" body="30 or more past episodes" status={`${b.cells_with_enough_episodes ?? 0} / ${b.cells}`} />
        <Row title="Average return differs from normal" body="Holds in both halves of the history" status={String(b.cells_differ_from_normal ?? 0)} />
        <Row title="Spread of returns differs from normal" body="After scaling by expected volatility" status={String(b.cells_std_spread_differs ?? 0)} />
      </ul>
      {cells.length ? (
        <div className="aep-scroll">
          <table className="tl-table">
            <caption className="aep-h4">Conditions where the spread of returns differs</caption>
            <thead>
              <tr>
                <th scope="col">Condition</th>
                <th scope="col" className="r">Horizon</th>
                <th scope="col" className="r">Episodes</th>
                <th scope="col" className="r">Spread ratio</th>
                <th scope="col">Finding</th>
              </tr>
            </thead>
            <tbody>
              {cells.slice(0, 8).map((c) => (
                <tr key={`${c.view}:${c.cell}:${c.horizon}`}>
                  <td><code>{c.cell}</code></td>
                  <td className="r rk-num">{c.horizon}d</td>
                  <td className="r rk-num">{c.episodes}</td>
                  <td className="r rk-num">{num(c.std_spread_ratio)}×</td>
                  <td>{c.std_spread_label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}
