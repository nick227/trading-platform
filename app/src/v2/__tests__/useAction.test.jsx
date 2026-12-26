import { describe, it, expect } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'
import { useAction } from '../actionsUi.jsx'

function Btn({ onRun }) {
  const { busy, run } = useAction()
  return <button type="button" disabled={busy} onClick={() => run(onRun)}>Go</button>
}

describe('useAction', () => {
  it('a double click runs the action once', async () => {
    let calls = 0
    let release
    const onRun = () => { calls += 1; return new Promise((r) => { release = r }) }
    const { getByText } = render(<Btn onRun={onRun} />)
    const b = getByText('Go')
    fireEvent.click(b); fireEvent.click(b)
    expect(calls).toBe(1)
    await act(async () => { release() })
    fireEvent.click(b)
    expect(calls).toBe(2)
  })
})
