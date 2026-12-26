import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  cancelResearchJob,
  getResearchExample,
  getResearchJob,
  getResearchResult,
  inspectResearchDataset,
  listResearchDatasets,
  listResearchExamples,
  previewResearchDataset,
  submitResearchJob,
} from './researchApi.js'
import {
  datasetDisplayName,
  formatAvailability,
  formatCount,
  formatDateRange,
  formatDirection,
  formatExampleQuestion,
  formatFrequency,
  formatPhase,
  formatStrength,
  formatTransformLabel,
  groupDiscoveryRelationships,
  pickPrimaryComparison,
  summarizeReliability,
} from './researchFormat.js'
import { ExploreChart } from './ExploreChart.jsx'
import { ExploreImportSheet } from './ExploreImportSheet.jsx'

const JOB_POLL_MS = 1200
const NON_CAUSATION_FOOTER = 'Historical relationships describe past data only and do not establish causation or predict future results.'

const STRENGTH_ORDER = { strong: 0, moderate: 1, weak: 2, none: 3 }
const RELIABILITY_ORDER = { supported: 0, exploratory: 1, insufficient_sample: 2, not_supported: 3 }

export function ExploreView({ selectedDatasetId = null, onSelectDataset = () => {} }) {
  const [datasets, setDatasets] = useState([])
  const [datasetsLoading, setDatasetsLoading] = useState(true)
  const [datasetsError, setDatasetsError] = useState(null)
  const [service, setService] = useState(null)
  const [examples, setExamples] = useState([])
  const [query, setQuery] = useState('')

  const [detailState, setDetailState] = useState({ id: null, data: null })
  const [previewState, setPreviewState] = useState({ id: null, points: [], totalCount: 0, isPartialPreview: false, error: null, loaded: false })

  const [mode, setMode] = useState('dataset') // 'dataset' | 'comparison' | 'discovery'
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareTargetId, setCompareTargetId] = useState('')
  const [editLeftId, setEditLeftId] = useState('')
  const [editRightId, setEditRightId] = useState('')
  const [importOpen, setImportOpen] = useState(false)

  const [activeJob, setActiveJob] = useState(null)
  const [jobError, setJobError] = useState(null)
  const [resultState, setResultState] = useState({
    result: null,
    row: null,
    rows: [],
    configuration: null,
    title: null,
    fromDiscovery: false,
    loading: false,
    error: null,
  })
  const [discoveryState, setDiscoveryState] = useState({ result: null, sort: 'reliability', asc: true })

  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const ctrl = new AbortController()
    listResearchDatasets({}, { signal: ctrl.signal })
      .then((res) => {
        if (!mountedRef.current) return
        setDatasets(res.datasets)
        setService(res.service)
        setDatasetsError(null)
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || !mountedRef.current) return
        setDatasetsError(err?.message || 'Historical data is currently unavailable.')
        if (err?.service) setService(err.service)
      })
      .finally(() => {
        if (mountedRef.current) setDatasetsLoading(false)
      })
    listResearchExamples({ signal: ctrl.signal })
      .then((rows) => { if (mountedRef.current) setExamples(rows) })
      .catch(() => { if (mountedRef.current) setExamples([]) })
    return () => ctrl.abort()
  }, [])

  const activeDataset = useMemo(() => {
    if (!datasets.length) return null
    if (selectedDatasetId) {
      const match = datasets.find((d) => d.dataset_id === selectedDatasetId)
      if (match) return match
    }
    return datasets.find((d) => d.eligible !== false) ?? datasets[0]
  }, [datasets, selectedDatasetId])

  useEffect(() => {
    if (!selectedDatasetId && activeDataset?.dataset_id) {
      onSelectDataset(activeDataset.dataset_id)
    }
  }, [selectedDatasetId, activeDataset, onSelectDataset])

  const activeId = activeDataset?.dataset_id ?? null

  useEffect(() => {
    if (!activeId) return undefined
    const ctrl = new AbortController()

    inspectResearchDataset(activeId, { signal: ctrl.signal })
      .then((data) => { if (mountedRef.current) setDetailState({ id: activeId, data }) })
      .catch(() => { if (mountedRef.current) setDetailState({ id: activeId, data: null }) })

    previewResearchDataset(activeId, '', { signal: ctrl.signal })
      .then((data) => { if (mountedRef.current) setPreviewState({ id: activeId, ...data, loaded: true }) })
      .catch((err) => {
        if (err?.name === 'AbortError' || !mountedRef.current) return
        setPreviewState({
          id: activeId,
          points: [],
          totalCount: 0,
          isPartialPreview: false,
          error: err?.message || 'Historical preview is unavailable.',
          loaded: true,
        })
      })

    return () => ctrl.abort()
  }, [activeId])

  const detail = detailState.id === activeId ? detailState.data : null
  const previewLoading = Boolean(activeId) && (previewState.id !== activeId || !previewState.loaded)
  const preview = previewState.id === activeId
    ? previewState
    : { points: [], totalCount: 0, isPartialPreview: false, error: null }

  const filteredDatasets = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return datasets
    return datasets.filter((d) => {
      const name = datasetDisplayName(d).toLowerCase()
      const id = String(d.dataset_id ?? '').toLowerCase()
      return name.includes(q) || id.includes(q)
    })
  }, [datasets, query])

  const eligibleChoices = useMemo(
    () => datasets.filter((d) => d.eligible !== false),
    [datasets],
  )

  const compareChoices = useMemo(
    () => eligibleChoices.filter((d) => d.dataset_id !== activeId),
    [eligibleChoices, activeId],
  )

  const transformFor = useCallback((datasetId, configSide = null) => {
    if (configSide?.transform) return configSide.transform
    const match = datasets.find((d) => d.dataset_id === datasetId)
    return match?.transform ?? null
  }, [datasets])

  const effectiveCompareTargetId = compareTargetId && compareTargetId !== activeId && compareChoices.some((d) => d.dataset_id === compareTargetId)
    ? compareTargetId
    : (compareChoices[0]?.dataset_id ?? '')

  const openResultPayload = useCallback((result, operation, { title = null, configuration = null } = {}) => {
    if (operation === 'discover' || result?.kind === 'discovery') {
      setDiscoveryState({ result, sort: 'reliability', asc: true })
      setResultState({ result: null, row: null, rows: [], configuration: null, title: null, fromDiscovery: false, loading: false, error: null })
      setMode('discovery')
      return
    }
    const rows = Array.isArray(result?.relationships) ? result.relationships : []
    const row = pickPrimaryComparison(rows)
    setEditLeftId(row?.left_dataset_id ?? '')
    setEditRightId(row?.right_dataset_id ?? '')
    setResultState({ result, row, rows, configuration, title, fromDiscovery: false, loading: false, error: null })
    setMode('comparison')
  }, [])

  const finishJob = useCallback(async (job) => {
    if (job?.service) setService(job.service)
    if (job?.status === 'completed' && job?.result_id) {
      try {
        const result = await getResearchResult(job.result_id)
        if (!mountedRef.current) return
        setActiveJob(null)
        setJobError(null)
        openResultPayload(result, job.operation, { configuration: job.configuration ?? null })
      } catch (err) {
        if (!mountedRef.current) return
        setActiveJob(null)
        setJobError(err?.message || 'Could not load the completed result.')
      }
      return
    }
    if (job?.status === 'failed') {
      setActiveJob(null)
      setJobError(job?.error || 'Research could not be completed.')
      return
    }
    if (job?.status === 'cancelled') {
      setActiveJob(null)
      setJobError(null)
    }
  }, [openResultPayload])

  const activeJobId = activeJob?.job_id ?? null

  useEffect(() => {
    if (!activeJobId) return undefined
    let cancelled = false
    let timer = null
    const tick = () => {
      timer = setTimeout(async () => {
        try {
          const next = await getResearchJob(activeJobId)
          if (cancelled || !mountedRef.current) return
          if (next?.service) setService(next.service)
          if (next?.status === 'completed' || next?.status === 'failed' || next?.status === 'cancelled') {
            await finishJob(next)
            return
          }
          setActiveJob(next)
          tick()
        } catch (err) {
          if (cancelled || !mountedRef.current) return
          setActiveJob(null)
          setJobError(err?.message || 'Lost connection while checking research progress.')
        }
      }, JOB_POLL_MS)
    }
    tick()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [activeJobId, finishJob])

  const runResearch = async (operation, configuration) => {
    setJobError(null)
    try {
      const job = await submitResearchJob(operation, configuration)
      if (!mountedRef.current) return
      if (job?.service) setService(job.service)
      if (job?.status === 'completed' && job?.result_id) {
        await finishJob(job)
        return
      }
      setActiveJob(job)
      setCompareOpen(false)
    } catch (err) {
      if (!mountedRef.current) return
      if (err?.service) setService(err.service)
      setJobError(err?.message || 'Could not start research.')
    }
  }

  const handleModifyComparison = (e, leftId, rightId, canRerun) => {
    e.preventDefault()
    if (!canRerun) return
    runResearch('compare', {
      left: { dataset_id: leftId },
      right: { dataset_id: rightId },
    })
  }

  const handleCancelJob = async () => {
    const jobId = activeJob?.job_id
    setActiveJob(null)
    if (!jobId) return
    try {
      await cancelResearchJob(jobId)
    } catch {
      // Already stopped or unreachable.
    }
  }

  const handleSelectDataset = (datasetId) => {
    setMode('dataset')
    setCompareOpen(false)
    setJobError(null)
    onSelectDataset(datasetId)
  }

  const handleOpenExample = async (exampleId) => {
    setActiveJob(null)
    setJobError(null)
    setCompareOpen(false)
    setResultState({ result: null, row: null, rows: [], configuration: null, title: null, fromDiscovery: false, loading: true, error: null })
    setMode('comparison')
    try {
      const ex = await getResearchExample(exampleId)
      if (!mountedRef.current) return
      const result = ex?.result
      const rows = Array.isArray(result?.relationships) ? result.relationships : []
      const row = pickPrimaryComparison(rows)
      setEditLeftId(row?.left_dataset_id ?? '')
      setEditRightId(row?.right_dataset_id ?? '')
      setResultState({ result, row, rows, configuration: ex?.configuration ?? null, title: ex?.title ?? null, fromDiscovery: false, loading: false, error: null })
    } catch (err) {
      if (!mountedRef.current) return
      setResultState({ result: null, row: null, rows: [], configuration: null, title: null, fromDiscovery: false, loading: false, error: err?.message || 'Could not open this example.' })
    }
  }

  const handleImported = (created) => {
    setDatasets((prev) => {
      const next = prev.filter((d) => d.dataset_id !== created.dataset_id)
      return [created, ...next]
    })
    setMode('dataset')
    setCompareOpen(false)
    setJobError(null)
    onSelectDataset(created.dataset_id)
  }

  const discoveryGroups = useMemo(() => {
    const groups = groupDiscoveryRelationships(discoveryState.result?.relationships)
    const dir = discoveryState.asc ? 1 : -1
    return [...groups].sort((a, b) => {
      if (discoveryState.sort === 'name') {
        return a.name.localeCompare(b.name) * dir
      }
      if (discoveryState.sort === 'strength') {
        const sA = STRENGTH_ORDER[a.primary?.strength] ?? 9
        const sB = STRENGTH_ORDER[b.primary?.strength] ?? 9
        if (sA !== sB) return (sA - sB) * dir
        return (Math.abs(Number(b.primary?.relationship_strength ?? 0)) - Math.abs(Number(a.primary?.relationship_strength ?? 0))) * dir
      }
      const rA = RELIABILITY_ORDER[a.primary?.validation_status] ?? 9
      const rB = RELIABILITY_ORDER[b.primary?.validation_status] ?? 9
      if (rA !== rB) return (rA - rB) * dir
      return (Math.abs(Number(b.primary?.relationship_strength ?? 0)) - Math.abs(Number(a.primary?.relationship_strength ?? 0))) * dir
    })
  }, [discoveryState])

  const toggleSort = (col) => {
    setDiscoveryState((prev) => ({
      ...prev,
      sort: col,
      asc: prev.sort === col ? !prev.asc : true,
    }))
  }

  const metaParts = useMemo(() => {
    if (!activeDataset) return []
    const parts = []
    const freq = formatFrequency(detail?.frequency ?? activeDataset.frequency)
    if (freq) parts.push(freq)
    const range = formatDateRange(detail?.start ?? activeDataset.start, detail?.end ?? activeDataset.end)
    if (range) parts.push(range)
    const count = detail?.n ?? preview.totalCount
    if (count > 0) parts.push(`${formatCount(count)} observations`)
    const avail = formatAvailability(detail?.knowable ?? activeDataset.knowable)
    if (avail) parts.push(avail)
    const source = detail?.source ?? activeDataset.source
    if (source) parts.push(source)
    return parts
  }, [activeDataset, detail, preview.totalCount])

  const offlineBanner = service?.worker === 'offline' ? (service.message || 'Research is offline right now. Finished studies are still readable.') : null

  return (
    <div className="explore-wrap">
      <header className="explore-intro">
        <h2>Explore</h2>
        <p className="muted small">
          Inspect historical data, import your own spreadsheet, compare two data series, or find relationships across the catalog.
        </p>
      </header>
      <div className="explore-shell">
      <aside className="explore-rail panel" aria-label="Data series">
        <div className="explore-rail-top">
          <input
            type="search"
            className="explore-search"
            placeholder="Search data series"
            aria-label="Search data series"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="btn outline small" onClick={() => setImportOpen(true)}>
            Import data
          </button>
        </div>

        <div className="explore-list" role="listbox" aria-label="Available data series">
          {datasetsLoading && (
            <p className="explore-rail-empty muted small">Loading data series…</p>
          )}
          {!datasetsLoading && datasetsError && (
            <p className="explore-rail-empty muted small">{offlineBanner ? 'No data series while research is offline.' : datasetsError}</p>
          )}
          {!datasetsLoading && !datasetsError && filteredDatasets.length === 0 && (
            <p className="explore-rail-empty muted small">No matching data series.</p>
          )}
          {!datasetsLoading && filteredDatasets.map((row) => {
            const isActive = row.dataset_id === activeId
            const disabled = row.eligible === false
            return (
              <button
                key={row.dataset_id}
                type="button"
                role="option"
                aria-selected={isActive}
                disabled={disabled}
                className={`explore-item${isActive ? ' is-active' : ''}`}
                onClick={() => handleSelectDataset(row.dataset_id)}
              >
                <span className="explore-item-name">{datasetDisplayName(row)}</span>
                {row.visibility === 'private' && (
                  <span className="explore-badge">Personal</span>
                )}
              </button>
            )
          })}
        </div>

        {examples.length > 0 && (
          <div className="explore-examples" aria-label="Example questions">
            <span className="explore-examples-label muted tiny">Example questions</span>
            {examples.map((ex) => (
              <button
                key={ex.id}
                type="button"
                className="explore-example-item"
                onClick={() => handleOpenExample(ex.id)}
              >
                {formatExampleQuestion(ex)}
              </button>
            ))}
          </div>
        )}
      </aside>

      <section className="explore-main panel" aria-label="Historical data view">
        {offlineBanner && (
          <div className="explore-status-strip" role="status">
            {offlineBanner}
          </div>
        )}

        {mode === 'dataset' && (
          <>
            <div className="panel-head explore-head">
              <div className="explore-head-left">
                <h3>{activeDataset ? datasetDisplayName(activeDataset) : 'Historical data'}</h3>
                {metaParts.length > 0 && (
                  <p className="explore-meta muted tiny tabular-nums">{metaParts.join(' · ')}</p>
                )}
              </div>
              {activeDataset && (
                <div className="explore-actions">
                  <button
                    type="button"
                    className={`btn outline small${compareOpen ? ' on' : ''}`}
                    disabled={Boolean(activeJob) || compareChoices.length === 0}
                    onClick={() => setCompareOpen((o) => !o)}
                  >
                    Compare
                  </button>
                  <button
                    type="button"
                    className="btn primary small"
                    disabled={Boolean(activeJob)}
                    onClick={() => runResearch('discover', { left: { dataset_id: activeDataset.dataset_id } })}
                  >
                    Find relationships
                  </button>
                </div>
              )}
            </div>

            <div className="explore-body">
              {compareOpen && activeDataset && (
                <form
                  className="explore-compare-bar"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!effectiveCompareTargetId) return
                    runResearch('compare', {
                      left: { dataset_id: activeDataset.dataset_id },
                      right: { dataset_id: effectiveCompareTargetId },
                    })
                  }}
                >
                  <label className="small muted" htmlFor="explore-compare-select">Compare with</label>
                  <select
                    id="explore-compare-select"
                    value={effectiveCompareTargetId}
                    onChange={(e) => setCompareTargetId(e.target.value)}
                  >
                    {compareChoices.map((d) => (
                      <option key={d.dataset_id} value={d.dataset_id}>{datasetDisplayName(d)}</option>
                    ))}
                  </select>
                  <button type="submit" className="btn primary small" disabled={!effectiveCompareTargetId}>Run</button>
                  <button type="button" className="btn ghost small" onClick={() => setCompareOpen(false)}>Cancel</button>
                </form>
              )}

              {activeJob && (
                <div className="explore-job-strip" role="status">
                  <span className="small">
                    <strong>Research in progress</strong> · {formatPhase(activeJob.progress?.phase)}
                  </span>
                  <button type="button" className="btn ghost small" onClick={handleCancelJob}>Cancel</button>
                </div>
              )}

              {jobError && (
                <p className="error small" role="alert">{jobError}</p>
              )}

              {offlineBanner && !activeDataset ? (
                <p className="muted small">Pick a data series once research is back.</p>
              ) : (
              <ExploreChart
                points={preview.points}
                label={activeDataset ? datasetDisplayName(activeDataset) : 'Historical data'}
                totalCount={detail?.n ?? preview.totalCount}
                isPartialPreview={preview.isPartialPreview}
                loading={datasetsLoading || previewLoading}
                error={!datasetsLoading && !offlineBanner ? (preview.error || datasetsError) : null}
              />
              )}
            </div>
          </>
        )}

        {mode === 'comparison' && (() => {
          const row = resultState.row
          const period = resultState.result?.comparison_period
          const heading = row
            ? `${row.left_name || datasetDisplayName(row.left_dataset_id)} and ${row.right_name || datasetDisplayName(row.right_dataset_id)}`
            : (resultState.title || 'Comparison result')
          const leftTransform = transformFor(row?.left_dataset_id, resultState.configuration?.left)
          const rightTransform = transformFor(row?.right_dataset_id, resultState.configuration?.right)
          const leftMeasure = formatTransformLabel(leftTransform)
          const rightMeasure = formatTransformLabel(rightTransform)
          const comparisonMeta = [
            period?.start && period?.end ? formatDateRange(period.start, period.end) : null,
            leftMeasure && rightMeasure ? `Comparing ${leftMeasure} against ${rightMeasure}` : null,
          ].filter(Boolean).join(' · ')
          const reliability = summarizeReliability(resultState.rows, row)
          const currentLeft = editLeftId || row?.left_dataset_id || ''
          const currentRight = editRightId || row?.right_dataset_id || ''
          const canRerun = Boolean(currentLeft && currentRight && currentLeft !== currentRight && !activeJob)
          return (
            <>
              <div className="panel-head explore-head">
                <div className="explore-head-left">
                  <h3>{heading}</h3>
                  {comparisonMeta && (
                    <p className="explore-meta muted tiny tabular-nums">{comparisonMeta}</p>
                  )}
                </div>
                <button
                  type="button"
                  className="btn outline small"
                  onClick={() => setMode(resultState.fromDiscovery ? 'discovery' : 'dataset')}
                >
                  {resultState.fromDiscovery ? 'Back to results' : 'Back'}
                </button>
              </div>

              <div className="explore-body">
                {eligibleChoices.length >= 2 && row && (
                  <form
                    className="explore-compare-bar"
                    aria-label="Modify comparison"
                    onSubmit={(e) => handleModifyComparison(e, currentLeft, currentRight, canRerun)}
                  >
                    <select
                      aria-label="First data series"
                      value={currentLeft}
                      onChange={(e) => setEditLeftId(e.target.value)}
                    >
                      {eligibleChoices.map((d) => (
                        <option key={d.dataset_id} value={d.dataset_id}>{datasetDisplayName(d)}</option>
                      ))}
                    </select>
                    <span className="muted tiny">and</span>
                    <select
                      aria-label="Second data series"
                      value={currentRight}
                      onChange={(e) => setEditRightId(e.target.value)}
                    >
                      {eligibleChoices.map((d) => (
                        <option key={d.dataset_id} value={d.dataset_id}>{datasetDisplayName(d)}</option>
                      ))}
                    </select>
                    <button type="submit" className="btn primary small" disabled={!canRerun}>
                      Compare
                    </button>
                  </form>
                )}

                {activeJob && (
                  <div className="explore-job-strip" role="status">
                    <span className="small">
                      <strong>Research in progress</strong> · {formatPhase(activeJob.progress?.phase)}
                    </span>
                    <button type="button" className="btn ghost small" onClick={handleCancelJob}>Cancel</button>
                  </div>
                )}

                {jobError && (
                  <p className="error small" role="alert">{jobError}</p>
                )}

                {resultState.loading && <p className="muted small">Loading result…</p>}
                {!resultState.loading && resultState.error && <p className="error small" role="alert">{resultState.error}</p>}
                {!resultState.loading && !resultState.error && row && (
                  <>
                    <dl className="explore-result-strip tabular-nums">
                      <div>
                        <dt>Strength</dt>
                        <dd>{formatStrength(row.strength)}</dd>
                      </div>
                      <div>
                        <dt>Reliability</dt>
                        <dd>
                          <span className={`explore-pill tone-${reliability.tone}`}>
                            {reliability.label}
                          </span>
                          {reliability.detail && (
                            <span className="explore-reliability-detail muted tiny">{reliability.detail}</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Direction</dt>
                        <dd>{formatDirection(row.direction, row.lag)}</dd>
                      </div>
                      <div>
                        <dt>Paired observations</dt>
                        <dd>{formatCount(row.observation_count ?? row.sample?.n_paired)}</dd>
                      </div>
                    </dl>

                    <ExploreChart
                      chart={row.chart}
                      leftLabel={row.left_name || datasetDisplayName(row.left_dataset_id)}
                      rightLabel={row.right_name || datasetDisplayName(row.right_dataset_id)}
                      leftTransform={leftTransform}
                      rightTransform={rightTransform}
                    />

                    <p className="explore-footnote muted tiny">{NON_CAUSATION_FOOTER}</p>
                  </>
                )}
              </div>
            </>
          )
        })()}

        {mode === 'discovery' && (
          <>
            <div className="panel-head explore-head">
              <div className="explore-head-left">
                <h3>{activeDataset ? `${datasetDisplayName(activeDataset)} — Related data` : 'Related data'}</h3>
                {discoveryState.result?.comparison_period?.start && (
                  <p className="explore-meta muted tiny tabular-nums">
                    {formatDateRange(discoveryState.result.comparison_period.start, discoveryState.result.comparison_period.end)}
                    {' · '}
                    {discoveryGroups.length} data series
                  </p>
                )}
              </div>
              <button type="button" className="btn outline small" onClick={() => setMode('dataset')}>
                Back
              </button>
            </div>

            <div className="explore-body">
              {activeJob && (
                <div className="explore-job-strip" role="status">
                  <span className="small">
                    <strong>Research in progress</strong> · {formatPhase(activeJob.progress?.phase)}
                  </span>
                  <button type="button" className="btn ghost small" onClick={handleCancelJob}>Cancel</button>
                </div>
              )}

              {jobError && (
                <p className="error small" role="alert">{jobError}</p>
              )}

              {discoveryGroups.length === 0 ? (
                <p className="muted small">No related data series were returned.</p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>
                          <button type="button" className="explore-sort-btn" onClick={() => toggleSort('name')}>Data series</button>
                        </th>
                        <th>Direction</th>
                        <th>
                          <button type="button" className="explore-sort-btn" onClick={() => toggleSort('strength')}>Strength</button>
                        </th>
                        <th>
                          <button type="button" className="explore-sort-btn" onClick={() => toggleSort('reliability')}>Reliability</button>
                        </th>
                        <th className="num">Paired observations</th>
                        <th aria-hidden="true" />
                      </tr>
                    </thead>
                    <tbody>
                      {discoveryGroups.map((group) => {
                        const row = group.primary
                        const openGroupRow = () => {
                          setEditLeftId(row.left_dataset_id ?? '')
                          setEditRightId(row.right_dataset_id ?? '')
                          setResultState({
                            result: discoveryState.result,
                            row,
                            rows: group.rows,
                            configuration: null,
                            title: null,
                            fromDiscovery: true,
                            loading: false,
                            error: null,
                          })
                          setMode('comparison')
                        }
                        return (
                          <tr
                            key={group.datasetId}
                            className="is-clickable"
                            onClick={openGroupRow}
                          >
                            <td>
                              <button
                                type="button"
                                className="row-link-btn"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openGroupRow()
                                }}
                              >
                                <strong>{group.name}</strong>
                              </button>
                            </td>
                            <td>{formatDirection(row.direction, row.lag)}</td>
                            <td>{formatStrength(row.strength)}</td>
                            <td>
                              <span className={`explore-pill tone-${group.reliability.tone}`}>
                                {group.reliability.label}
                              </span>
                            </td>
                            <td className="num tabular-nums">{formatCount(row.observation_count ?? row.sample?.n_paired)}</td>
                            <td className="row-chevron-col" aria-hidden="true">›</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <p className="explore-footnote muted tiny">{NON_CAUSATION_FOOTER}</p>
            </div>
          </>
        )}
      </section>

      <ExploreImportSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={handleImported}
      />
      </div>
    </div>
  )
}
