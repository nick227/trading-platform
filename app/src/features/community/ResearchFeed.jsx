import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ContentState } from '../../components/content/ContentBlocks'
import { sessionDate } from '../../ui/format'
import { loadResearchFeed } from './communityApi'
import { PublishedResearchBody } from './PublishedResearch'

export default function ResearchFeed() {
  const [state, setState] = useState({ status: 'loading', items: [], error: null })

  const load = useCallback(async () => {
    setState(current => ({ ...current, status: 'loading', error: null }))
    try {
      const data = await loadResearchFeed()
      setState({ status: 'ready', items: data?.items ?? [], error: null })
    } catch (err) {
      setState({
        status: 'error',
        items: [],
        error: err.serverMessage || err.message || 'Could not load research.'
      })
    }
  }, [])

  useEffect(() => { load() }, [load])

  if (state.status === 'loading') return <p role="status">Loading research…</p>
  if (state.status === 'error') {
    return (
      <ContentState title="Research unavailable" description={state.error} tone="error">
        <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
      </ContentState>
    )
  }
  if (!state.items.length) {
    return (
      <ContentState
        title="No published research"
        description="Investigations appear here after a followed profile or a platform personality publishes them."
        testId="research-feed-empty"
      />
    )
  }
  return (
    <div className="tl-research-feed" data-testid="research-feed">
      {state.items.map(item => (
        <article key={item.id} className="tl-profile-card">
          <div className="tl-profile-card__head">
            <h2 className="tl-profile-card__title">
              <Link to={`/u/${encodeURIComponent(item.profile.handle)}`}>{item.profile.displayName}</Link>
            </h2>
            <span className="tl-small tl-muted">{sessionDate(item.sessionDate)}</span>
          </div>
          <h3 className="tl-content-subheading">{item.headline}</h3>
          <PublishedResearchBody item={item} />
        </article>
      ))}
    </div>
  )
}
