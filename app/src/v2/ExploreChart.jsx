import { useEffect, useMemo, useRef, useState } from 'react'
import { formatCount, formatDateShort, formatTransformLabel, formatTransformedValue, formatValue, niceTicks } from './researchFormat.js'

const SINGLE_PAD = { top: 20, right: 20, bottom: 32, left: 60 }
const DUAL_PAD = { top: 26, right: 20, bottom: 32, left: 60 }
const TRACK_GAP = 42

function useChartSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => setSize({ width: Math.floor(el.clientWidth), height: Math.floor(el.clientHeight) })
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

function buildLinePath(coords) {
  if (coords.length === 0) return ''
  return coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

function rawBounds(values) {
  let min = Infinity
  let max = -Infinity
  for (const v of values) {
    if (v == null || Number.isNaN(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  if (!Number.isFinite(min)) return [0, 1]
  return [min, max]
}

function formatTickLabel(isoDate, sameMonth, sameYear) {
  const text = String(isoDate ?? '').slice(0, 10)
  if (!sameMonth && !sameYear) return text.slice(0, 7)
  if (sameMonth) return formatDateShort(text).replace(/, \d{4}$/, '')
  return text.slice(0, 7)
}

function dateTicks(dates) {
  if (!dates.length) return []
  if (dates.length === 1) return [{ index: 0, label: formatDateShort(dates[0]) }]
  const first = String(dates[0]).slice(0, 10)
  const last = String(dates[dates.length - 1]).slice(0, 10)
  const sameMonth = first.slice(0, 7) === last.slice(0, 7)
  const sameYear = first.slice(0, 4) === last.slice(0, 4)
  const mid = Math.floor((dates.length - 1) / 2)
  const ticks = [
    { index: 0, label: formatTickLabel(first, sameMonth, sameYear) },
    { index: dates.length - 1, label: formatTickLabel(last, sameMonth, sameYear) },
  ]
  if (dates.length >= 5 && mid > 0 && mid < dates.length - 1) {
    ticks.splice(1, 0, { index: mid, label: formatTickLabel(dates[mid], sameMonth, sameYear) })
  }
  return ticks
}

function buildTrack(values, top, height, xAt, tickCount = 2) {
  const [rawMin, rawMax] = rawBounds(values)
  const [domainMin, domainMax, ticks] = niceTicks(rawMin, rawMax, tickCount)
  const span = domainMax - domainMin || 1
  const yAt = (v) => top + (1 - (v - domainMin) / span) * height
  const coords = []
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] == null) continue
    coords.push([xAt(i), yAt(values[i])])
  }
  const hasZero = domainMin < 0 && domainMax > 0
  return {
    top,
    height,
    yAt,
    path: buildLinePath(coords),
    ticks: ticks.map((v) => ({ v, y: yAt(v) })),
    zeroY: hasZero ? yAt(0) : null,
  }
}

export function ExploreChart({
  points = null,
  chart = null,
  label = 'Historical data',
  leftLabel = '',
  rightLabel = '',
  leftTransform = null,
  rightTransform = null,
  totalCount = 0,
  isPartialPreview = false,
  loading = false,
  error = null,
}) {
  const wrapRef = useRef(null)
  const measured = useChartSize(wrapRef)
  const dualMode = Boolean(chart)
  const width = measured.width > 0 ? measured.width : 640
  const defaultHeight = dualMode ? 360 : 280
  const height = measured.height > 0 ? measured.height : defaultHeight
  const [hoverIdx, setHoverIdx] = useState(null)

  const model = useMemo(() => {
    if (dualMode) {
      if (chart?.omitted) return { empty: true, reason: 'omitted' }
      const dates = Array.isArray(chart?.dates) ? chart.dates : []
      const left = Array.isArray(chart?.left) ? chart.left : []
      const right = Array.isArray(chart?.right) ? chart.right : []
      const len = Math.min(dates.length, left.length, right.length)
      if (len < 2) return { empty: true, reason: 'empty' }
      const sliceDates = dates.slice(0, len)
      const sliceLeft = left.slice(0, len).map((v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v)))
      const sliceRight = right.slice(0, len).map((v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v)))
      const plotW = Math.max(80, width - DUAL_PAD.left - DUAL_PAD.right)
      const totalInnerH = Math.max(140, height - DUAL_PAD.top - DUAL_PAD.bottom - TRACK_GAP)
      const trackH = totalInnerH / 2
      const xAt = (i) => DUAL_PAD.left + (i / (len - 1)) * plotW

      const topTrack = buildTrack(sliceLeft, DUAL_PAD.top, trackH, xAt, 2)
      const bottomTop = DUAL_PAD.top + trackH + TRACK_GAP
      const bottomTrack = buildTrack(sliceRight, bottomTop, trackH, xAt, 2)
      const dividerY = DUAL_PAD.top + trackH + TRACK_GAP / 2 - 6

      return {
        empty: false,
        dual: true,
        pad: DUAL_PAD,
        plotW,
        len,
        dates: sliceDates,
        left: sliceLeft,
        right: sliceRight,
        xAt,
        topTrack,
        bottomTrack,
        dividerY,
        crosshairTop: DUAL_PAD.top,
        crosshairBottom: bottomTop + trackH,
        ticks: dateTicks(sliceDates),
      }
    }

    const list = Array.isArray(points) ? points : []
    if (list.length < 2) return { empty: true, reason: 'empty' }
    const dates = list.map((p) => p.date)
    const values = list.map((p) => p.value)
    const plotW = Math.max(80, width - SINGLE_PAD.left - SINGLE_PAD.right)
    const plotH = Math.max(80, height - SINGLE_PAD.top - SINGLE_PAD.bottom)
    const xAt = (i) => SINGLE_PAD.left + (i / (list.length - 1)) * plotW
    const track = buildTrack(values, SINGLE_PAD.top, plotH, xAt, 3)
    const firstX = xAt(0)
    const lastX = xAt(list.length - 1)
    const baseY = SINGLE_PAD.top + plotH
    const areaPath = `${track.path} L${lastX.toFixed(1)},${baseY.toFixed(1)} L${firstX.toFixed(1)},${baseY.toFixed(1)} Z`

    return {
      empty: false,
      dual: false,
      pad: SINGLE_PAD,
      plotW,
      len: list.length,
      dates,
      values,
      xAt,
      track,
      areaPath,
      crosshairTop: SINGLE_PAD.top,
      crosshairBottom: SINGLE_PAD.top + plotH,
      ticks: dateTicks(dates),
    }
  }, [dualMode, chart, points, width, height])

  const handlePointerMove = (e) => {
    if (model.empty || !wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left - model.pad.left
    const ratio = Math.max(0, Math.min(1, x / model.plotW))
    setHoverIdx(Math.round(ratio * (model.len - 1)))
  }

  const activeHover = hoverIdx != null && !model.empty && hoverIdx < model.len ? hoverIdx : null
  const leftUnitLabel = formatTransformLabel(leftTransform)
  const rightUnitLabel = formatTransformLabel(rightTransform)
  const topTrackTitle = `${leftLabel || 'First series'}${leftUnitLabel ? ` — ${leftUnitLabel}` : ''}`
  const bottomTrackTitle = `${rightLabel || 'Second series'}${rightUnitLabel ? ` — ${rightUnitLabel}` : ''}`
  const partialBanner = !loading && !error && !model.empty && isPartialPreview && totalCount > model.len
    ? `Showing first ${formatCount(model.len)} of ${formatCount(totalCount)} observations (${formatDateShort(model.dates[0])} – ${formatDateShort(model.dates[model.len - 1])}). Full-history chart preview is pending backend support.`
    : null

  return (
    <div className="explore-chart-block">
      {partialBanner && (
        <p className="explore-preview-banner small tabular-nums" role="status">
          {partialBanner}
        </p>
      )}
      <div
        className={`explore-chart-wrap${dualMode ? ' is-dual' : ''}`}
        ref={wrapRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIdx(null)}
      >
        {loading && (
          <div className="explore-chart-empty muted small">Loading historical data…</div>
        )}
        {!loading && error && (
          <div className="explore-chart-empty muted small">{error}</div>
        )}
        {!loading && !error && model.empty && (
          <div className="explore-chart-empty muted small">
            {model.reason === 'omitted'
              ? 'Chart preview was omitted to keep the result compact.'
              : 'Not enough observations to draw a chart yet.'}
          </div>
        )}
        {!loading && !error && !model.empty && (
          <svg
            className="explore-chart-svg"
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={dualMode ? `${leftLabel} and ${rightLabel} historical chart` : `${label} historical chart`}
          >
            {model.dual ? (
              <>
                <g className="explore-track">
                  <rect className="explore-track-swatch-left" x={model.pad.left} y={model.topTrack.top - 14} width={10} height={2} rx={1} />
                  <text className="explore-track-label" x={model.pad.left + 16} y={model.topTrack.top - 9}>
                    {topTrackTitle}
                  </text>
                  {model.topTrack.ticks.map((t) => (
                    <g key={`top-${t.v}`}>
                      <line className="explore-grid" x1={model.pad.left} x2={width - model.pad.right} y1={t.y} y2={t.y} />
                      <text className="explore-axis-text tabular-nums" x={model.pad.left - 8} y={t.y + 4} textAnchor="end">
                        {formatTransformedValue(t.v, leftTransform)}
                      </text>
                    </g>
                  ))}
                  {model.topTrack.zeroY != null && (
                    <line className="explore-zero-line" x1={model.pad.left} x2={width - model.pad.right} y1={model.topTrack.zeroY} y2={model.topTrack.zeroY} />
                  )}
                  <path d={model.topTrack.path} className="explore-line explore-line-left" />
                </g>

                <line className="explore-track-divider" x1={model.pad.left} x2={width - model.pad.right} y1={model.dividerY} y2={model.dividerY} />

                <g className="explore-track">
                  <rect className="explore-track-swatch-right" x={model.pad.left} y={model.bottomTrack.top - 14} width={10} height={2} rx={1} />
                  <text className="explore-track-label" x={model.pad.left + 16} y={model.bottomTrack.top - 9}>
                    {bottomTrackTitle}
                  </text>
                  {model.bottomTrack.ticks.map((t) => (
                    <g key={`bot-${t.v}`}>
                      <line className="explore-grid" x1={model.pad.left} x2={width - model.pad.right} y1={t.y} y2={t.y} />
                      <text className="explore-axis-text tabular-nums" x={model.pad.left - 8} y={t.y + 4} textAnchor="end">
                        {formatTransformedValue(t.v, rightTransform)}
                      </text>
                    </g>
                  ))}
                  {model.bottomTrack.zeroY != null && (
                    <line className="explore-zero-line" x1={model.pad.left} x2={width - model.pad.right} y1={model.bottomTrack.zeroY} y2={model.bottomTrack.zeroY} />
                  )}
                  <path d={model.bottomTrack.path} className="explore-line explore-line-right" />
                </g>
              </>
            ) : (
              <>
                {model.track.ticks.map((t) => (
                  <g key={t.v}>
                    <line className="explore-grid" x1={model.pad.left} x2={width - model.pad.right} y1={t.y} y2={t.y} />
                    <text className="explore-axis-text tabular-nums" x={model.pad.left - 8} y={t.y + 4} textAnchor="end">
                      {formatValue(t.v)}
                    </text>
                  </g>
                ))}
                {model.track.zeroY != null && (
                  <line className="explore-zero-line" x1={model.pad.left} x2={width - model.pad.right} y1={model.track.zeroY} y2={model.track.zeroY} />
                )}
                <path d={model.areaPath} className="explore-area" />
                <path d={model.track.path} className="explore-line explore-line-left" />
              </>
            )}

            {model.ticks.map((t) => (
              <text
                key={`${t.index}-${t.label}`}
                className="explore-axis-text tabular-nums"
                x={model.xAt(t.index)}
                y={height - 10}
                textAnchor={t.index === 0 ? 'start' : t.index === model.len - 1 ? 'end' : 'middle'}
              >
                {t.label}
              </text>
            ))}

            {activeHover != null && (
              <line
                className="explore-crosshair"
                x1={model.xAt(activeHover)}
                x2={model.xAt(activeHover)}
                y1={model.crosshairTop}
                y2={model.crosshairBottom}
              />
            )}
          </svg>
        )}

        {activeHover != null && (
          <div className="explore-chart-readout tabular-nums" role="status">
            <strong>{formatDateShort(model.dates[activeHover])}</strong>
            {model.dual ? (
              <>
                <span>{leftLabel}: {formatTransformedValue(model.left[activeHover], leftTransform)}</span>
                <span>{rightLabel}: {formatTransformedValue(model.right[activeHover], rightTransform)}</span>
              </>
            ) : (
              <span>{formatValue(model.values[activeHover])}</span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
