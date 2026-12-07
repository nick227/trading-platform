import { useState } from 'react'
import RealMarketChart from './RealMarketChart'

export default function DeskChart({ symbol, chart = null }) {
  const [patternOn, setPatternOn] = useState(true)

  return (
    <section className="desk-chart" aria-label="Live market chart">
      <div className="desk-chart__toolbar">
        <span className="desk-chart__title">Live Market · 5m</span>
        <button
          type="button"
          className={`desk-chart__pattern-toggle${patternOn ? ' is-on' : ''}`}
          aria-pressed={patternOn}
          aria-label="Setup Pattern"
          onClick={() => setPatternOn((v) => !v)}
        >
          Setup Pattern
        </button>
      </div>
      <RealMarketChart symbol={symbol} interval="5" patternOn={patternOn} chart={chart} />
    </section>
  )
}
