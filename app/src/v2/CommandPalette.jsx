// Ctrl/Cmd + K: find and run a desk command by typing. Lists the open feed cards' buttons, the fixed commands and the
// canned questions (commandPalette.js); runs them through the same handlers as the Partner feed (onRun). Nothing
// here places or changes a trade. ↑/↓ move, Enter runs, Esc closes.
import { useId, useMemo, useState } from 'react'
import { usePolling } from './api.js'
import { allCommands, paletteRows, stepActive } from './commandPalette.js'

// Mounted only while open (CalendarApp), so every opening starts empty.
export function CommandPalette({ onClose, onRun, session = null }) {
  const usage = usePolling('/v2/ai/usage', {}, 0)
  const feed = usePolling(session ? '/v2/feed' : null, { session }, 0)
  const aiEnabled = Boolean(usage.data?.enabled)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [copied, setCopied] = useState(null)
  const listId = useId()
  const commands = useMemo(() => allCommands({ feedItems: feed.data?.items ?? [] }), [feed.data])
  const rows = useMemo(() => paletteRows({ commands, query, aiEnabled }), [commands, query, aiEnabled])
  const current = rows[active] && !rows[active].disabled ? active : stepActive(rows, -1, 1)

  async function run(row) {
    if (!row || row.disabled) return
    // Copy stop order only puts the ticket on the clipboard, here, while the key press still counts as the user's.
    if (row.action?.type === 'client' && row.action.handler === 'copy_stop_order') {
      try { await navigator.clipboard.writeText(row.action.text); setCopied(row.id) } catch { setCopied('failed') }
      setTimeout(onClose, 700)
      return
    }
    onClose()
    onRun(row)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(stepActive(rows, current, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(stepActive(rows, current < 0 ? 0 : current, -1)) }
    else if (e.key === 'Enter') { e.preventDefault(); run(rows[current]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  return (
    <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          autoFocus
          className="palette-input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
          aria-label="Type a command or a question"
          placeholder="Type a command or a question…"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
        />
        {rows.length === 0 && <p className="palette-empty muted small" role="status">Nothing matches that. Try other words, or pick one of the common questions in Partner.</p>}
        <ul className="palette-list" id={listId} role="listbox" aria-label="Commands">
          {rows.map((r, i) => {
            const head = i === 0 || rows[i - 1].group !== r.group ? r.group : null
            return [
              head && <li key={`g:${head}`} className="palette-group muted tiny" role="presentation">{head}</li>,
              <li
                key={r.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                aria-disabled={r.disabled || undefined}
                className={`palette-row${i === current ? ' active' : ''}${r.disabled ? ' disabled' : ''}`}
                onMouseEnter={() => { if (!r.disabled) setActive(i) }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run(r)}
              >
                <span className="palette-label">{r.label}{r.note ? <span className="palette-note"> · {r.note}</span> : null}</span>
                {r.description && <span className="palette-desc muted small">{copied === r.id ? 'Stop order copied. Paste it into your broker to place it.' : r.description}</span>}
              </li>,
            ]
          })}
          {copied === 'failed' && <li className="palette-row disabled" role="presentation"><span className="palette-desc small">Copying is not available in this browser.</span></li>}
        </ul>
        <p className="palette-foot muted tiny">↑ ↓ to move · Enter to run · Esc to close</p>
      </div>
    </div>
  )
}
