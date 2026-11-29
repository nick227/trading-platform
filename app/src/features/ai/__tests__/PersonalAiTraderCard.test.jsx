import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import PersonalAiTraderCard from '../PersonalAiTraderCard'
import { get, put } from '../../../api/client'

vi.mock('../../../api/client', () => ({
  get: vi.fn(),
  put: vi.fn()
}))

const sampleUnconfigured = {
  configured: false,
  portfolio: {
    id: 'prt_paper_u1',
    name: 'Simulated Paper Portfolio',
    accountKind: 'default_simulated_paper',
    startingCash: 10000,
    simulated: true
  },
  bot: null,
  lifecycle: {
    state: 'not_configured',
    badge: 'Not configured',
    headline: 'Your Personal AI Trader is not set up yet.',
    whatHappensNext: 'Complete the 3-step structured setup to run autonomous paper research on your $10,000 simulated portfolio.',
    spendingGateActive: true
  },
  options: {
    riskProfiles: [
      { id: 'conservative', label: 'Conservative', maxPositionPct: 0.10, maxOrderNotional: 1000 },
      { id: 'balanced', label: 'Balanced', maxPositionPct: 0.15, maxOrderNotional: 1500 },
      { id: 'growth', label: 'Growth', maxPositionPct: 0.20, maxOrderNotional: 2000 }
    ],
    sectors: ['Financials', 'Healthcare', 'Technology'],
    approvalModes: [
      { id: 'paper_veto_1s', label: 'Copilot · 1-session review window (Recommended)' },
      { id: 'require_approval', label: 'Manual approval required' },
      { id: 'autopilot', label: 'Full paper autopilot' }
    ]
  }
}

beforeEach(() => vi.clearAllMocks())

describe('PersonalAiTraderCard', () => {
  it('renders structured 3-step setup and saves preferences without freeform text', async () => {
    get.mockResolvedValue(sampleUnconfigured)
    put.mockResolvedValue({
      ...sampleUnconfigured,
      configured: true,
      bot: {
        id: 'bot_personal_ai_u1',
        enabled: true,
        personalMandate: {
          riskProfile: 'conservative',
          sectors: ['Technology', 'Healthcare', 'Financials'],
          approvalMode: 'require_approval'
        }
      },
      lifecycle: {
        state: 'awaiting_next_close_research',
        badge: 'Active · Awaiting market close',
        headline: 'Your Personal AI Trader is active and ready for the next market close.',
        whatHappensNext: 'After the next NYSE session close (4:45 PM ET), it screens your chosen sectors.',
        spendingGateActive: false
      }
    })

    render(<PersonalAiTraderCard />)

    expect(await screen.findByTestId('personal-ai-trader-card')).toBeInTheDocument()
    expect(screen.getByTestId('personal-trader-lifecycle-badge')).toHaveTextContent('Not configured')
    expect(screen.getByTestId('personal-trader-next-step')).toHaveTextContent('Complete the 3-step structured setup')

    fireEvent.click(screen.getByTestId('personal-risk-conservative'))
    fireEvent.change(screen.getByTestId('personal-approval-mode'), {
      target: { value: 'require_approval' }
    })
    fireEvent.click(screen.getByTestId('personal-trader-save-btn'))

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/ai/personal-trader', {
        riskProfile: 'conservative',
        sectors: ['Technology', 'Healthcare', 'Financials'],
        approvalMode: 'require_approval',
        enabled: true
      })
    )
    expect(await screen.findByTestId('personal-trader-lifecycle-badge')).toHaveTextContent('Active · Awaiting market close')
  })

  it('shows the same paused status as the flagship bot', async () => {
    get.mockResolvedValue({
      configured: true,
      portfolio: { startingCash: 10000, simulated: true },
      bot: { id: 'bot_personal_ai_u1', enabled: false, personalMandate: { riskProfile: 'balanced', sectors: ['Technology'], approvalMode: 'autopilot' } },
      lifecycle: {
        state: 'paused_by_user',
        badge: 'Paused',
        headline: 'This bot is paused. Research stays off and no new orders are created.',
        whatHappensNext: 'Research stays off and no new orders are created. 1 order already queued still settles at the next open, 9:50 a.m. ET. Pause does not cancel it. 1 open position will stay open. No automatic liquidation. Protective exits already armed still run.',
        brief: {
          liveTradingControl: false,
          sentences: {
            doing: 'This bot is paused. Research stays off and no new orders are created.',
            researched: 'No companies have been researched.',
            decision: 'No decision has been recorded.',
            positions: '1 open position will stay open. No automatic liquidation. Protective exits already armed still run.',
            benchmark: 'No simulated validation has been recorded for this window.',
            nextCycle: 'Research stays off while this bot is paused.',
            blocker: 'Resume the bot when you want research to run again.',
            ifPaused: 'Research stays off and no new orders are created. 1 order already queued still settles at the next open, 9:50 a.m. ET. Pause does not cancel it. 1 open position will stay open. No automatic liquidation. Protective exits already armed still run.',
            account: 'Simulated account. AI is not using a brokerage account.'
          }
        }
      },
      options: { riskProfiles: [], sectors: [], approvalModes: [] }
    })
    render(<PersonalAiTraderCard />)
    expect(await screen.findByTestId('ai-bot-brief')).toHaveTextContent('Simulated account. AI is not using a brokerage account.')
    expect(screen.getByTestId('ai-bot-brief')).toHaveTextContent('1 order already queued still settles at the next open, 9:50 a.m. ET')
    expect(screen.getByTestId('ai-bot-brief')).toHaveTextContent('No live-trading control is offered.')
  })
})
