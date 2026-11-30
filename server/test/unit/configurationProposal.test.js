import { describe, expect, it } from 'vitest'
import { configurationFromPreset } from '../../src/services/ai/agentConfiguration.js'
import { proposeConfigurationChange } from '../../src/services/ai/configurationProposal.js'

describe('configuration proposals', () => {
  it('raises one variable and does not return an executable change', () => {
    const current = configurationFromPreset('balanced')
    const proposal = proposeConfigurationChange('Make my personality more skeptical', current)
    expect(proposal.executesAutomatically).toBe(false)
    expect(proposal.configuration.personality.analytical.skepticism).toBe('high')
    expect(proposal.configuration.personality.conversational.verbosity).toBe('medium')
    expect(proposal.changes).toEqual([{ label: 'skepticism', from: 'medium', to: 'high' }])
  })
  it('returns nothing when the sentence is research', () => {
    expect(proposeConfigurationChange('Which grid suppliers are profitable?', configurationFromPreset('balanced'))).toBeNull()
  })
  it('can add a source without dropping the ones already selected', () => {
    const proposal = proposeConfigurationChange('add forecast', configurationFromPreset('balanced'))
    expect(proposal.configuration.sources).toEqual(['engine_forecast', 'filings', 'news'])
    expect(proposal.configuration.tools).toContain('get_statistical_forecast')
    expect(proposal.configuration.tools).toContain('get_research_evidence')
  })
})