import { useState } from 'react'
import RealMarketChart from './RealMarketChart'

export default function DeskChart({ symbol }) {
  const [patternOn, setPatternOn] = useState(true)

  return (
    <section className="desk-chart" aria-label="Live market chart">
      <div className="desk-chart__toolbar">
        <span className="desk-chart__title">Live Market · 5m</span>
        <button
          type="button"
          className={`desk-chart__pattern-toggle${patternOn ? ' is-on' : ''}`}
          aria-pressed={patternOn}
          onClick={() => setPatternOn((v) => !v)}
        >
          Setup Pattern: {patternOn ? 'On' : 'Off'}
        </button>
      </div>
      <RealMarketChart symbol={symbol} interval="5" patternOn={patternOn} />
    </section>
  )
}
