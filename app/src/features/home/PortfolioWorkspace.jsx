import { Link } from 'react-router-dom'

export function PortfolioSyncs({ syncs }) {
  return (
    <section className="tl-section" id="synced" aria-labelledby="portfolio-synced-title" data-testid="portfolio-synced">
      <h2 className="tl-section-title" id="portfolio-synced-title">Synced</h2>
      {syncs.length === 0 ? <p className="tl-muted">No synced personalities.</p> : (
        <ul className="tl-list">
          {syncs.map(sync => (
            <li key={sync.handle}>
              <Link to={`/u/${encodeURIComponent(sync.handle)}`}>{sync.displayName}</Link>
              <span className="tl-small tl-muted"> {sync.simulationStatus === 'simulated' ? `Paper simulation · session ${sync.lastSession}` : 'Paper simulation · waiting for the source'}</span>
              {sync.headline && <span className="tl-small tl-muted"> {sync.headline}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
