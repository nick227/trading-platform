// Ask AI helpers shared by the panel and the grid.

export function starterPrompts(selected) {
  const sym = selected?.symbol ?? selected?.prediction?.symbol ?? selected?.event?.symbol ?? null
  if (sym && ['idea', 'planned', 'watching', 'done', 'skipped'].includes(selected.kind)) {
    return [`Challenge this ${sym} idea`, `Why this get-out price for ${sym}?`, `Check ${sym} news`]
  }
  return ['What should I watch first today?', 'Check a news headline', 'Summarize my budget']
}

/** The id the server knows a block by: a prediction id for ideas, an event id for planned trades. */
export function selectedIdeaId(selected) {
  if (!selected) return null
  if (selected.prediction?.id) return selected.prediction.id
  if (selected.event?.id) return selected.event.id
  const m = /^(idea|event):(.+)$/.exec(selected.id ?? '')
  return m ? m[2] : null
}

/** The block a proposal is about: its idea, its trade, or the group card that holds the idea. */
export function previewTarget(blocks, preview) {
  if (!preview) return null
  const id = preview.idea_id
  return blocks.find((b) => b.id === `idea:${id}` || b.id === `event:${id}` || b.group?.some((m) => m.id === id)) ?? null
}

