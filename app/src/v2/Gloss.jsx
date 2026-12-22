// A quiet "?" next to a metric label: one mechanical definition on hover, focus, or tap.
import { useEffect, useId, useState } from 'react'
import { GLOSS } from './guide.js'

export function Gloss({ term }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const text = GLOSS[term]
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])
  if (!text) return null
  return (
    <span className="gloss" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className="gloss-btn"
        aria-label={`About ${term}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((x) => !x) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >?</button>
      {open && <span role="tooltip" id={id} className="gloss-tip">{text}</span>}
    </span>
  )
}
