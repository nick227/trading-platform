// Today's brief (MP3): the top of the schedule. What the day holds, in at most three lines, each labelled with how
// much to trust it and where it came from. A first-time user also sees, once, what CadenceDesk does.
import { todayBrief } from './dayPlan.js'

export function TodayBrief({ day, closedToday = false }) {
  const lines = todayBrief(day, { closedToday })
  if (!lines.length) return null
  const firstTime = !(day.events ?? []).length && !day.loggedTrades
  return (
    <section className="today-brief" aria-label="Today’s brief">
      {firstTime && <p className="today-brief-intro">CadenceDesk plans your trading day and watches the market for you. Pick a suggestion on the schedule, or add your own.</p>}
      <ul>
        {lines.map((l) => (
          <li key={l.key}>
            <span className="brief-meta"><span className={`brief-label brief-${l.key}`}>{l.label}</span><span className="brief-source">{l.source}</span></span>
            <span className="brief-text">{l.text}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
