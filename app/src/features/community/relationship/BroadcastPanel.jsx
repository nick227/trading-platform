import { ContentSection } from '../../../components/content/ContentBlocks'
import ActivityHistory from './ActivityHistory'
import PaperPreview from './PaperPreview'

/** Both sides of a broadcast: what is shared, and what it means on your account. */
export default function BroadcastPanel({ isOwner, broadcasting, sharedActivity, receivedActivity, participation, signedIn }) {
  const sharingTitle = isOwner ? 'Paper activity you are sharing' : 'Paper activity they are sharing'
  return (
    <div data-testid="broadcast-panel">
      <ContentSection title={sharingTitle} description={isOwner
        ? 'People who sync receive a corresponding paper trade on their own account. They never see your balance.'
        : 'This is the activity a sync participates in. It is not an order on your account until it is mirrored.'}>
        <ActivityHistory items={broadcasting ? sharedActivity : []} empty={broadcasting ? 'No paper trades have been shared yet.' : 'Broadcasting is off, so nothing further is being shared.'} />
      </ContentSection>
      {!isOwner && (
        <ContentSection title="On your paper account">
          {broadcasting
            ? <PaperPreview participation={participation} signedIn={signedIn} />
            : <p>Broadcasting is off. No new paper trades will arrive. Trades already on your account stay there.</p>}
        </ContentSection>
      )}
      {!isOwner && (
        <ContentSection title="Recorded on your account">
          <ActivityHistory items={receivedActivity} empty="Nothing from this broadcast is on your paper account yet." />
        </ContentSection>
      )}
    </div>
  )
}
