import { describeAction } from '../../ui/describeBot'

/** What a strategy does, in plain words, for cards that sit under its published name. */
export function strategyPresentation(f) {
  const id = String(f.id ?? '').toLowerCase()
  const isAi = f.botType === 'strategy_based' || /ai[_-]|ai_catalyst/.test(id) || f.config?.signalSource === 'ai_catalyst_momentum'
  const description = isAi
    ? 'Uses AI-assisted research and predefined risk checks to evaluate potential stock trades.'
    : describeAction(f, { template: true })
  return { description, isAi }
}
