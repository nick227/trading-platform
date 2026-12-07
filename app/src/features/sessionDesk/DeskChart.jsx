import { useEffect, useRef, useState } from 'react'
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart
} from 'lightweight-charts'
import {
  CHART_WHY,
  overlayLegend,
  planOverlayLines,
  toChartSeries,
  visiblePriceRange
} from './chartData.js'
import { instrumentLabel } from './instruments.js'

const LINE_STYLES = [LineStyle.Solid, LineStyle.Dotted, LineStyle.Dashed, LineStyle.LargeDashed]

function clearPriceLines(series, lines) {
  for (const line of lines) series.removePriceLine(line)
}

function buildPriceLines(series, chart) {
  return planOverlayLines(chart).map((line) =>
    series.createPriceLine({
      price: line.price,
      color: line.color,
      lineWidth: line.lineWidth,
      lineStyle: LINE_STYLES[line.lineStyle] ?? LineStyle.Solid,
      title: line.title,
      axisLabelVisible: line.axisLabelVisible
    })
  )
}

function updateZoneBand(bandEl, series, chart, enabled) {
  if (!bandEl || !series) return
  if (!enabled) {
    bandEl.hidden = true
    return
  }
  const yHigh = series.priceToCoordinate(chart.lockedZone.high)
  const yLow = series.priceToCoordinate(chart.lockedZone.low)
  if (yHigh == null || yLow == null) {
    bandEl.hidden = true
    return
  }
  const top = Math.min(yHigh, yLow)
  const height = Math.abs(yLow - yHigh)
  bandEl.hidden = false
  bandEl.style.top = `${top}px`
  bandEl.style.height = `${Math.max(height, 2)}px`
}

export default function DeskChart({ chart, asset = 'MNQ', sessionDate }) {
  const hostRef = useRef(null)
  const bandRef = useRef(null)
  const apiRef = useRef(null)
  const linesRef = useRef([])
  const [overlayOn, setOverlayOn] = useState(true)
  const overlayOnRef = useRef(true)
  overlayOnRef.current = overlayOn

  useEffect(() => {
    const host = hostRef.current
    if (!host || !chart) return undefined

    const { candles, volumes } = toChartSeries(chart)
    const lw = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#f7faf8' },
        textColor: '#475569',
        fontFamily: 'Inter Variable, Inter, system-ui, sans-serif',
        fontSize: 11,
        attributionLogo: false
      },
      grid: {
        vertLines: { color: 'rgba(15, 23, 42, 0.06)' },
        horzLines: { color: 'rgba(15, 23, 42, 0.06)' }
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false }
    })

    const candlesSeries = lw.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#64748b',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#64748b',
      autoscaleInfoProvider: () => ({
        priceRange: visiblePriceRange(chart, overlayOnRef.current)
      })
    })
    candlesSeries.setData(candles)

    const volumeSeries = lw.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume'
    })
    lw.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 }
    })
    lw.priceScale('right').applyOptions({
      scaleMargins: { top: 0.08, bottom: 0.22 }
    })
    volumeSeries.setData(volumes)

    linesRef.current = []
    if (overlayOnRef.current) {
      linesRef.current = buildPriceLines(candlesSeries, chart)
    }
    updateZoneBand(bandRef.current, candlesSeries, chart, overlayOnRef.current)
    lw.timeScale().fitContent()

    const syncBand = () =>
      updateZoneBand(bandRef.current, candlesSeries, chart, overlayOnRef.current)

    lw.timeScale().subscribeVisibleLogicalRangeChange(syncBand)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncBand)
    ro?.observe(host)

    apiRef.current = { lw, candlesSeries, chart }
    return () => {
      ro?.disconnect()
      clearPriceLines(candlesSeries, linesRef.current)
      linesRef.current = []
      apiRef.current = null
      lw.remove()
    }
  }, [chart])

  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    clearPriceLines(api.candlesSeries, linesRef.current)
    linesRef.current = overlayOn ? buildPriceLines(api.candlesSeries, api.chart) : []
    api.candlesSeries.applyOptions({
      autoscaleInfoProvider: () => ({
        priceRange: visiblePriceRange(api.chart, overlayOn)
      })
    })
    api.lw.timeScale().fitContent()
    updateZoneBand(bandRef.current, api.candlesSeries, api.chart, overlayOn)
  }, [overlayOn])

  if (!chart) return null

  const label = instrumentLabel(asset)
  const legend = overlayLegend(chart)
  const dateLabel = sessionDate ?? chart.bars?.[0]?.timestamp?.slice(0, 10) ?? 'session'

  return (
    <section className="desk-chart" aria-label={`${label} session market chart`}>
      <div className="desk-chart__toolbar">
        <div className="desk-chart__meta">
          <span className="desk-chart__asset">{label}</span>
          <span className="desk-chart__session">{dateLabel} · session bars</span>
        </div>
        <button
          type="button"
          className={`desk-chart__overlay-toggle${overlayOn ? ' is-on' : ''}`}
          aria-pressed={overlayOn}
          onClick={() => setOverlayOn((v) => !v)}
        >
          Plan Overlay: {overlayOn ? 'On' : 'Off'}
        </button>
      </div>

      {overlayOn ? <p className="desk-chart__why">{CHART_WHY}</p> : null}

      <div className="desk-chart__stage">
        <div ref={hostRef} className="desk-chart__canvas" />
        <div ref={bandRef} className="desk-chart__zone-band" hidden aria-hidden="true" />
      </div>

      {overlayOn ? (
        <ul className="desk-chart__legend" aria-label="Plan overlay levels">
          {legend.map((item) => (
            <li key={item.tone} className={`desk-chart__legend-item desk-chart__legend-item--${item.tone}`}>
              {item.label}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
