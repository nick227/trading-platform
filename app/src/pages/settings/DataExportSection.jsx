import { useState } from 'react'
import { requestAccountExport } from '../../api/shellClient.js'
import { FeedbackNote } from '../../shell/ShellPrimitives.jsx'

// Saves the server's export as files: one JSON archive, or one CSV per table.
function saveFile(name, text, type) {
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadExport(res) {
  if (res?.archive) saveFile(res.filename ?? 'cadencedesk-export.json', JSON.stringify(res.archive, null, 2), 'application/json')
  else if (res?.files) {
    for (const [name, text] of Object.entries(res.files)) saveFile(`${res.filenamePrefix ?? 'cadencedesk'}-${name}`, text, 'text/csv')
  }
}

export function DataExportSection() {
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  async function onExport(format) {
    setMessage(null)
    setError(null)
    try {
      const res = await requestAccountExport(format)
      downloadExport(res)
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
