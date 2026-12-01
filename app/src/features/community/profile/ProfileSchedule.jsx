import { useState } from 'react'
import { ContentState } from '../../../components/content/ContentBlocks'
import ProfileCalendar from '../ProfileCalendar'

/** Upcoming items first. The month opens only when asked. */
export default function ProfileSchedule({ handle, schedules = [], runtimeSchedule = null }) {
  const [open, setOpen] = useState(false)
  const slots = schedules.flatMap(schedule => (schedule.slots || []).map(slot => ({
    key: `${schedule.id}-${slot.slotKey}`,
    title: slot.title,
    when: slot.cadenceLabel
  })))
  const upcoming = slots.length ? slots : (runtimeSchedule?.slots || []).map(slot => ({
    key: slot.slotKey,
    title: slot.title,
    when: slot.time
  }))
  return (
    <section className="tl-studio-card" data-testid="section-schedules" aria-label="Schedule">
      <h2>Schedule</h2>
      {upcoming.length === 0
        ? <ContentState title="No schedule" testId="schedules-empty" />
        : <ul className="tl-upcoming">{upcoming.map(slot => <li key={slot.key}><span>{slot.title}</span><span className="tl-muted">{slot.when}</span></li>)}</ul>}
      <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => setOpen(value => !value)}>{open ? 'Hide calendar' : 'Calendar'}</button>
      {open && <ProfileCalendar handle={handle} />}
    </section>
  )
}
