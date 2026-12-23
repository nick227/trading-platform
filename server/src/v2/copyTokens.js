// One home for names the trader reads in more than one place (server text, desk, AI context, shell pages).
// The app imports this file directly, so keep it free of server-only imports.

/** Setup (rule) names. Typographic apostrophes everywhere. */
export const SETUP_NAMES = Object.freeze({
  orb: 'Morning Breakout',
  pd_reclaim: 'Back Above Yesterday’s High',
  pd_reclaim_low: 'Back Above Yesterday’s Low',
  vwap_reclaim: 'Back Above Today’s Avg Price',
})
export const setupName = (id) => SETUP_NAMES[id] ?? 'Idea'

/**
 * Where a line of text comes from: brief cautions, "Why these numbers", Ask AI claims. An unknown key reads as a
 * neutral "Note" rather than leaking an internal id onto the page.
 */
export const SOURCE_LABELS = Object.freeze({
  measured: 'Measured',
  rule: 'Rule',
  settings: 'Your settings',
  plan: 'Your plan',
  idea: 'Idea',
  earnings: 'Earnings date',
  macro: 'Economic calendar',
  budget: 'Your limits',
  journal: 'Your record',
  record: 'Track record',
  user: 'You said',
  opinion: 'Suggestion only — not backtested',
})
export const sourceLabel = (key) => SOURCE_LABELS[key] ?? 'Note'

/** /disclosures: "Methodology" in the top nav, page title and buttons; "Disclosures" in the footer (shell spec §1, §2.4). */
export const DISCLOSURES = Object.freeze({
  path: '/disclosures',
  navLabel: 'Methodology',
  footerLabel: 'Disclosures',
  pageTitle: 'Methodology',
  eyebrow: 'Methodology and disclosures',
  cta: 'Read methodology',
})
