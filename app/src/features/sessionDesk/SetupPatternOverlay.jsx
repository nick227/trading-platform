import { price } from './copy.js'
import { DEFAULT_PLAYBOOK } from './playbooks.js'
import { PATTERN_SHAPE } from './patternShapes.jsx'

function labelsFrom(chart, playbookId) {
  const fade = playbookId === 'failed_auction_reversal'
  if (!chart?.lockedZone || !chart?.valueArea || chart.hardInvalidation == null) {
    return {
      target: 'Target',
      action: fade ? 'Fade' : 'Buy',
      stop: 'Stop'
    }
  }
  return {
    target: `Target · ${price(chart.valueArea.poc)}`,
    action: `${fade ? 'Fade' : 'Buy'} · ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`,
    stop: `Stop · ${price(chart.hardInvalidation)}`
  }
}

/** Levels layout differs for short (failed break) vs long setups. */
function levelGeometry(playbookId) {
  if (playbookId === 'failed_auction_reversal') {
    return {
      stopY: 72,
      zoneY: 132,
      zoneH: 52,
      targetY: 248,
      stopLabelY: 76,
      zoneLabelY: 162,
      targetLabelY: 252
    }
  }
  if (playbookId === 'range_breakout_squeeze') {
    return {
      targetY: 72,
      zoneY: 148,
      zoneH: 44,
      stopY: 228,
      targetLabelY: 76,
      zoneLabelY: 174,
      stopLabelY: 232
    }
  }
  return {
    targetY: 88,
    zoneY: 148,
    zoneH: 52,
    stopY: 248,
    targetLabelY: 92,
    zoneLabelY: 178,
    stopLabelY: 252
  }
}

export default function SetupPatternOverlay({
  active,
  chart = null,
  playbookId = DEFAULT_PLAYBOOK
}) {
  const labels = labelsFrom(chart, playbookId)
  const geo = levelGeometry(playbookId)
  const Shape = PATTERN_SHAPE[playbookId] ?? PATTERN_SHAPE[DEFAULT_PLAYBOOK]
  const zoneClass = playbookId === 'failed_auction_reversal'
    ? 'desk-pattern__zone desk-pattern__zone--fade'
    : 'desk-pattern__zone'

  return (
    <div
      className={`desk-pattern${active ? ' is-on' : ''}`}
      aria-hidden={!active}
    >
      <svg
        className="desk-pattern__svg"
        viewBox="0 0 260 320"
        role="img"
        aria-label={`Projected ${playbookId.split('_').join(' ')} setup`}
      >
        <title>Projected setup pattern</title>
        <Shape />

        <line x1="16" y1={geo.targetY} x2="168" y2={geo.targetY} className="desk-pattern__target" />
        <text x="248" y={geo.targetLabelY} textAnchor="end" className="desk-pattern__label desk-pattern__label--target">
          {labels.target}
        </text>

        <rect x="16" y={geo.zoneY} width="152" height={geo.zoneH} rx="3" className={zoneClass} />
        <text
          x="248"
          y={geo.zoneLabelY}
          textAnchor="end"
          className={`desk-pattern__label ${playbookId === 'failed_auction_reversal' ? 'desk-pattern__label--fade' : 'desk-pattern__label--zone'}`}
        >
          {labels.action}
        </text>

        <line x1="16" y1={geo.stopY} x2="168" y2={geo.stopY} className="desk-pattern__stop" />
        <text x="248" y={geo.stopLabelY} textAnchor="end" className="desk-pattern__label desk-pattern__label--stop">
          {labels.stop}
        </text>
      </svg>
    </div>
  )
}
