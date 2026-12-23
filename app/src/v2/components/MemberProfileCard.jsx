// Single-column flat dark Member Profile view matching V2_MEMBER_PROFILES_SPEC.md (--container-640).
// Fail-closed privacy: raw $ P&L is hidden unless explicitly opted in; account size, share quantities,
// and open/watching positions are never rendered under any setting.
import { dollars, setupName } from '../format.js'
import './memberProfiles.css'

export const BROKER_VERIFICATION_TIERS = Object.freeze({
  none: { dot: null, defaultLabel: null },
  paper_verified: { dot: 'mp-dot-amber', defaultLabel: 'Paper broker-synced · Alpaca Paper' },
  live_verified: { dot: 'mp-dot-green', defaultLabel: 'Broker-verified · Live' },
})

const PROCESS_META = Object.freeze({
  clean: { dot: 'mp-dot-green', label: 'Clean' },
  minor_slip: { dot: 'mp-dot-amber', label: 'Minor slip' },
  rule_break: { dot: 'mp-dot-red', label: 'Rule break' },
})

const FILL_SOURCE_LABEL = Object.freeze({
  broker: 'Broker-synced',
  paper_broker: 'Alpaca Paper',
  live_broker: 'Live broker',
  mixed: 'Mixed',
  manual: 'Manual',
})

const OPEN_STATES = new Set(['watching', 'in_trade', 'planned', 'unscheduled'])

function isClosedRecap(recap) {
  if (!recap || typeof recap !== 'object') return false
  if (recap.closed === false) return false
  if (Number(recap.openQty ?? 0) > 0) return false
  if (recap.state && OPEN_STATES.has(recap.state)) return false
  if (recap.sell === null && recap.closed !== true) return false
  return true
}

