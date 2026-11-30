import { describe, expect, it } from 'vitest'
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import AgentConfigurationFields from '../AgentConfigurationFields'

const schema = {
  tone: ['formal', 'plain', 'direct'],
  level: ['low', 'medium', 'high'],
  evidencePreference: ['primary', 'balanced', 'contrarian'],
  methodology: ['evidence_first', 'hypothesis_seeking', 'contradiction_seeking'],
  conversational: ['tone', 'verbosity'],
  analytical: ['skepticism', 'curiosity'],
  sources: [
    { id: 'news', tools: ['get_research_evidence'] },
    { id: 'engine_forecast', tools: ['get_statistical_forecast'] }
  ],
  presets: {
    balanced: {
      sources: ['news'], tools: ['get_research_evidence'], methodology: 'evidence_first',
      personality: {
        conversational: { tone: 'plain', verbosity: 'medium' },
        analytical: { skepticism: 'medium', curiosity: 'medium' }
      }
    },
    skeptical: {
      sources: ['news'], tools: ['get_research_evidence'], methodology: 'contradiction_seeking',
      personality: {
        conversational: { tone: 'direct', verbosity: 'low' },
        analytical: { skepticism: 'high', curiosity: 'low' }
      }
    },
    exploratory: {
      sources: ['news'], tools: ['get_research_evidence'], methodology: 'hypothesis_seeking',
      personality: {
        conversational: { tone: 'plain', verbosity: 'high' },
        analytical: { skepticism: 'low', curiosity: 'high' }
      }
    }
  }
}

function Harness() {
  const [value, setValue] = useState(schema.presets.balanced)
  return <AgentConfigurationFields schema={schema} value={value} onChange={setValue} />
}

describe('agent configuration fields', () => {
  it('lets a preset fill the form and then keeps an individual edit', async () => {
    render(<Harness />)
    fireEvent.change(screen.getByLabelText('Start from a preset'), { target: { value: 'skeptical' } })
    expect(screen.getByLabelText('Skepticism').value).toBe('high')
    expect(screen.getByLabelText('Verbosity').value).toBe('low')
    fireEvent.change(screen.getByLabelText('Verbosity'), { target: { value: 'high' } })
    expect(screen.getByLabelText('Verbosity').value).toBe('high')
    expect(screen.getByLabelText('Skepticism').value).toBe('high')
    expect(screen.getByLabelText('Analytical outlook').value).toBe('contradiction_seeking')
  })
})