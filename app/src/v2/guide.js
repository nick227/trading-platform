// Training wheels (L2): one-sentence glosses for the desk's core terms, the one-line guide per view, and when the
// guide shows. Short, factual, calm — no tours, no tips sidebar.
import { useCallback, useState } from 'react'

export const GLOSS = Object.freeze({
  r: 'R is your planned risk per share (buy minus get-out). +1R means you made what you planned to risk.',
  openHeat: 'Open heat is what your open trades lose if every get-out hits at once.',
  slippage: 'Slippage is the gap between the price you planned and the price you got, per share.',
  mfeMae: 'MFE is the best price reached while you held; MAE is the worst. Together they show what you captured and what you sat through.',
  fiveDay: 'The lowest low and highest high of the five sessions before this one.',
  typicalDay: 'The average distance from a day’s high to its low over the last 20 sessions.',
  fiveDayMove: 'How far the close moved over the last five sessions: the prior close against the close five sessions before it.',
  stepBack: 'After a losing exit, new watching waits the step-back minutes from Settings, so the next trade isn’t a reaction to the last one.',
  budget: 'Realized is what today’s losses already took; Active is what open and watching trades could lose; Planned is the rest of today’s windows. Wins don’t add to the limit.',
  tilt: 'Tilt Tax is the part of a loss beyond what you planned to risk, after widening a get-out.',
})

export const GUIDE = Object.freeze({
  schedule: 'Schedule: plan and size today’s setups. Start watching a block to get an alert when its price prints.',
  live: 'Live: copy the bracket to your broker, log your fill, then let it breathe until the get-out or the goal.',
  news: 'News: check catalysts before the open. Headlines are listed here, not judged.',
  settings: 'Settings: set your limits before the day starts. During a session, only stricter limits apply right away.',
})

export const GUIDE_AUTO_TRADES = 3
const KEY = 'tradeloom.guide'

/** On by default until the first 3 logged trades, then off — unless the user has chosen. */
export function guideDefault(loggedTrades, stored) {
  if (stored === 'on') return true
  if (stored === 'off') return false
  return (loggedTrades ?? 0) < GUIDE_AUTO_TRADES
}

export function useGuide(loggedTrades) {
  const read = () => { try { return window.localStorage.getItem(KEY) } catch { return null } }
  const [stored, setStored] = useState(read)
  const on = guideDefault(loggedTrades, stored)
  const toggle = useCallback(() => {
    const next = on ? 'off' : 'on'
    try { window.localStorage.setItem(KEY, next) } catch { /* private mode: keep it for this visit */ }
    setStored(next)
  }, [on])
  return [on, toggle]
}
