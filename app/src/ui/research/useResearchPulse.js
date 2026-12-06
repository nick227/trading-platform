import { get } from '../../api/client'
import { useResource } from '../../data/useResource'

const loadPulse = ({ signal }) => get('/public/profiles/research-pulse', {}, { signal })

/**
 * The public research pulse (publications, calendar, perspectives, debates, record).
 * Home, Analysts and the research network share one answer: moving between them reuses it.
 */
export function useResearchPulse() {
  return useResource('research/pulse', loadPulse)
}
