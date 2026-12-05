/**
 * Live data for /alpha-engine. No sample data: a section shows engine data or doesn't render.
 *   GET /api/alpha-engine/public/accuracy        measured range coverage (public)
 *   GET /api/alpha-engine/console/*              Jobs and Findings (admins)
 * Potions reads dated JSON in this folder until the engine serves /api/capabilities (#71).
 * Queued engine endpoints, shown once they exist: /api/track-record (#70), /api/capabilities (#71), /api/run-log (#72).
 */
import { get } from '../../api/client'
import potions from './potions.json'

export const VERDICT = { shipped: 'Shipped', passed: 'Passed', did_not_help: "Didn't help", testing: 'Still testing' }
/** The public page's three chips. */
export const CHIP = { shipped: 'passed', passed: 'passed', did_not_help: 'failed', testing: 'testing' }

export const loadAccuracy = () => get('/alpha-engine/public/accuracy')
export const loadEvidence = () => get('/alpha-engine/public/evidence')
export const loadLaboratory = () => get('/alpha-engine/public/laboratory')
export const loadAnalogs = ({ ticker = 'SPY', horizon = 21, mode = 'macro', topK = 15 } = {}) =>
  get(`/alpha-engine/public/analogs?ticker=${encodeURIComponent(ticker)}&horizon=${horizon}&mode=${encodeURIComponent(mode)}&top_k=${topK}`)
export const loadPotions = () => Promise.resolve(potions)
