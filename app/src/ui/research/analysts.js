// The eight AI analysts, in the order the research index lists them. Platform strategy bots also
// have platform profiles (members follow and sync them), but they are rules, not analysts.
//
// Temporary architectural debt, not the classification model: the server serves analysts and
// strategy bots with the same profile kind and does not say which is which, so this list stands in.
// When the server states the classification in the profile, remove this list from classification
// (see docs/architecture/FRONTEND_CORRECTNESS.md, "Known architectural debt").
export const ANALYSTS = Object.freeze([
  ['evelyn', 'Evelyn'], ['marcus', 'Marcus'], ['julian', 'Julian'], ['claire', 'Claire'],
  ['adrian', 'Adrian'], ['maya', 'Maya'], ['victor', 'Victor'], ['eleanor', 'Eleanor'],
])

export const ANALYST_HANDLES = Object.freeze(new Set(ANALYSTS.map(([handle]) => handle)))
