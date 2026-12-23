// A quiet "?" next to a metric label: one mechanical definition on hover, focus, or tap.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { GLOSS } from './guide.js'

const TIP_W = 240
const VIEWPORT_PAD = 12

export function Gloss({ term }) {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [pos, setPos] = useState(null)
  const wrapRef = useRef(null)
  const btnRef = useRef(null)
  const id = useId()
  const text = GLOSS[term]
  const open = hovered || pinned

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
    const closeAll = () => {
      setPinned(false)
      setHovered(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeAll()
      }
    }
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        closeAll()
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('scroll', closeAll, true)
    window.addEventListener('resize', closeAll)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('scroll', closeAll, true)
      window.removeEventListener('resize', closeAll)
    }
  }, [open])

  if (!text) return null
  return (
    <span ref={wrapRef} className="gloss" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button
        ref={btnRef}
        type="button"
        className="gloss-btn"
        aria-label={`About ${term}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPinned((x) => !x) }}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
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