function formatR(value) {
  if (value == null || !Number.isFinite(Number(value))) return null
  const n = Number(value)
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}R`
}

function formatPct(value) {
  if (value == null || !Number.isFinite(Number(value))) return null
  return `${Math.round(Number(value))}%`
}

function setupLabel(setupId) {
  if (!setupId || setupId === 'custom') return 'My plan'
  return setupName(setupId)
}

function provenanceLabel(recap) {
  if (recap.fillSource === 'broker') {
    if (recap.verificationTier === 'paper_verified') return FILL_SOURCE_LABEL.paper_broker
    if (recap.verificationTier === 'live_verified') return FILL_SOURCE_LABEL.live_broker
    return FILL_SOURCE_LABEL.broker
  }
  return FILL_SOURCE_LABEL[recap.fillSource] ?? FILL_SOURCE_LABEL.manual
}

function resolvePrivacy(profile, privacy) {
  const p = privacy ?? profile?.privacy ?? {}
  return {
    showDollarPnl: p.showDollarPnl === true,
    showProcessScore: p.showProcessScore !== undefined ? p.showProcessScore === true : profile?.stats?.processScore != null,
    showRuleStreak: p.showRuleStreak !== undefined ? p.showRuleStreak === true : profile?.stats?.streak != null,
    showRMultiples: p.showRMultiples !== undefined ? p.showRMultiples === true : profile?.stats?.avgR != null,
    showClosedRecaps: p.showClosedRecaps !== undefined ? p.showClosedRecaps === true : profile?.capabilities?.showClosedRecaps === true,
    showBrokerVerified: p.showBrokerVerified !== undefined ? p.showBrokerVerified === true : true,
    recapDelayMode: p.recapDelayMode ?? profile?.capabilities?.recapDelayMode ?? 'next_session',
  }
}

export function MemberProfileCard({
  profile,
  privacy = null,
  recaps = [],
  period = '30d',
  onPeriodChange = null,
  onToggleFollow = null,
  onEdit = null,
}) {
  if (!profile) return null
  const perms = resolvePrivacy(profile, privacy)
  const stats = profile.stats ?? {}
  const verification = profile.verification ?? null
  const tier = verification?.tier && BROKER_VERIFICATION_TIERS[verification.tier] ? verification.tier : 'none'
  const tierMeta = BROKER_VERIFICATION_TIERS[tier]
  const showBadge = perms.showBrokerVerified && (tier === 'paper_verified' || tier === 'live_verified')
  const badgeLabel = verification?.label ?? tierMeta.defaultLabel
  const badgeCoverage = verification?.verifiedTrades != null && verification?.totalClosedTrades != null
    ? `(${verification.verifiedTrades}/${verification.totalClosedTrades} closed trades)`
    : null

  const tags = Array.isArray(profile.methodologyTags) ? profile.methodologyTags.slice(0, 8) : []
  const closedRecaps = Array.isArray(recaps) ? recaps.filter(isClosedRecap) : []

  const processScoreText = perms.showProcessScore ? formatPct(stats.processScore?.pct) : null
  const streakText = perms.showRuleStreak && stats.streak?.current != null
    ? `${stats.streak.current} session${stats.streak.current === 1 ? '' : 's'}`
    : null
  const avgRText = perms.showRMultiples ? formatR(stats.avgR) : null
  const realizedPnlText = perms.showDollarPnl && stats.realizedPnlCents != null
    ? dollars(stats.realizedPnlCents, { signed: true })
    : null

  const hasOptedInStats = Boolean(
    processScoreText != null || streakText != null || avgRText != null || realizedPnlText != null,
  )

  return (
    <article
      className="mp-card"
      data-theme="dark"
      aria-label={`${profile.displayName ?? profile.handle} member profile`}
    >
      {/* Band 1: Identity */}
      <header className="mp-band">
        <div className="mp-header-row">
          <div className="mp-identity">
            <div className="mp-handle">@{profile.handle}</div>
            <h2 className="mp-name">{profile.displayName}</h2>
            {profile.headline && <p className="mp-headline">{profile.headline}</p>}
          </div>
          {profile.isOwner && onEdit ? (
            <button type="button" className="mp-btn mp-btn-secondary" onClick={onEdit}>
              Edit profile
            </button>
          ) : onToggleFollow && !profile.isOwner ? (
            <button
              type="button"
              className={`mp-btn ${profile.isFollowing ? 'mp-btn-secondary' : 'mp-btn-primary'}`}
              onClick={onToggleFollow}
            >
              {profile.isFollowing ? 'Following' : 'Follow'}
            </button>
          ) : null}
        </div>

        {(showBadge || profile.followerCount != null) && (
          <div className="mp-meta-row">
            {showBadge && (
              <div className="mp-verified" data-testid="broker-verified-badge" data-tier={tier}>
                <span className={`mp-dot ${tierMeta.dot}`} aria-hidden="true" />
                <span>{badgeLabel}</span>
                {badgeCoverage && <span className="mp-verified-count">{badgeCoverage}</span>}
              </div>
            )}
            {profile.followerCount != null && (
              <span className="mp-meta-text">
                {profile.followerCount} follower{profile.followerCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
        )}

        {tags.length > 0 && (
          <ul className="mp-tags" aria-label="Methodology tags">
            {tags.map((tag) => (
              <li key={tag} className="mp-tag">{tag}</li>
            ))}
          </ul>
        )}
      </header>

      {/* Band 2: Period Summary */}
      <section className="mp-band" aria-label="Period summary">
        <div className="mp-section-head">
          <h3 className="mp-section-label">Summary · {stats.period ?? period}</h3>
          {onPeriodChange && (
            <div className="mp-period-tabs" role="group" aria-label="Summary period">
              {['30d', '90d'].map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`mp-period-btn${(stats.period ?? period) === p ? ' is-active' : ''}`}
                  aria-pressed={(stats.period ?? period) === p}
                  onClick={() => onPeriodChange(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mp-stats-grid">
          <div className="mp-stat-cell">
            <span className="mp-stat-label">Closed trades</span>
            <span className="mp-stat-value">{stats.trades ?? 0}</span>
          </div>

          {processScoreText != null && (
            <div className="mp-stat-cell">
              <span className="mp-stat-label">Process score</span>
              <span className="mp-stat-value">{processScoreText}</span>
              {stats.processScore?.cleanDays != null && (
                <span className="mp-stat-sub">
                  {stats.processScore.cleanDays} clean day{stats.processScore.cleanDays === 1 ? '' : 's'}
                </span>
              )}
            </div>
          )}

          {streakText != null && (
            <div className="mp-stat-cell">
              <span className="mp-stat-label">Rule streak</span>
              <span className="mp-stat-value">{streakText}</span>
              {stats.streak?.longest != null && (
                <span className="mp-stat-sub">Best {stats.streak.longest}</span>
              )}
            </div>
          )}

          {avgRText != null && (
            <div className="mp-stat-cell">
              <span className="mp-stat-label">Avg R</span>
              <span className={`mp-stat-value${Number(stats.avgR) > 0 ? ' mp-up' : Number(stats.avgR) < 0 ? ' mp-down' : ''}`}>
                {avgRText}
              </span>
            </div>
          )}

          {realizedPnlText != null && (
            <div className="mp-stat-cell" data-testid="stat-realized-pnl">
              <span className="mp-stat-label">Realized P&amp;L</span>
              <span className={`mp-stat-value${stats.realizedPnlCents > 0 ? ' mp-up' : stats.realizedPnlCents < 0 ? ' mp-down' : ''}`}>
                {realizedPnlText}
              </span>
            </div>
          )}
        </div>

        {!hasOptedInStats && (
          <p className="mp-note" style={{ marginTop: 'var(--space-3)' }}>
            Metrics are kept private by this trader.
          </p>
        )}
      </section>

      {/* Band 3: Philosophy (optional) */}
      {profile.philosophy && (
        <section className="mp-band" aria-label="Trading philosophy">
          <p className="mp-philosophy">{profile.philosophy}</p>
        </section>
      )}

      {/* Band 4: Closed-only recaps */}
      <section className="mp-band" aria-label="Closed trade recaps">
        <div className="mp-section-head">
          <h3 className="mp-section-label">Closed recaps</h3>
          {perms.showClosedRecaps && (
            <span className="mp-meta-text">
              {perms.recapDelayMode === 'after_close' ? 'after close' : 'next session'}
            </span>
          )}
        </div>

        {!perms.showClosedRecaps ? (
          <p className="mp-note">Closed trade recaps are private.</p>
        ) : closedRecaps.length === 0 ? (
          <p className="mp-note">No closed trade recaps published yet.</p>
        ) : (
          <div className="mp-table-wrap">
            <table className="mp-table" data-testid="closed-recaps-table">
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  <th scope="col">Symbol</th>
                  <th scope="col">Setup</th>
                  <th scope="col">Process</th>
                  <th scope="col" className="mp-num">Result</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {closedRecaps.map((recap, idx) => {
                  const proc = PROCESS_META[recap.processState] ?? { dot: 'mp-dot-muted', label: '—' }
                  const rText = perms.showRMultiples ? formatR(recap.rMultiple) : null
                  const pnlText = perms.showDollarPnl && recap.pnlCents != null
                    ? dollars(recap.pnlCents, { signed: true })
                    : null
                  const tiltText = perms.showDollarPnl && Number(recap.tiltTaxCents) > 0
                    ? `${dollars(recap.tiltTaxCents)} Tilt Tax`
                    : null
                  return (
                    <tr key={recap.id ?? `${recap.session}-${recap.symbol}-${idx}`}>
                      <td className="mp-mono">{recap.session}</td>
                      <td className="mp-mono">{recap.symbol}</td>
                      <td>
                        {setupLabel(recap.setupId)}
                        {recap.note && <div className="mp-recap-note">{recap.note}</div>}
                        {tiltText && <div className="mp-recap-note mp-down">{tiltText}</div>}
                      </td>
                      <td>
                        <span className="mp-process">
                          <span className={`mp-dot ${proc.dot}`} aria-hidden="true" />
                          <span>{proc.label}</span>
                        </span>
                      </td>
                      <td className="mp-num">
                        {rText != null && (
                          <span className={Number(recap.rMultiple) > 0 ? 'mp-up' : Number(recap.rMultiple) < 0 ? 'mp-down' : ''}>
                            {rText}
                          </span>
                        )}
                        {rText != null && pnlText != null && <span className="mp-muted"> · </span>}
                        {pnlText != null && (
                          <span className={recap.pnlCents > 0 ? 'mp-up' : recap.pnlCents < 0 ? 'mp-down' : ''}>
                            {pnlText}
                          </span>
                        )}
                        {rText == null && pnlText == null && <span className="mp-muted">—</span>}
                      </td>
                      <td className="mp-mono mp-muted">{provenanceLabel(recap)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Band 5: Quiet footer disclosure */}
      <footer className="mp-band">
        <p className="mp-note">
          Closed trades only. Past execution records are not investment advice or trade recommendations.
        </p>
      </footer>
    </article>
  )
}
