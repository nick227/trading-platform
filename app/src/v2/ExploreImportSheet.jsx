import { useEffect, useRef, useState } from 'react'
import { importDatasetUpload, previewDatasetUpload, renamePersonalDataset } from './researchApi.js'
import { formatFrequency, slugifyDatasetName, titleFromFilename } from './researchFormat.js'

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const idx = result.indexOf(',')
      resolve(idx >= 0 ? result.slice(idx + 1) : result)
    }
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.readAsDataURL(file)
  })
}

function readFileAsText(file) {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.readAsText(file)
  })
}

export function ExploreImportSheet({ open, onClose, onImported }) {
  const fileInputRef = useRef(null)
  const [pasteMode, setPasteMode] = useState(false)
  const [pastedText, setPastedText] = useState('')
  const [sourcePayload, setSourcePayload] = useState(null)
  const [preview, setPreview] = useState(null)
  const [title, setTitle] = useState('')
  const [dateCol, setDateCol] = useState('')
  const [valueCol, setValueCol] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  if (!open) return null

  const resetForm = () => {
    setSourcePayload(null)
    setPreview(null)
    setTitle('')
    setDateCol('')
    setValueCol('')
    setError(null)
  }

  const runPreview = async (payload, defaultTitle) => {
    setBusy(true)
    setError(null)
    try {
      const result = await previewDatasetUpload(payload)
      setSourcePayload(payload)
      setPreview(result)
      setTitle(defaultTitle)
      const mapping = result?.proposal?.mapping ?? {}
      setDateCol(mapping.applies_at ?? '')
      setValueCol(Array.isArray(mapping.values) && mapping.values[0] ? mapping.values[0] : '')
    } catch (err) {
      setError(err?.message || 'Could not preview this file.')
    } finally {
      setBusy(false)
    }
  }

  const handleFile = async (file) => {
    if (!file) return
    const isExcel = /\.xlsx?$/i.test(file.name)
    try {
      const content = isExcel ? await readFileAsBase64(file) : await readFileAsText(file)
      const payload = {
        filename: file.name,
        content,
        encoding: isExcel ? 'base64' : 'utf-8',
      }
      await runPreview(payload, titleFromFilename(file.name))
    } catch (err) {
      setError(err?.message || 'Could not read the selected file.')
    }
  }

  const handlePastePreview = async () => {
    const trimmed = pastedText.trim()
    if (!trimmed) {
      setError('Paste CSV or tab-separated rows first.')
      return
    }
    await runPreview(
      { filename: 'pasted_data.csv', content: trimmed, encoding: 'utf-8', pasted: true },
      'Personal data',
    )
  }

  const handleImport = async () => {
    if (!sourcePayload || !preview) return
    const friendlyTitle = title.trim() || 'Personal data'
    const slug = slugifyDatasetName(friendlyTitle)
    const baseMapping = preview?.proposal?.mapping ?? {}
    const mapping = {
      ...baseMapping,
      applies_at: dateCol || baseMapping.applies_at || null,
      values: valueCol ? [valueCol] : (baseMapping.values ?? []),
    }
    setBusy(true)
    setError(null)
    try {
      const created = await importDatasetUpload({
        ...sourcePayload,
        name: slug,
        confirm: true,
        mapping,
      })
      const createdId = created?.datasets?.[0]?.dataset_id || created?.dataset_id || created?.id || `user:${slug}`
      if (friendlyTitle && friendlyTitle !== slug) {
        try {
          await renamePersonalDataset(createdId, friendlyTitle)
        } catch {
          // Non-fatal: the dataset was already imported with its valid slug.
        }
      }
      onImported({
        dataset_id: createdId,
        name: friendlyTitle,
        title: friendlyTitle,
        frequency: created?.frequency ?? preview?.proposal?.frequency ?? null,
        knowable: created?.knowable ?? null,
        visibility: 'private',
        eligible: true,
      })
      resetForm()
      onClose()
    } catch (err) {
      setError(err?.message || 'Could not import this data series.')
    } finally {
      setBusy(false)
    }
  }

  const proposal = preview?.proposal ?? null
  const columns = Array.isArray(proposal?.columns) ? proposal.columns : []
  const ambiguities = Array.isArray(proposal?.ambiguities) ? proposal.ambiguities : []
  const hasDateAmbiguity = ambiguities.some((a) => String(a?.code ?? '').includes('date'))
  const hasValueAmbiguity = ambiguities.some((a) => String(a?.code ?? '').includes('value') || String(a?.code ?? '').includes('numeric'))
  const previewRows = Array.isArray(preview?.preview_rows) ? preview.preview_rows.slice(0, 5) : []
  const previewCols = previewRows[0] ? Object.keys(previewRows[0]) : []
  const unknownAvailability = proposal?.mapping?.availability === 'unknown'

  return (
    <div
      className="explore-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="explore-import-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="explore-sheet panel">
        <div className="panel-head">
          <h2 id="explore-import-title">Import data</h2>
          <button type="button" className="btn ghost small" onClick={onClose} aria-label="Close import">Close</button>
        </div>

        <div className="explore-sheet-body">
          {!preview && (
            <>
              <div className="segmented explore-import-mode" role="group" aria-label="Import source">
                <button type="button" className={!pasteMode ? 'on' : ''} onClick={() => setPasteMode(false)}>Upload file</button>
                <button type="button" className={pasteMode ? 'on' : ''} onClick={() => setPasteMode(true)}>Paste rows</button>
              </div>

              {!pasteMode ? (
                <div
                  className={`explore-dropzone${dragActive ? ' is-drag' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setDragActive(true) }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragActive(false)
                    const file = e.dataTransfer?.files?.[0]
                    if (file) handleFile(file)
                  }}
                >
                  <p className="small">Drop a CSV, TSV, or Excel file here.</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.xlsx"
                    className="sr-only"
                    aria-label="Choose data file"
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="btn outline small"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {busy ? 'Reading file…' : 'Choose file'}
                  </button>
                </div>
              ) : (
                <div className="explore-paste-wrap">
                  <textarea
                    rows={6}
                    placeholder={'date,value\n2022-01-01,100\n2022-02-01,104'}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    aria-label="Paste CSV or tab-separated data"
                  />
                  <button type="button" className="btn outline small" disabled={busy} onClick={handlePastePreview}>
                    {busy ? 'Previewing…' : 'Preview data'}
                  </button>
                </div>
              )}
            </>
          )}

          {preview && (
            <>
              <label className="explore-field">
                <span className="small muted">Name</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="My data series"
                />
              </label>

              <div className="explore-detected-strip small tabular-nums">
                <span>Date: <strong>{dateCol || '—'}</strong></span>
                <span>Value: <strong>{valueCol || '—'}</strong></span>
                {proposal?.frequency && <span>{formatFrequency(proposal.frequency)}</span>}
              </div>

              {(hasDateAmbiguity || hasValueAmbiguity) && (
                <div className="explore-clarify-grid">
                  {hasDateAmbiguity && (
                    <label className="explore-field">
                      <span className="small muted">Date column</span>
                      <select value={dateCol} onChange={(e) => setDateCol(e.target.value)}>
                        <option value="">Choose column</option>
                        {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </label>
                  )}
                  {hasValueAmbiguity && (
                    <label className="explore-field">
                      <span className="small muted">Value column</span>
                      <select value={valueCol} onChange={(e) => setValueCol(e.target.value)}>
                        <option value="">Choose column</option>
                        {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {unknownAvailability && (
                <p className="muted tiny explore-note">
                  Historical release timing is not specified, so comparisons will be marked descriptive.
                </p>
              )}

              {preview?.duplicate && (
                <p className="muted tiny explore-note">
                  This file matches a data series you already imported.
                </p>
              )}

              {previewRows.length > 0 && previewCols.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {previewCols.map((col) => <th key={col}>{col}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((row, i) => (
                        <tr key={i}>
                          {previewCols.map((col) => (
                            <td key={col} className="tabular-nums">{String(row[col] ?? '')}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {error && <p className="error small" role="alert">{error}</p>}
        </div>

        <div className="explore-sheet-foot">
          {preview ? (
            <>
              <button type="button" className="btn ghost small" disabled={busy} onClick={resetForm}>Choose another</button>
              <button type="button" className="btn primary small" disabled={busy || !dateCol || !valueCol} onClick={handleImport}>
                {busy ? 'Importing…' : 'Import'}
              </button>
            </>
          ) : (
            <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
          )}
        </div>
      </div>
    </div>
  )
}
