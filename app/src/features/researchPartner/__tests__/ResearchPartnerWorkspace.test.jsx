
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ResearchPartnerWorkspace from '../ResearchPartnerWorkspace'
import * as api from '../researchPartnerApi'

vi.mock('../researchPartnerApi', () => ({
  listResearchPartners: vi.fn().mockResolvedValue([]),
  getResearchPartner: vi.fn(),
  listResearchSessions: vi.fn().mockResolvedValue([]),
  listResearchPaperStrategies: vi.fn().mockResolvedValue([]),
  listConversationDrafts: vi.fn().mockResolvedValue([]),
  getConfigurationSchema: vi.fn().mockResolvedValue(null),
  proposeAgentConfiguration: vi.fn(),
  createResearchPartner: vi.fn(),
  proposeMandate: vi.fn(),
  approveMandate: vi.fn(),
  createResearchSession: vi.fn(),
  runResearchSession: vi.fn(),
  getResearchSession: vi.fn(async (_p, id) => ({ id, question: 'Which suppliers grew?', status: 'completed', report: { summary: 'Demand evidence is incomplete.', findings: [] } }))
}))
describe('RP-05 research partner workspace', () => {
  beforeEach(() => {
    api.listResearchPartners.mockResolvedValue([])
    api.listResearchSessions.mockResolvedValue([])
    api.listResearchPaperStrategies.mockResolvedValue([])
    api.listConversationDrafts.mockResolvedValue([])
  })
  it('provides a research-only create flow without simulated performance claims', async () => {
    render(<ResearchPartnerWorkspace />)
    await waitFor(() => expect(api.listResearchPartners).toHaveBeenCalled())
    expect(screen.getByRole('heading', { name: 'Research Partner' })).toBeTruthy()
    expect(screen.getByText('Personality and sources (optional)')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Create a research partner' })).toBeTruthy()
    expect(screen.getByLabelText('What should it investigate?')).toBeTruthy()
    expect(screen.getByText(/Private to you\. Research only\. No trade orders or brokerage connection\./)).toBeTruthy()
  })

  it('opens each partner on its desk, with settings kept behind their own view', async () => {
    api.listResearchPartners.mockResolvedValue([{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bea' }])
    api.getResearchPartner.mockImplementation(async id => ({
      id, name: id === 'a' ? 'Ada' : 'Bea', currentMandateVersion: 1,
      mandate: { content: { objective: id === 'a' ? 'Study grids' : 'Study ships' } },
      configuration: { version: 1, content: { sources: ['news'], tools: ['get_research_evidence'] } }
    }))
    api.listResearchSessions.mockResolvedValue([{
      id: 's1', question: 'Which suppliers grew?', status: 'completed', mandateVersion: 1,
      report: { summary: 'Demand evidence is incomplete.' }
    }])
    api.listResearchPaperStrategies.mockResolvedValue([{ id: 'st', name: 'Grid paper book', status: 'draft' }])
    render(<ResearchPartnerWorkspace />)
    expect(await screen.findByLabelText('Ask your Research Partner')).toBeTruthy()
    expect(screen.getByText('Study grids')).toBeTruthy()
    expect(screen.getByText('Demand evidence is incomplete.')).toBeTruthy()
    expect(screen.getByText('Grid paper book')).toBeTruthy()
    expect(screen.queryByText('Personality and research')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.getByRole('heading', { name: 'Personality and research' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Research direction' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Investigations/ }))
    fireEvent.click(screen.getByRole('button', { name: /Which suppliers grew\?/ }))
    expect(await screen.findByRole('heading', { name: 'Which suppliers grew?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Bea' }))
    expect(await screen.findByText('Study ships')).toBeTruthy()
  })

  it('states that AI research is paused before any setup, and hides AI-only options', async () => {
    api.getConfigurationSchema.mockResolvedValueOnce({ aiAvailable: false, presets: {} })
    render(<ResearchPartnerWorkspace />)
    expect(await screen.findByTestId('rp-availability')).toHaveTextContent('AI research is paused.')
    expect(screen.getByRole('heading', { name: 'Create a research partner' })).toBeTruthy()
    expect(screen.queryByText(/Use AI to read my request/)).toBeNull()
  })

  it('says nothing about availability when AI research is on', async () => {
    api.getConfigurationSchema.mockResolvedValueOnce({ aiAvailable: true, presets: {} })
    render(<ResearchPartnerWorkspace />)
    await waitFor(() => expect(api.getConfigurationSchema).toHaveBeenCalled())
    expect(screen.queryByTestId('rp-availability')).toBeNull()
  })
})
