// A quiet "?" next to a metric label: one mechanical definition on hover, focus, or tap.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { GLOSS } from './guide.js'

const TIP_W = 240
const VIEWPORT_PAD = 12

export function Gloss({ term }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null)
  const id = useId()
  const text = GLOSS[term]

  useLayoutEffect(() => {
    if (!open || !btnRef.current) {
      setPos(null)
      return
    }
    const rect = btnRef.current.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) {
      setPos(null)
      return
    }
    const vw = window.innerWidth || 1280
    const vh = window.innerHeight || 800
    const left = Math.min(Math.max(VIEWPORT_PAD, rect.left - 8), Math.max(VIEWPORT_PAD, vw - TIP_W - VIEWPORT_PAD))
    let top = rect.bottom + 6
    if (top + 110 > vh && rect.top > 120) {
      top = Math.max(VIEWPORT_PAD, rect.top - 100)
    }
    setPos({ top, left })
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    }
    const close = () => setOpen(false)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  if (!text) return null
  return (
    <span className="gloss" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        ref={btnRef}
        type="button"
        className="gloss-btn"
        aria-label={`About ${term}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((x) => !x) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >?</button>
      {open && (
        <span
          role="tooltip"
          id={id}
          className="gloss-tip"
          style={pos ? { position: 'fixed', top: pos.top, left: pos.left, right: 'auto' } : undefined}
        >
          {text}
        </span>
      )}
    </span>
  )
}
