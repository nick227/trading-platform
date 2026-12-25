// Autocomplete for adding a stock: type a ticker or a company name, pick from real listed US stocks and ETFs.
// Only a picked result can be added, so a typo never reaches the server.
import { useEffect, useId, useRef, useState } from 'react'
import { getV2 } from '../api.js'

export function SymbolSearch({ onPick, exclude = [], disabled = false, placeholder = 'Search a ticker or company', label = 'Add a stock' }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const listId = useId()
  const seq = useRef(0)
  const skip = new Set(exclude)

  useEffect(() => {
    const term = q.trim()
    if (!term) return undefined
    const n = ++seq.current
    const t = setTimeout(() => {
      setLoading(true)
      getV2('/v2/symbols/search', { q: term })
        .then((rows) => { if (n === seq.current) { setResults(Array.isArray(rows) ? rows : []); setActive(0); setError(null) } })
        .catch((err) => { if (n === seq.current) { setResults([]); setError(err.message) } })
        .finally(() => { if (n === seq.current) setLoading(false) })
    }, 150)
    return () => clearTimeout(t)
  }, [q])

  const shown = results.filter((r) => !skip.has(r.symbol))

  function pick(row) {
    if (!row) return
    onPick?.(row)
    setQ(''); setResults([]); setOpen(false)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, shown.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && shown[active]) pick(shown[active]) }
    else if (e.key === 'Escape') { setOpen(false) }
  }

  const term = q.trim()
  return (
    <div className="symbol-search">
      <input
        type="text"
        className="cd-input symbol-search-input"
        role="combobox"
        aria-label={label}
        aria-expanded={open && term.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        value={q}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (!e.target.value.trim()) { seq.current += 1; setResults([]); setLoading(false) } }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
      />
      {open && term.length > 0 && (
        <ul className="symbol-search-list" id={listId} role="listbox">
          {shown.map((r, i) => (
            <li
              key={r.symbol}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); pick(r) }}
              onMouseMove={() => { if (active !== i) setActive(i) }}
            >
              <strong className="tabular-nums">{r.symbol}</strong>
              <span className="symbol-search-name">{r.name}</span>
            </li>
          ))}
          {!loading && shown.length === 0 && (
            <li className="symbol-search-empty" role="presentation">{error ?? `No listed US stock or ETF matches “${term}”.`}</li>
          )}
        </ul>
      )}
    </div>
  )
}
