import './platform-bots.css'
import { moneyWhole, tone } from '../../ui/format'
import { pctText } from '../strategies/strategiesApi'
import { STATUS_LABEL, historyNote } from './platformBotsApi'

/**
 * Compact recorded-results block for cards: return, value, transactions and an honest note on
 * how much history there is. Zero-trade bots show that plainly instead of a 0% return.
 */
export default function PlatformBotSummary({ bot, compact = false }) {
  if (!bot) {
    return <p className="tl-platform-bot__note" data-testid="platform-bot-summary">No TradeLoom paper bot runs this strategy yet.</p>
  }
  const traded = bot.historyState !== 'no_trades'
  return (
    <div className="tl-platform-bot" data-testid="platform-bot-summary" data-history={bot.historyState}>
      <dl className={`tl-platform-bot__metrics${compact ? ' tl-platform-bot__metrics--compact' : ''}`}>
        <div>
          <dt>Total return</dt>
          <dd className={traded ? tone(bot.returnPct) : 'tl-muted'} data-testid="platform-bot-return">{traded ? pctText(bot.returnPct) : 'No trades yet'}</dd>
        </div>
        <div>
          <dt>Portfolio value</dt>
          <dd>{moneyWhole(bot.equity)}</dd>
        </div>
        <div>
          <dt>Transactions</dt>
          <dd>{bot.transactionCount ?? 0}</dd>
        </div>
        {!compact && (
          <div>
            <dt>{bot.benchmark?.symbol ?? 'SPY'} same period</dt>
            <dd className={tone(bot.benchmark?.returnPct)}>{pctText(bot.benchmark?.returnPct)}</dd>
          </div>
        )}
      </dl>
      <p className="tl-platform-bot__note">
        <span className={`tl-platform-bot__status tl-platform-bot__status--${bot.status}`}>Paper trading · {STATUS_LABEL[bot.status] ?? bot.status}</span>
        {' · '}{historyNote(bot)}
      </p>
    </div>
  )
}
