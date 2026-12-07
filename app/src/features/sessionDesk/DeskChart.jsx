import { useState } from 'react'
import RealMarketChart from './RealMarketChart'
import { CHART_REFERENCE, planNoteLevels, practiceLevelsNote } from './planNotes.js'

export default function DeskChart({ symbol, sessionDate, isReplay = false, chart = null }) {
  const [notesOn, setNotesOn] = useState(true)
  const practiceNote = practiceLevelsNote(sessionDate, isReplay)
  const levels = planNoteLevels(chart)

  return (
    <section className="desk-chart" aria-label="Live market chart">
      <div className="desk-chart__toolbar">
        <div className="desk-chart__meta">
          <span className="desk-chart__title">Live Market · 5m</span>
          <p className="desk-chart__reference">{CHART_REFERENCE}</p>
        </div>
        <button
          type="button"
          className={`desk-chart__notes-toggle${notesOn ? ' is-on' : ''}`}
          aria-pressed={notesOn}
          onClick={() => setNotesOn((v) => !v)}
        >
          Plan Notes: {notesOn ? 'On' : 'Off'}
        </button>
      </div>

      {notesOn ? (
        <div className="desk-chart__notes">
          {practiceNote ? <p className="desk-chart__practice">{practiceNote}</p> : null}
          {levels.length > 0 ? (
            <ul className="desk-chart__levels" aria-label="Plan notes">
              {levels.map((item) => (
                <li key={item.id} className="desk-chart__level">
                  <span className="desk-chart__level-label">{item.label}</span>
                  <span className="desk-chart__level-value">{item.value}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <RealMarketChart symbol={symbol} interval="5" />
    </section>
  )
}
