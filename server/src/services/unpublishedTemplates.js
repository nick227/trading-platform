/** Seeded templates the engine can run that are not listed or offered yet. */
export const UNPUBLISHED_TEMPLATE_IDS = new Set(['tmpl_take_profit_rebuy'])

export function isUnpublishedTemplate(id) {
  return UNPUBLISHED_TEMPLATE_IDS.has(id)
}
