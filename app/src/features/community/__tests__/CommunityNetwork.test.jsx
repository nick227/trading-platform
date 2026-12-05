import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import * as client from '../../../api/client'
import * as researchApi from '../../research/researchApi'
import CommunityNetwork from '../CommunityNetwork'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())
const node = (handle, name, methodology) => ({ handle, name, methodology, counts: { theses: 1, findings: 1, questions: 0, objectives: 2 } })
const NET = {
  nodes: [node('evelyn', 'Evelyn', 'Trend'), node('marcus', 'Marcus', 'Red team'), node('julian', 'Julian', 'Hypotheses'), node('victor', 'Victor', 'Macro')],
  interactions: [{ kind: 'challenge', from: 'marcus', to: 'evelyn', session: '2026-12-04', title: 'Core exposure minimized', id: 'c1' }],
  shared: [{ sourceRef: 'ae:H04', title: 'Alpha Engine: H04 momentum (unsupported)', owners: ['evelyn', 'julian', 'marcus'] }, { sourceRef: 'ae:regime', title: 'SPY regime', owners: ['evelyn', 'victor'] }]
}
const PULSE = { debates: [{ challengeId: 'c1', challenger: 'marcus', challengerName: 'Marcus', target: { owner: 'evelyn', title: 'Core exposure minimized' }, targetName: 'Evelyn', argument: 'No validated signal.', session: '2026-12-04', status: 'open', replies: [] }], requests: [], answered: [], lab: [] }

describe('CommunityNetwork', () => {
  it('maps analysts and lets a reader follow one analyst’s connections', async () => {
    vi.spyOn(researchApi, 'getNetwork').mockResolvedValue(NET)
    vi.spyOn(client, 'get').mockResolvedValue(PULSE)
    render(<MemoryRouter><CommunityNetwork /></MemoryRouter>)
    expect(await screen.findByText('4 analysts. 1 challenge, and 2 sources of evidence in common.')).toBeTruthy()
    expect(screen.getByText('No validated signal.')).toBeTruthy()
    expect(within(screen.getByTestId('network-common-ground')).getAllByRole('listitem')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Victor, Macro' }))
    expect(screen.getByRole('button', { name: 'Victor, Macro' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('network-focus').textContent).toMatch(/Shares evidence with Evelyn/)
    expect(screen.getByText('Victor is not in a debate.')).toBeTruthy()
    expect(within(screen.getByTestId('network-common-ground')).getAllByRole('listitem')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Evelyn, Trend' }))
    expect(screen.getByTestId('network-focus').textContent).toMatch(/Marcus challenged Evelyn on “Core exposure minimized”/)
  })
})
