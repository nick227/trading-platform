import { useState } from 'react'
import { BRAND } from '../config/brand.js'
import { getBillingSummary, createBillingPortal } from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'

export function SettingsBillingPage() {
  usePageTitle('Billing')
  const { data: summary, loading, error: loadError, reload } = useShellQuery(getBillingSummary)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  const plan = summary?.plan ?? 'BETA'
  const isBeta = plan === 'BETA'
  const aiSpentCents = summary?.aiUsage?.spentCents ?? 0
  const aiCapCents = summary?.aiUsage?.budgetCents ?? 2500
  const aiPct = aiCapCents > 0 ? Math.min(100, Math.round((aiSpentCents / aiCapCents) * 100)) : 0

  async function onOpenPortal() {
    setError(null)
    try {
      const res = await createBillingPortal()
      if (res?.url) window.location.assign(res.url)
      else setMessage('No active Stripe billing portal is linked to this beta account.')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader title="Billing" containerClassName="cd-stack-2" />
        <FeedbackNote tone="green" role="status">{message}</FeedbackNote>
        {error && <p className="cd-field-error" role="alert">{error}</p>}

        <section className="cd-section cd-stack-4" aria-labelledby="plan-heading">
          <h2 id="plan-heading" className="cd-section-title">Current plan</h2>
          {loading ? (
            <p className="cd-muted cd-small tabular-nums">Loading…</p>
          ) : loadError && !summary ? (
            <div className="cd-stack-3">
              <FeedbackNote tone="red" role="alert">{loadError}</FeedbackNote>
              <div><button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => reload()}>Retry</button></div>
            </div>
          ) : (
            <>
              <div className="cd-row-between">
                <div className="cd-stack-2">
                  <p className="cd-price-figure">
                    {isBeta ? '$0 / month' : `${BRAND.plannedMonthlyPrice} / month`}
                  </p>
                  <p className="cd-small cd-muted">
                    {isBeta
                      ? 'Closed beta access. No card is required.'
                      : 'Flat monthly subscription. Access continues through the end of your billing period if cancelled.'}
                  </p>
                </div>
                <span className="cd-tag">{isBeta ? 'Closed beta' : 'Active'}</span>
              </div>
              {summary?.endsAt && (
                <p className="cd-small cd-muted">Beta access until {new Date(summary.endsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.</p>
              )}
              {!isBeta && (
                <div className="cd-row">
                  <button type="button" className="cd-btn cd-btn-secondary" onClick={onOpenPortal}>
                    Open billing portal
                  </button>
                </div>
              )}
            </>
          )}
          <p className="cd-small cd-muted">No commissions or per-trade fees.</p>
        </section>

        {/* Only while Partner AI is on: a spend meter for a feature that is off would be noise. */}
        {summary?.aiUsage?.enabled && (
        <section className="cd-section cd-stack-3" aria-labelledby="ai-usage-heading">
          <div className="cd-row-between">
            <h2 id="ai-usage-heading" className="cd-section-title">Partner AI this month</h2>
            <span className="tabular-nums cd-small">
              {loading || (loadError && !summary) ? '—' : `$${(aiSpentCents / 100).toFixed(2)} / $${(aiCapCents / 100).toFixed(2)}`}
            </span>
          </div>
          {loadError && summary && <FeedbackNote tone="red" role="alert">{loadError}</FeedbackNote>}
          <div className="cd-meter-track" role="progressbar" aria-valuenow={aiPct} aria-valuemin={0} aria-valuemax={100}>
            <div
              className={aiPct >= 85 ? 'cd-meter-fill cd-meter-fill-amber' : 'cd-meter-fill'}
              style={{ width: `${aiPct}%` }}
            />
          </div>
          <p className="cd-small cd-muted">
            Only spent when you ask Partner for an AI answer. It stops at the monthly cap.
          </p>
        </section>
        )}

      </div>
    </SettingsLayout>
  )
}
