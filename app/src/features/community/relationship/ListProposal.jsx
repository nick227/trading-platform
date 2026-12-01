import { moneyWhole } from '../../../ui/format'
import './relationship.css'

function weigh(lines) {
  const total = lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)
  return {
    total,
    lines: lines.map(line => ({ ...line, weight: total > 0 ? Math.round((Number(line.amount) / total) * 100) : 0 }))
  }
}

/** Buys and sells keep separate weights. A mixed list is not one pie. */
export default function ListProposal({ lines = [] }) {
  const buys = weigh(lines.filter(line => line.side !== 'sell'))
  const sells = weigh(lines.filter(line => line.side === 'sell'))
  const groups = [
    buys.lines.length ? { title: 'Purchases', ...buys } : null,
    sells.lines.length ? { title: 'Sales', ...sells } : null
  ].filter(Boolean)
  return (
    <div data-testid="list-proposal">
      {groups.map(group => (
        <div className="tl-proposal-group" key={group.title}>
          <h3>{group.title} · {moneyWhole(group.total)}</h3>
          <ul>
            {group.lines.map(line => (
              <li key={`${line.side}-${line.symbol}`}>
                <span>{line.side === 'sell' ? 'Sell' : 'Buy'} {line.symbol} · {moneyWhole(line.amount)}</span>
                <span className="tl-proposal-weight">{line.weight}% of {group.title.toLowerCase()}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
