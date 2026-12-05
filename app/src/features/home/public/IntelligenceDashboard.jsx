import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PlatformBotSummary from '../../platformBots/PlatformBotSummary'
import { RECORDED_DISCLOSURE, STATUS_LABEL } from '../../platformBots/platformBotsApi'
import { pctText } from '../../strategies/strategiesApi'
import { strategyDisplayName } from '../../../ui/strategyPresentation'
import { ago, DASH, moneyWhole, sessionDate, tone } from '../../../ui/format'

function formatStamp(value) {
  if (!value) return DASH
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return sessionDate(text)
  return ago(text) || sessionDate(text) || DASH
}

export default function IntelligenceDashboard({
  botsState,
  feedState,
  buyListsState,
  bots,
  timeline,
}) {
  const [view, setView] = useState('timeline')
  const [showAll, setShowAll] = useState(false)
  const [selectedBotId, setSelectedBotId] = useState(null)

  const sortedBots = useMemo(() => {
    return [...bots].sort((a, b) =>
      Number(b.kind === 'ai') - Number(a.kind === 'ai') ||
      (b.transactionCount ?? 0) - (a.transactionCount ?? 0) ||
      String(a.name || '').localeCompare(String(b.name || ''))
    )
  }, [bots])

  const activeBot = useMemo(() => {
    if (!sortedBots.length) return null
    return sortedBots.find((b) => b.templateId === selectedBotId) ?? sortedBots[0]
  }, [sortedBots, selectedBotId])

  const visibleTimeline = showAll ? timeline : timeline.slice(0, 6)

  const anyLoading =
    botsState.status === 'loading' &&
    feedState.status === 'loading' &&
    buyListsState.status === 'loading'

  const allFailed =
    botsState.status === 'error' &&
    feedState.status === 'error' &&
    buyListsState.status === 'error'

  return (
    <section className="tl-home-section" id="platform-activity" aria-labelledby="platform-activity-title">
      <header className="tl-home-section-head">
        <div>
          <h2 id="platform-activity-title">Live platform activity</h2>
          <p>
            Real paper trades, daily rule runs, and research notes logged by TradeLoom’s autonomous bots and rule programs.
          </p>
        </div>
        <Link className="tl-home-inline-link" to="/strategies">
          Compare all strategies <span aria-hidden="true">↗</span>
        </Link>
      </header>

      <div className="tl-home-panel" data-testid="intelligence-dashboard">
        <div className="tl-home-panel__bar">
          <div className="tl-home-tabs" role="tablist" aria-label="Platform activity view">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'timeline'}
              className={view === 'timeline' ? 'is-active' : ''}
              onClick={() => setView('timeline')}
            >
              Recent Activity
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'ledger'}
              className={view === 'ledger' ? 'is-active' : ''}
              onClick={() => setView('ledger')}
            >
              Autonomous Programs{botsState.status === 'ready' ? ` (${bots.length})` : ''}
            </button>
          </div>
        </div>

        {view === 'timeline' && (
          <div className="tl-home-panel__body">
            {anyLoading ? (
              <div className="tl-home-skel-list" aria-busy="true" aria-label="Loading recent platform activity">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="tl-home-skel-row">
                    <div className="tl-home-skel tl-home-skel--line-md" />
                    <div className="tl-home-skel tl-home-skel--line-sm" />
                  </div>
                ))}
              </div>
            ) : allFailed ? (
              <div className="tl-home-state" role="status">
                <span>Platform activity is temporarily unavailable.</span>
                <Link to="/profiles">Browse Community ↗</Link>
              </div>
            ) : visibleTimeline.length === 0 ? (
              <div className="tl-home-state" role="status">
                <span>No recorded activity is published yet.</span>
                <Link to="/profiles">Browse Community ↗</Link>
              </div>
            ) : (
              <>
                <ol className="tl-home-activity-list" data-testid="living-timeline">
                  {visibleTimeline.map((item) => (
                    <li key={item.id} className="tl-home-activity-row" data-stream={item.stream}>
                      <div className="tl-home-activity-row__main">
                        <div className="tl-home-activity-row__meta">
                          <span className="tl-home-tag">{item.tag}</span>
                          <Link className="tl-home-activity-row__actor" to={item.href}>
                            {item.actor}
                          </Link>
                          <time className="tl-home-activity-row__time tl-num" dateTime={String(item.at)}>
                            {formatStamp(item.at)}
                          </time>
                        </div>
                        <p className="tl-home-activity-row__headline">{item.headline}</p>
                        {item.detail && (
                          <p className="tl-home-activity-row__detail">{item.detail}</p>
                        )}
                      </div>
                      <div className="tl-home-activity-row__right">
                        {item.metric && (
                          <span className={`tl-home-activity-row__metric tl-num ${item.returnPct != null ? tone(item.returnPct) : ''}`}>
                            {item.metric}
                          </span>
                        )}
                        <Link className="tl-home-inline-link" to={item.href}>
                          Inspect <span aria-hidden="true">↗</span>
                        </Link>
                      </div>
                    </li>
                  ))}
                </ol>
                {timeline.length > 6 && (
                  <div className="tl-home-activity-more">
                    <button
                      type="button"
                      className="tl-btn tl-btn--secondary tl-btn--sm"
                      onClick={() => setShowAll((prev) => !prev)}
                    >
                      {showAll ? 'Show fewer entries' : `Show all ${timeline.length} entries`}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {view === 'ledger' && (
          <div className="tl-home-panel__body">
            {botsState.status === 'loading' ? (
              <div className="tl-home-skel-list" aria-busy="true" aria-label="Loading autonomous programs">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="tl-home-skel-row">
                    <div className="tl-home-skel tl-home-skel--line-md" />
                    <div className="tl-home-skel tl-home-skel--line-sm" />
                  </div>
                ))}
              </div>
            ) : botsState.status === 'error' ? (
              <div className="tl-home-state" role="status">
                <span>Program activity is temporarily unavailable.</span>
                <div className="tl-home-state__links">
                  <Link to="/profiles">Browse Community ↗</Link>
                  <Link to="/strategies">Compare strategies ↗</Link>
                </div>
              </div>
            ) : sortedBots.length === 0 ? (
              <div className="tl-home-state" role="status">
                <span>No autonomous programs are recorded yet.</span>
                <Link to="/strategies">Compare strategies ↗</Link>
              </div>
            ) : (
              <div className="tl-home-programs-split">
                <div className="tl-home-table-wrap">
                  <table className="tl-home-table" data-testid="program-ledger">
                    <thead>
                      <tr>
                        <th scope="col">Program</th>
                        <th scope="col">Type</th>
                        <th scope="col" className="is-num">Recorded Return</th>
                        <th scope="col" className="is-num">Paper Value</th>
                        <th scope="col" className="is-num">Trades</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedBots.map((bot) => {
                        const selected = activeBot?.templateId === bot.templateId
                        const traded = bot.historyState !== 'no_trades'
                        return (
                          <tr
                            key={bot.templateId}
                            className={selected ? 'is-selected' : ''}
                            aria-selected={selected}
                            onClick={() => setSelectedBotId(bot.templateId)}
                          >
                            <td>
                              <button
                                type="button"
                                className="tl-home-row-select"
                                aria-pressed={selected}
                                onClick={() => setSelectedBotId(bot.templateId)}
                              >
                                {strategyDisplayName(bot)}
                              </button>
                            </td>
                            <td>{bot.kind === 'ai' ? 'AI' : 'Rules'}</td>
                            <td className={`is-num tl-num ${traded ? tone(bot.returnPct) : 'tl-muted'}`}>
                              {traded ? pctText(bot.returnPct) : 'No trades yet'}
                            </td>
                            <td className="is-num tl-num">{moneyWhole(bot.equity)}</td>
                            <td className="is-num tl-num">{bot.transactionCount ?? 0}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {activeBot && (
                  <aside className="tl-home-program-card" data-testid="program-inspector" aria-label="Selected program summary">
                    <div className="tl-home-program-card__head">
                      <span className="tl-home-tag">
                        {activeBot.kind === 'ai' ? 'AI Program' : 'Rule Program'}
                      </span>
                      <span className="tl-home-program-card__status">
                        {STATUS_LABEL[activeBot.status] ?? activeBot.status}
                      </span>
                    </div>
                    <h3>{strategyDisplayName(activeBot)}</h3>
                    <PlatformBotSummary bot={activeBot} />
                    <div className="tl-home-program-card__actions">
                      <Link
                        className="tl-btn tl-btn--secondary tl-btn--sm"
                        to={`/strategies/${encodeURIComponent(activeBot.templateId)}#recorded`}
                      >
                        View full record ↗
                      </Link>
                    </div>
                  </aside>
                )}
              </div>
            )}
          </div>
        )}

        <footer className="tl-home-panel__foot">
          <span>{RECORDED_DISCLOSURE}</span>
        </footer>
      </div>
    </section>
  )
}
