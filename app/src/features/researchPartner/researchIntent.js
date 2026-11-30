/**
 * Conservative, deterministic intent hints for the research composer.
 * This is not an LLM classification. Unrecognized language stays research-only.
 * No route confers authority to change mandates or run a model.
 */
export function resolveResearchIntent(input, hasInvestigation = false) {
  const text = String(input ?? '').trim()
  if (!text) return { type: 'empty', text: '' }

  if (/^(?:change|update|revise|refine) (?:my |the )?research (?:direction|mandate|focus)\b/i.test(text)) {
    return { type: 'mandate_proposal', text }
  }

  if (/^(?:change|update|adjust|set|make) (?:my |the )?(?:personality|configuration|methodology|sources|information sources|research capabilities)\b/i.test(text)
    || /^(?:be |make (?:me |it |my agent )?)?(?:more|less) (?:skeptical|curious|contrarian|patient|adaptable|verbose)\b/i.test(text)
    || /^(?:add|use|include|remove|drop|stop using) (?:news|filings|forecasts?|discovery|portfolio|related assets|history|screening|engine market|price history)\b/i.test(text)
    || /^(?:tone|evidence(?: preference)?|outlook|methodology)\s+\S+/i.test(text)) {
    return { type: 'configuration_proposal', text }
  }

  if (hasInvestigation && /^(?:follow[ -]?up|investigate further|dig deeper)(?:\s*[:—-]|\s+on\b)/i.test(text)) {
    return { type: 'follow_up', text }
  }

  return { type: 'investigation', text }
}
