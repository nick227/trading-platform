// The eight AI analysts, in the order the research index lists them. Platform strategy bots also
// have platform profiles (members follow and sync them), but they are rules, not analysts.
export const ANALYSTS = Object.freeze([
  ['evelyn', 'Evelyn'], ['marcus', 'Marcus'], ['julian', 'Julian'], ['claire', 'Claire'],
  ['adrian', 'Adrian'], ['maya', 'Maya'], ['victor', 'Victor'], ['eleanor', 'Eleanor'],
])

export const ANALYST_HANDLES = Object.freeze(new Set(ANALYSTS.map(([handle]) => handle)))
