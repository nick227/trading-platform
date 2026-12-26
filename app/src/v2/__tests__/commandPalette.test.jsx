import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { CommandPalette } from '../CommandPalette.jsx'
import { allCommands, paletteRows, stepActive } from '../commandPalette.js'
import { PALETTE_COMMANDS, QA, allowedActions, matchQuestions } from '../../../../server/src/v2/deskTemplates.js'

const GUARD = { type: 'system', id: 'g1', templateKey: 'stop_guard', title: 'NVDA has no stop at your broker', at: '2026-12-21T15:03:00Z',
  actions: [{ id: 'copy', label: 'Copy stop order', type: 'client', handler: 'copy_stop_order', text: 'SELL 100 NVDA @ $139.90 STOP DAY' },
    { id: 'ack', label: 'I’m watching it myself', type: 'client', handler: 'acknowledge_mental_stop', positionId: 'bpos_1' },
    { id: 'bad', label: 'Buy now', type: 'client', handler: 'place_order' }] }
const RESOLVED = { type: 'system', id: 'l1', templateKey: 'loss_lock', resolved: true, resolvedText: 'x', actions: [] }

function api({ enabled = false, items = [GUARD, RESOLVED] } = {}) {
  globalThis.fetch = vi.fn(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled } })
    if (url.pathname === '/api/v2/feed') return json({ data: { items, stances: {}, questions: [] } })
    return json({ error: 'not found' }, 404)
  })
}
afterEach(() => vi.restoreAllMocks())

describe('palette registry', () => {
  it('uses the feed’s allowlist: fixed commands, open cards’ allowed buttons, questions; never a trade action', () => {
    const cmds = allCommands({ feedItems: [GUARD, RESOLVED] })
    expect(cmds.filter((c) => c.group === 'Needs attention').map((c) => c.label)).toEqual(['Copy stop order', 'I’m watching it myself'])
    expect(cmds.filter((c) => c.qaKey)).toHaveLength(QA.length)
    for (const c of PALETTE_COMMANDS) expect(allowedActions([c.action])).toHaveLength(1)
    expect(cmds.some((c) => /place_order|Buy now/.test(JSON.stringify(c)))).toBe(false)
  })

  it('every fixed command reads as a plain description', () => {
    for (const c of PALETTE_COMMANDS) {
      expect(c.description, c.label).toMatch(/^[A-Z].+\.$/)
      expect(`${c.label} ${c.description}`).not.toMatch(/\b(RTH|bps|1R|R-multiple|cooldown|flat)\b/i)
    }
  })

  it('typing narrows by words; questions match loosely; free text adds an Ask Partner row that is off without AI', () => {
    const cmds = allCommands({ feedItems: [GUARD] })
    const stop = paletteRows({ commands: cmds, query: 'stop' })
    expect(stop[0].label).toBe('Copy stop order')
    const schwab = paletteRows({ commands: cmds, query: 'schwab' }).map((r) => r.label)
    expect(schwab).toContain('Open broker connections')
    expect(schwab).toContain('Why does Schwab need reconnecting every week?')
    expect(paletteRows({ commands: cmds, query: 'sample' })).toEqual([])
    expect(paletteRows({ commands: cmds, query: 'suggestions' })[0].label).toBe('Show today’s suggestions')
    const off = paletteRows({ commands: cmds, query: 'should I buy TSLA', aiEnabled: false })
    expect(off.some((r) => r.ask)).toBe(false)
    expect(paletteRows({ commands: cmds, query: 'should I buy TSLA', aiEnabled: true }).at(-1)).toMatchObject({ ask: 'should I buy TSLA' })
    // AI rows are left out while AI is off, and listed while it is on.
    expect(paletteRows({ commands: cmds, query: 'week', aiEnabled: false }).find((r) => r.label === 'Review my week')).toBeUndefined()
    expect(paletteRows({ commands: cmds, query: 'week', aiEnabled: true }).find((r) => r.label === 'Review my week')).toBeTruthy()
    expect(paletteRows({ commands: cmds, query: '', aiEnabled: false }).some((r) => r.action?.type === 'prompt' || r.disabled)).toBe(false)
    expect(paletteRows({ commands: cmds, query: '' }).some((r) => r.ask)).toBe(false)
  })

  it('arrow steps skip disabled rows and wrap', () => {
    const rows = [{ id: 'a' }, { id: 'b', disabled: true }, { id: 'c' }]
    expect(stepActive(rows, 0, 1)).toBe(2)
    expect(stepActive(rows, 2, 1)).toBe(0)
    expect(stepActive(rows, 0, -1)).toBe(2)
    expect(stepActive([{ disabled: true }], 0, 1)).toBe(-1)
  })

  it('the AI-off matcher finds the closest written answer', () => {
    expect(matchQuestions('how many suggestions')[0].key).toBe('count')
    expect(matchQuestions('schwab keeps disconnecting')[0].key).toBe('schwab')
    expect(matchQuestions('hello there')).toEqual([])
  })
})

describe('CommandPalette', () => {
  it('opens on the input; ↓ / Enter runs the highlighted command; Esc closes', async () => {
    api()
    const onRun = vi.fn()
    const onClose = vi.fn()
    render(<CommandPalette session="2026-12-21" onRun={onRun} onClose={onClose} />)
    const input = screen.getByRole('combobox', { name: 'Type a command or a question' })
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: 'trade size' } })
    const list = screen.getByRole('listbox')
    expect(within(list).getAllByRole('option')[0]).toHaveTextContent('Open trade size')
    expect(within(list).getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRun).toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ type: 'route', to: '/settings/risk' }) }))
    expect(onClose).toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('lists the open card’s buttons; Copy stop order copies in place without running a desk handler', async () => {
    api()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const onRun = vi.fn()
    render(<CommandPalette session="2026-12-21" onRun={onRun} onClose={() => {}} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'stop' } })
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('Copy stop order'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('SELL 100 NVDA @ $139.90 STOP DAY'))
    expect(await screen.findByText('Stop order copied. Paste it into your broker to place it.')).toBeInTheDocument()
    expect(onRun).not.toHaveBeenCalled()
  })

  it('with AI off, there is no Ask row: unmatched text says so plainly and Enter does nothing', async () => {
    api({ enabled: false })
    const onRun = vi.fn()
    render(<CommandPalette session="2026-12-21" onRun={onRun} onClose={() => {}} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'zzz qqq' } })
    expect(await screen.findByRole('status')).toHaveTextContent('Nothing matches that. Try other words, or pick one of the common questions in Partner.')
    expect(screen.queryByRole('option', { name: /Ask Partner/ })).toBeNull()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRun).not.toHaveBeenCalled()
  })

  it('with AI on, free text is sent to Partner; ↑ from the top wraps to it', async () => {
    api({ enabled: true, items: [] })
    const onRun = vi.fn()
    render(<CommandPalette session="2026-12-21" onRun={onRun} onClose={() => {}} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'what moved NVDA' } })
    await waitFor(() => expect(screen.getByRole('option', { name: /Ask Partner/ })).not.toHaveAttribute('aria-disabled'))
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRun).toHaveBeenCalledWith(expect.objectContaining({ ask: 'what moved NVDA' }))
  })
})
