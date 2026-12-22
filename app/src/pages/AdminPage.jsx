import { useState } from 'react'
import { getAdminOverview } from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { InvitesSection } from './admin/InvitesSection.jsx'
import { IexSlotsSection } from './admin/IexSlotsSection.jsx'
import { BackfillSection } from './admin/BackfillSection.jsx'
import { OpsHealthSection } from './admin/OpsHealthSection.jsx'

const EMPTY_IEX = { used: 0, limit: 30, corePinned: 10, dynamicUsed: 0, overflowCount: 0, symbols: [] }
const EMPTY_BACKFILL = { ratePerMin: 0, rateLimit: 120, counts: {}, rows: [] }

export function AdminPage() {
  usePageTitle('Admin')
  const { data: overview, loading, error: loadError, reload } = useShellQuery(getAdminOverview)
  const [message, setMessage] = useState(null)
  const [actionError, setActionError] = useState(null)

  const invites = overview?.invites ?? []
  const waitlist = overview?.waitlist ?? []
  const iex = overview?.iexSlots ?? EMPTY_IEX
  const backfill = overview?.backfill ?? EMPTY_BACKFILL
  const workers = Array.isArray(overview?.workers)
    ? overview.workers
    : overview?.workers?.list ?? []

  return (
    <SettingsLayout wide>
      <div className="cd-admin-grid cd-stack-8">
        <PageHeader
          eyebrow="Operations"
          title="Admin"
          description="Beta invites, shared IEX slot usage, backfill queue health, and worker status."
          containerClassName="cd-stack-2"
        />

        <FeedbackNote tone="green" role="status">{message}</FeedbackNote>
        <FeedbackNote tone="red" role="alert">{actionError || loadError}</FeedbackNote>

        <InvitesSection
          invites={invites}
          waitlist={waitlist}
          loading={loading}
          onChanged={reload}
          onMessage={setMessage}
          onError={setActionError}
        />
        <IexSlotsSection iex={iex} loading={loading} />
        <BackfillSection
          backfill={backfill}
          loading={loading}
          onChanged={reload}
          onMessage={setMessage}
          onError={setActionError}
        />
        <OpsHealthSection workers={workers} loading={loading} onError={setActionError} />
      </div>
    </SettingsLayout>
  )
}
