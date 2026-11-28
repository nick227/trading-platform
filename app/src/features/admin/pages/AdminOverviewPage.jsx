import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Notice } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import { AdminPill, formatDateTime } from '../adminShared'

const DAILY_OPERATIONS = [
  { key: 'market_data_ingestion', label: 'Prices received' },
  { key: 'pending_order_execution', label: 'Queued orders filled' },
  { key: 'ai_research_decision', label: 'Research finished' },
  { key: 'portfolio_valuation', label: 'Account value updated' },
  { key: 'strategy_evidence_publication', label: 'Public pages updated' },
]

function stagePresentation(stageData) {
  const raw = stageData?.status || 'pending'
  if (raw === 'ok') return { label: 'Complete', tone: 'pos' }
  if (raw === 'failed') return { label: 'Failed', tone: 'neg' }
  if (raw === 'degraded') return { label: 'Needs review', tone: 'warn' }
  if (raw === 'skipped') return { label: 'Skipped', tone: 'neutral' }
  return { label: 'Pending', tone: 'warn' }
}

export default function AdminOverviewPage() {
  const { overview, brokerSummary, feedSummary, shellLoading, refreshShell } = useAdminShell()
  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = async () => {
    setRefreshing(true)
    await refreshShell({ includeHealthChecks: true })
    setRefreshing(false)
  }

  const pipeline = overview?.pipeline || {}
  const stages = pipeline?.stages || {}

  const attentionItems = useMemo(() => {
    const items = []

    if (overview?.emergencyStop?.active) {
      items.push({
        id: 'emergency-stop',
        title: 'Paper bot is halted',
        detail:
          overview.emergencyStop.reason ||
          'TradeLoom’s paper bots are paused and will not place new paper orders.',
        actionLabel: 'Resume',
        to: '/admin/system#emergency-stop',
      })
    }

    const driftedCount = Number(brokerSummary?.fleet?.driftedAccountsCount || 0)
    if (driftedCount > 0) {
      items.push({
        id: 'broker-drift',
        title: `${driftedCount} customer ${driftedCount === 1 ? 'account has' : 'accounts have'} shares that don’t match`,
        detail: 'The shares we recorded differ from the brokerage account.',
        actionLabel: 'Compare shares',
        to: '/admin/trading#broker-sync',
      })
    }

    if (feedSummary?.status && feedSummary.status !== 'healthy') {
      items.push({
        id: 'market-feed',
        title: 'Prices need a check',
        detail: `${feedSummary?.summary?.healthy ?? 0} of ${feedSummary?.summary?.total ?? 10} symbols have usable prices for ${feedSummary?.session || 'the latest trading day'}.`,
        actionLabel: 'Check prices',
        to: '/admin/ai#market-feeds',
      })
    }

    const failedStage = DAILY_OPERATIONS.find((op) => stages[op.key]?.status === 'failed')
    if (failedStage) {
      items.push({
        id: 'pipeline-failed',
        title: `Paper bot step failed: ${failedStage.label}`,
        detail: stages[failedStage.key]?.error || 'One step of today’s paper-bot run failed.',
        actionLabel: 'Open paper bot',
        to: '/admin/ai#pipeline',
      })
    }

    const failedOrders = Number(overview?.executions?.failed || 0)
    if (failedOrders > 0) {
      items.push({
        id: 'failed-orders',
        title: `${failedOrders} failed ${failedOrders === 1 ? 'order' : 'orders'} recorded`,
        detail: 'The reason is on the order.',
        actionLabel: 'Review orders',
        to: '/admin/trading#orders',
      })
    }

    const staleWorkers = Number(overview?.workers?.staleCount || 0)
    if (staleWorkers > 0) {
      items.push({
        id: 'stale-workers',
        title: `${staleWorkers} background ${staleWorkers === 1 ? 'job has' : 'jobs have'} stopped checking in`,
        detail: 'The old records can be cleared on the halt page. Running jobs are left alone.',
        actionLabel: 'Clear records',
        to: '/admin/system#workers',
      })
    }

    return items
  }, [brokerSummary, feedSummary, overview, stages])

  return (
    <>
      <header className="tl-admin-page-head">
        <div>
          <h1>Today</h1>
          <p className="tl-admin-page-sub">What needs you right now.</p>
        </div>
        <div className="tl-admin-head-actions">
          {overview?.timestamp && (
            <span className="tl-admin-updated">Updated {formatDateTime(overview.timestamp)}</span>
          )}
          <Button
            variant="secondary"
            onClick={handleRefresh}
            disabled={shellLoading || refreshing}
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      {/* 1. Items Requiring Attention */}
      <section className="tl-admin-section" aria-labelledby="attention-heading">
        <div className="tl-admin-section-head">
          <div>
            <h2 className="tl-admin-section-title" id="attention-heading">
              Needs attention
            </h2>
          </div>
        </div>

        {attentionItems.length > 0 ? (
          <ul className="tl-admin-attention-list">
            {attentionItems.map((item) => (
              <li key={item.id} className="tl-admin-attention-item">
                <div className="tl-admin-attention-copy">
                  <div className="tl-admin-attention-title">
                    <span>{item.title}</span>
                  </div>
                  <span className="tl-admin-attention-detail">{item.detail}</span>
                </div>
                <Link to={item.to} className="tl-btn tl-btn--secondary tl-btn--sm">
                  {item.actionLabel} →
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Notice tone="info" className="tl-notice--success">
            <span>
              <strong>Nothing needs attention.</strong>
            </span>
          </Notice>
        )}
      </section>

      {/* Paper bot, only because it runs on a clock today */}
      <section className="tl-admin-section" aria-labelledby="daily-ops-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="daily-ops-heading">
                Paper bot today
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              TradeLoom&apos;s own paper account. Customer bots are not included.
            </p>
          </div>
          <Link to="/admin/ai" className="tl-btn tl-btn--secondary tl-btn--sm">
            Open paper bot
          </Link>
        </div>

        {pipeline?.isTodayTradingDay === false && (
          <Notice tone="info">
            <span>
              <strong>The market is closed.</strong> The paper bot waits for the next trading day. Last trading day: <strong>{pipeline.expectedCompletedSession || '—'}</strong>.
            </span>
          </Notice>
        )}

        <ul className="tl-admin-ops-list">
          {DAILY_OPERATIONS.map((step) => {
            const sData = stages[step.key]
            const pres = stagePresentation(sData)
            return (
              <li key={step.key} className="tl-admin-ops-item">
                <div className="tl-admin-attention-copy">
                  <span className="tl-admin-cell-primary">{step.label}</span>
                  <span className="tl-admin-cell-sub">
                    {sData?.session ? `Trading day ${sData.session}` : 'Not run yet'}
                  </span>
                </div>
                <AdminPill tone={pres.tone}>{pres.label}</AdminPill>
              </li>
            )
          })}
        </ul>
      </section>

    </>
  )
}
