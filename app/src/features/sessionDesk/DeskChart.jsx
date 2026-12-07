import { useState } from 'react'
import RealMarketChart from './RealMarketChart'
import { DEFAULT_PLAYBOOK } from './playbooks.js'

const PRACTICE_NOTE = 'Practice session levels · live market chart shown for intraday structure.'

export default function DeskChart({
  symbol,
  chart = null,
  isReplay = false,
  playbookId = DEFAULT_PLAYBOOK
}) {
  const [patternOn, setPatternOn] = useState(true)

  return (
    <section className="desk-chart" aria-label="Live market chart">
      <div className="desk-chart__toolbar">
        <div className="desk-chart__meta">
          <span className="desk-chart__title">Live Market · 5m</span>
          {isReplay ? <p className="desk-chart__practice">{PRACTICE_NOTE}</p> : null}
        </div>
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
      <RealMarketChart
        symbol={symbol}
        interval="5"
        patternOn={patternOn}
        chart={chart}
        playbookId={playbookId}
      />
    </section>
  )
}
