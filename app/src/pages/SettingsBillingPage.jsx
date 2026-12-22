import { useState } from 'react'
import { BRAND } from '../config/brand.js'
import {
  getBillingSummary,
  saveMarketDataAttestation,
  createCheckoutSession,
  createBillingPortal,
} from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'

export function SettingsBillingPage() {
  usePageTitle('Billing')
  const { data: summary, loading, error: loadError, reload } = useShellQuery(getBillingSummary)
  const [selectedAttestation, setSelectedAttestation] = useState(null)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const attestation = selectedAttestation ?? summary?.marketDataAttestation ?? 'none'
  const plan = summary?.plan ?? 'BETA'
  const isBeta = plan === 'BETA'
  const aiSpentCents = summary?.aiUsage?.spentCents ?? 0
  const aiCapCents = summary?.aiUsage?.budgetCents ?? 2500
  const aiPct = aiCapCents > 0 ? Math.min(100, Math.round((aiSpentCents / aiCapCents) * 100)) : 0

  async function onSaveAttestation(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await saveMarketDataAttestation(attestation)
      setMessage('Subscriber status saved.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function onOpenCheckout() {
    setError(null)
    try {
      const res = await createCheckoutSession()
      if (res?.url) window.location.assign(res.url)
      else setMessage('Public billing is not enabled during the closed beta.')
    } catch (err) {
      setError(err.message)
    }
  }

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
        <PageHeader
          eyebrow="Settings"
          title="Billing"
          description="Plan details, Ask AI monthly usage cap, and market data subscriber status."
          containerClassName="cd-stack-2"
        />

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
                <p className="cd-small cd-muted tabular-nums">Current period ends: {summary.endsAt}</p>
              )}
              <div className="cd-row">
                {isBeta ? (
                  <button type="button" className="cd-btn cd-btn-secondary" onClick={onOpenCheckout}>
                    Manage future subscription
                  </button>
                ) : (
                  <button type="button" className="cd-btn cd-btn-secondary" onClick={onOpenPortal}>
                    Open billing portal
                  </button>
                )}
              </div>
            </>
          )}
          <FeedbackNote>
            Flat monthly software fee only. Zero commissions, zero payment for order flow, and zero per-trade fees.
          </FeedbackNote>
        </section>

        <section className="cd-section cd-stack-3" aria-labelledby="ai-usage-heading">
          <div className="cd-row-between">
            <h2 id="ai-usage-heading" className="cd-section-title">Ask AI monthly usage</h2>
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
            On-demand only. Pauses cleanly if the monthly cap is reached.
          </p>
        </section>

        <section className="cd-section cd-stack-4" aria-labelledby="attestation-heading">
          <h2 id="attestation-heading" className="cd-section-title">Market data subscriber status</h2>
          <p className="cd-small cd-muted">
            Not required during the BYO beta. Captured ahead of any future centralized exchange-licensed market data feed.
          </p>
          <form className="cd-stack-4" onSubmit={onSaveAttestation}>
            <label className="cd-field">
              <span className="cd-field-label">Subscriber classification</span>
              <select
                className="cd-select"
                value={attestation}
                onChange={(e) => setSelectedAttestation(e.target.value)}
              >
                <option value="none">Not declared yet</option>
                <option value="non_professional">Non-Professional (personal investing only)</option>
                <option value="professional">Professional (commercial or registered use)</option>
              </select>
            </label>
            <FeedbackNote tone="green">{message}</FeedbackNote>
            {error && <p className="cd-field-error" role="alert">{error}</p>}
            <div>
              <button type="submit" className="cd-btn cd-btn-secondary" disabled={busy}>
                {busy ? 'Saving…' : 'Save status'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </SettingsLayout>
  )
}
