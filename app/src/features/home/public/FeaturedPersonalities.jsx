import { Link } from 'react-router-dom'
import { DASH, listJoin, moneyWhole, plural } from '../../../ui/format'

function monogram(name, handle) {
  const source = String(name || handle || '').trim()
  const parts = source.split(/\s+/).slice(0, 2)
  return parts.map((p) => p[0] || '').join('').toUpperCase() || '•'
}

function formatCadence(cadence) {
  if (!cadence) return null
  if (typeof cadence === 'string') return cadence
  if (typeof cadence === 'object') return cadence.label || cadence.detail || null
  return null
}

export default function FeaturedPersonalities({
  profilesState,
  featuredPersonalities,
}) {
  return (
    <section className="tl-home-section" id="ai-personalities" aria-labelledby="ai-personalities-title">
      <header className="tl-home-section-head">
        <div>
          <h2 id="ai-personalities-title">Meet the AI bots</h2>
          <p>
            Four autonomous bots with distinct strategies. Inspect their holdings, research notes, and every trade they make.
          </p>
        </div>
        <Link className="tl-home-inline-link" to="/profiles">
          All profiles in Community <span aria-hidden="true">↗</span>
        </Link>
      </header>

      {profilesState.status === 'loading' ? (
        <div className="tl-home-gallery" aria-busy="true" aria-label="Loading AI personalities">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="tl-home-plate">
              <div className="tl-home-plate__media tl-home-skel tl-home-skel--portrait" aria-hidden="true" />
              <div className="tl-home-plate__body">
                <div className="tl-home-skel tl-home-skel--line-lg" />
                <div className="tl-home-skel tl-home-skel--line-md" />
                <div className="tl-home-skel tl-home-skel--line-sm" />
              </div>
            </div>
          ))}
        </div>
      ) : profilesState.status === 'error' ? (
        <div className="tl-home-state tl-home-state--bordered" role="status">
          <span>Public personality profiles are temporarily unavailable.</span>
          <Link to="/profiles">Open Community directory ↗</Link>
        </div>
      ) : featuredPersonalities.length === 0 ? (
        <div className="tl-home-state tl-home-state--bordered" role="status">
          <span>No public AI personalities are published yet.</span>
          <Link to="/profiles">Open Community directory ↗</Link>
        </div>
      ) : (
        <div className="tl-home-gallery" data-testid="featured-personalities">
          {featuredPersonalities.map((profile) => {
            const symbols = Array.isArray(profile.symbols) ? profile.symbols : []
            const universe = symbols.length
              ? `Watches ${listJoin(symbols, 2)}`
              : (profile.universeLabel || DASH)
            const methodology = profile.methodologyTags?.[0] ?? 'Systematic'
            const cadenceText = formatCadence(profile.evaluationCadence)
            const fillsText = profile.transactionCount != null ? plural(profile.transactionCount, 'trade') : null
            const capitalText = profile.simulatedCapital != null ? `${moneyWhole(profile.simulatedCapital)} paper` : null
            const summaryLine = [universe, cadenceText, fillsText || capitalText]
              .filter((x) => x && x !== DASH)
              .join(' · ')

            return (
              <article key={profile.id ?? profile.handle} className="tl-home-plate" data-testid="personality-card">
                <Link to={profile.href} className="tl-home-plate__media" tabIndex={-1} aria-hidden="true">
                  {profile.portraitUrl ? (
                    <img
                      src={profile.portraitUrl}
                      alt={`${profile.displayName} bot illustration`}
                      loading="eager"
                    />
                  ) : (
                    <div className="tl-home-plate__monogram">
                      <span>{monogram(profile.displayName, profile.handle)}</span>
                    </div>
                  )}
                </Link>
                <div className="tl-home-plate__body">
                  <div className="tl-home-plate__title-row">
                    <h3>{profile.displayName}</h3>
                    <span className="tl-home-plate__handle">@{profile.handle}</span>
                  </div>
                  <p className="tl-home-plate__method">{methodology}</p>
                  {profile.headline && (
                    <p className="tl-home-plate__headline">{profile.headline}</p>
                  )}
                  <p className="tl-home-plate__meta tl-num">{summaryLine || DASH}</p>
                  <Link className="tl-home-inline-link" to={profile.href}>
                    Inspect bot <span aria-hidden="true">↗</span>
                  </Link>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
