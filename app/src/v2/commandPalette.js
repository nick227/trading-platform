// Ctrl/Cmd + K command palette: what it lists and how typing narrows it. Pure; the registry is deskTemplates.js
// (PALETTE_COMMANDS, the open feed cards' buttons, the canned questions), checked by the same allowedActions.
import { PALETTE_COMMANDS, QA, allowedActions, matchQuestions } from '../../../server/src/v2/deskTemplates.js'

const EVENT_CARDS = new Set(['stop_guard', 'loss_lock', 'schwab_reconnect', 'eod_summary'])
const GROUP_ORDER = ['Needs attention', 'Do', 'Go to', 'Questions', 'Ask AI']

/** Every command: open feed cards' buttons first, then the fixed list, then the questions. */
export function allCommands({ feedItems = [] } = {}) {
  const attention = []
  for (const item of feedItems) {
    if (item?.type !== 'system' || item.resolved || !EVENT_CARDS.has(item.templateKey)) continue
    for (const a of allowedActions(item.actions)) {
      attention.push({ id: `card:${item.id}:${a.id ?? a.label}`, group: 'Needs attention', label: `${a.label}`, description: item.title ?? '', keywords: item.templateKey.replace('_', ' '), action: a })
    }
  }
  const fixed = PALETTE_COMMANDS.filter((c) => allowedActions([c.action]).length === 1)
  const questions = QA.map((q) => ({ id: `qa:${q.key}`, group: 'Questions', label: q.question, description: 'Shows a written answer in Partner. No AI is used.', keywords: q.keywords, qaKey: q.key }))
  return [...attention, ...fixed, ...questions]
}

const tokens = (text) => String(text ?? '').toLowerCase().split(/\s+/).filter(Boolean)

/**
 * The rows for a query: commands whose words contain every typed word (labels first), questions that share words
 * with it, and — when something is typed — a last row that asks Partner (disabled, marked "AI is off", when off).
 */
export function paletteRows({ commands, query = '', aiEnabled = false }) {
  const typed = tokens(query)
  const isAi = (c) => c.action?.type === 'prompt'
  let rows
  if (!typed.length) {
    rows = [...commands]
  } else {
    const scored = commands.map((c) => {
      const label = c.label.toLowerCase()
      const hay = `${label} ${c.description ?? ''} ${c.keywords ?? ''}`.toLowerCase()
      if (!typed.every((t) => hay.includes(t))) return null
      return { c, score: typed.every((t) => label.includes(t)) ? 2 : 1 }
    }).filter(Boolean)
    const seen = new Set(scored.map((x) => x.c.id))
    for (const q of matchQuestions(query)) {
      const id = `qa:${q.key}`
      if (!seen.has(id)) { const c = commands.find((x) => x.id === id); if (c) scored.push({ c, score: 0.5 }) }
    }
    rows = scored.sort((a, b) => b.score - a.score || GROUP_ORDER.indexOf(a.c.group) - GROUP_ORDER.indexOf(b.c.group)).map((x) => x.c)
  }
  if (!typed.length) rows.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
  rows = rows.map((c) => (isAi(c) && !aiEnabled ? { ...c, disabled: true, note: 'AI is off' } : c))
  if (typed.length) {
    rows.push({ id: 'ask', group: 'Ask AI', label: `Ask Partner: “${query.trim()}”`, description: aiEnabled ? 'Sends your question to the AI in Partner.' : 'Free-text questions need AI, which is off right now.',
      ask: query.trim(), disabled: !aiEnabled, note: aiEnabled ? null : 'AI is off' })
  }
  return rows
}

/** The next enabled row index in a direction (wraps); -1 when none is enabled. */
export function stepActive(rows, from, dir) {
  if (!rows.some((r) => !r.disabled)) return -1
  let i = from
  for (let n = 0; n < rows.length; n += 1) {
    i = (i + dir + rows.length) % rows.length
    if (!rows[i].disabled) return i
  }
  return -1
}
