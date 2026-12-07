/**
 * HourlyCadenceEvaluator. A stall back inside the value area is drift.
 * The locked playbook id is returned unchanged.
 */
export function evaluateHourlyCadence({ lockedPlaybookId, structureState, hourBars, levels }) {
  const bar = hourBars[hourBars.length - 1]
  const previous = hourBars[hourBars.length - 2]
  const base = { activePlaybookId: lockedPlaybookId, structureState }
  if (!previous) return { ...base, status: 'ON_TRACK' }

  const insideValue = bar.close >= levels.val && bar.close <= levels.vah
  const stalled = structureState === 'value_up'
    ? bar.high < previous.high && insideValue
    : structureState === 'value_down'
      ? bar.low > previous.low && insideValue
      : false
  if (stalled) return { ...base, status: 'REGIME_DRIFT', structureState: 'balanced' }
  return { ...base, status: 'ON_TRACK' }
}
