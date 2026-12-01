import ActivityHistory from './ActivityHistory'
import PaperPreview from './PaperPreview'
import StatusMark, { broadcastStatus } from './StatusMark'
import '../list-detail.css'

/** Shared activity and the reader's own recorded participation. */
export default function BroadcastPanel({ isOwner, broadcasting, sharedActivity, receivedActivity, participation, signedIn }) {
  const status = broadcastStatus(broadcasting)
  return (
    <div data-testid="broadcast-panel" className="tl-list-main">
      <section className="tl-studio-card">
        <h2>{isOwner ? 'Shared paper activity' : 'Paper activity'}</h2>
        <StatusMark kind={status.kind}>{status.label}</StatusMark>
        {broadcasting && <ActivityHistory items={sharedActivity} empty="No paper trades yet." />}
      </section>
      {!isOwner && broadcasting && (
        <section className="tl-studio-card">
          <h2>Your paper account</h2>
          <PaperPreview participation={participation} signedIn={signedIn} />
        </section>
      )}
      {!isOwner && (
        <section className="tl-studio-card">
          <h2>Recorded</h2>
          <ActivityHistory items={receivedActivity} empty="No paper trades from this broadcast." />
        </section>
      )}
    </div>
  )
}
