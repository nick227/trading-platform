import { Link } from 'react-router-dom'
import ScheduleTrade from '../../assets/ScheduleTrade'

export default function SchedulingAndBotsPanel({ selectedStock }) {
  const symbol = selectedStock?.symbol
  return (
    <>
      <ScheduleTrade symbol={symbol} name={selectedStock?.name} price={selectedStock?.price} />
      <article className="card card-pad-sm">
        <div className="panel-header">
          <h3 className="panel-title">Automate</h3>
        </div>
        <div className="stack-sm">
          <div className="text-xs muted">A bot keeps trading {symbol ?? 'this symbol'} on its own rules.</div>
          <Link
            className="btn btn-sm btn-ghost btn-block"
            to={symbol ? `/bots/new?ticker=${encodeURIComponent(symbol)}` : '/bots/new'}
          >
            Create a bot
          </Link>
        </div>
      </article>
    </>
  )
}
