import { useState } from 'react'
import { requestAccountExport } from '../../api/shellClient.js'
import { FeedbackNote } from '../../shell/ShellPrimitives.jsx'

export function DataExportSection() {
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  async function onExport(format) {
    setMessage(null)
    setError(null)
    try {
      const res = await requestAccountExport(format)
      setMessage(res?.message ?? `Export prepared (${format.toUpperCase()}). Rate-limited to one export per hour.`)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="export-heading">
      <h2 id="export-heading" className="cd-section-title">Export your data</h2>
      <p className="cd-small cd-muted">
        Download your profile, settings, watchlist, calendar events, version history, fills, daily reports, and AI turns. Passwords, 2FA secrets, and broker tokens are never included.
      </p>
      <div className="cd-row">
        <button type="button" className="cd-btn cd-btn-secondary" onClick={() => onExport('json')}>
          Export JSON
        </button>
        <button type="button" className="cd-btn cd-btn-secondary" onClick={() => onExport('csv')}>
          Export CSV (fills and reports)
        </button>
      </div>
      <FeedbackNote tone="green">{message}</FeedbackNote>
      {error && <p className="cd-field-error" role="alert">{error}</p>}
    </section>
  )
}
