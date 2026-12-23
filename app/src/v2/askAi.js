// Ask AI helpers shared by the panel and the grid.

export function starterPrompts(selected, fallbackTicker = null) {
  const sym = selected?.symbol ?? selected?.prediction?.symbol ?? selected?.event?.symbol ?? fallbackTicker ?? null
  return [sym ? `Stress-test ${sym}` : 'Stress-test my risk']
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

