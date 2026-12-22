// A quiet "?" next to a metric label: one mechanical definition on hover, focus, or tap.
import { useId, useState } from 'react'
import { GLOSS } from './guide.js'

export function Gloss({ term }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const text = GLOSS[term]
  if (!text) return null
  return (
    <span className="gloss" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" className="gloss-btn" aria-label={`Definition: ${text}`} aria-describedby={open ? id : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((x) => !x) }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>?</button>
      {open && <span role="tooltip" id={id} className="gloss-tip">{text}</span>}
    </span>
  )
}
