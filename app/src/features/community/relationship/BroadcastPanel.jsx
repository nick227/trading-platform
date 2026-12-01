import ActivityHistory from './ActivityHistory'
import BroadcastControl from './BroadcastControl'
import StatusMark, { broadcastStatus } from './StatusMark'

/** One card for broadcasting status, the viewer's relationship, and recorded paper activity. */
export default function BroadcastPanel({ profile, isOwner, synced, receivedActivity = [], onSaved }) {
  const status = broadcastStatus(profile.broadcasting)
  const recorded = isOwner ? (profile.broadcasting ? profile.sharedActivity : []) : receivedActivity
  const waiting = synced && profile.broadcasting && !recorded?.length
  return (
    <section className="tl-studio-card" data-testid="broadcast-panel" aria-label="Broadcasting">
      <h2>Broadcasting</h2>
      <StatusMark kind={status.kind}>{status.label}</StatusMark>
      {synced && <StatusMark kind="on">Synced</StatusMark>}
      {waiting && <StatusMark kind="wait">Waiting for activity</StatusMark>}
      {isOwner && <BroadcastControl profile={profile} onSaved={onSaved} />}
      {recorded?.length > 0 && <ActivityHistory items={recorded} empty="" />}
    </section>
  )
}
