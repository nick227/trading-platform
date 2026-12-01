import './relationship.css'
import StatusMark, { broadcastStatus } from './StatusMark'

/** Name, handle, and the two audiences: followers and synced participants. */
export default function IdentityHeader({ name, handle, kind, headline, followers = 0, synced = 0, broadcasting = false, children }) {
  const followerCount = Number(followers) || 0
  const syncedCount = Number(synced) || 0
  return (
    <div className="tl-rel-identity">
      <h1 className="tl-title" style={{ margin: 0 }}>{name}</h1>
      <div className="tl-profile-meta" data-testid="profile-identity-meta">
        <span>@{handle}</span>
        {kind && <><span aria-hidden="true">·</span><span data-testid="profile-kind-badge">{kind}</span></>}
      </div>
      <div className="tl-audience" aria-label="Audience">
        <span data-testid="profile-follower-count"><strong>{followerCount}</strong> {followerCount === 1 ? 'follower' : 'followers'}</span>
        <span data-testid="profile-synced-count"><strong>{syncedCount}</strong> synced</span>
      </div>
      <StatusMark kind={broadcastStatus(broadcasting).kind}>{broadcastStatus(broadcasting).label}</StatusMark>
      {headline && <p className="tl-profile-headline">{headline}</p>}
      {children}
    </div>
  )
}
