// Risk styles (cockpit lift 2026-12-25): the one choice a new user makes about money. Each style is a suggestion
// the desk uses to size trades and to decide how many suggestions go on the schedule. Nothing here blocks a trade;
// the user sets the amount on each trade before taking it. Imported by the API and the web app.
//
// maxTradesPerDay is stored in the existing RiskProfile column and now means "trades suggested per day".

export const RISK_STYLES = Object.freeze([
  { id: 'micro', label: 'Micro', riskPerTradeCents: 1_000, dailyLossLimitCents: 3_000, maxTradesPerDay: 2 },
  { id: 'small', label: 'Small', riskPerTradeCents: 2_500, dailyLossLimitCents: 7_500, maxTradesPerDay: 2 },
  { id: 'standard', label: 'Standard', riskPerTradeCents: 10_000, dailyLossLimitCents: 30_000, maxTradesPerDay: 3 },
  { id: 'active', label: 'Active', riskPerTradeCents: 25_000, dailyLossLimitCents: 75_000, maxTradesPerDay: 3 },
  { id: 'large', label: 'Large', riskPerTradeCents: 100_000, dailyLossLimitCents: 300_000, maxTradesPerDay: 4 },
  { id: 'very_large', label: 'Very large', riskPerTradeCents: 250_000, dailyLossLimitCents: 750_000, maxTradesPerDay: 4 },
])

export const DEFAULT_RISK_STYLE = 'standard'
export const SUGGESTIONS_PER_DAY_BOUNDS = Object.freeze([1, 20])

export function riskStyleById(id) {
  return RISK_STYLES.find((s) => s.id === id) ?? null
}

/** The style whose risk per trade matches the profile, or null ("Custom"). */
export function riskStyleOf(profile) {
  const cents = Number(profile?.riskPerTradeCents)
  return RISK_STYLES.find((s) => s.riskPerTradeCents === cents) ?? null
}

const whole = (cents) => `$${Math.round(cents / 100).toLocaleString('en-US')}`

/** "About $100 a trade · up to $300 a day" */
export function riskStyleSummary(style) {
  if (!style) return ''
  return `About ${whole(style.riskPerTradeCents)} a trade · up to ${whole(style.dailyLossLimitCents)} a day`
}

/** The settings a style saves. */
export function riskStyleSettings(style) {
  return {
    riskPerTradeCents: style.riskPerTradeCents,
    dailyLossLimitCents: style.dailyLossLimitCents,
    maxTradesPerDay: style.maxTradesPerDay,
  }
}
