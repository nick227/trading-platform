import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getTwoFactorStatus, getV2AiUsage } from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { ProfileSection } from './settings/ProfileSection.jsx'
import { MemberProfileSettingsSection } from './settings/MemberProfileSettingsSection.jsx'
import { PasswordSection } from './settings/PasswordSection.jsx'
import { TwoFactorSection } from './settings/TwoFactorSection.jsx'
import { SessionsSection } from './settings/SessionsSection.jsx'
import { DataExportSection } from './settings/DataExportSection.jsx'
import { DeleteAccountSection } from './settings/DeleteAccountSection.jsx'

export function SettingsAccountPage() {
  const { user } = useShellAuth()
  usePageTitle('Account')
  const tfaQuery = useShellQuery(getTwoFactorStatus)
  const aiUsageQuery = useShellQuery(getV2AiUsage)
  const [localTfaOverride, setLocalTfaOverride] = useState(undefined)

  const twoFactorEnabled =
    localTfaOverride !== undefined
      ? localTfaOverride
      : typeof tfaQuery.data?.enabled === 'boolean'
        ? tfaQuery.data.enabled
        : Boolean(user?.twoFactorEnabled)

  const aiSpentCents = aiUsageQuery.data?.spentCents ?? 0
  const aiBudgetCents = aiUsageQuery.data?.budgetCents ?? 2500

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader
          eyebrow="Settings"
          title="Account"
          description="Account profile, sign-in credentials, active sessions, and full account data export."
          containerClassName="cd-stack-2"
        />
        <ProfileSection />
        <section className="cd-section cd-stack-2" aria-labelledby="ai-usage-heading">
          <h2 id="ai-usage-heading" className="cd-section-title">Ask AI monthly usage</h2>
          <p className="cd-small cd-muted tabular-nums">
            ${(aiSpentCents / 100).toFixed(2)} / ${Math.round(aiBudgetCents / 100)} this month
            {' · '}
            <Link to="/settings/billing">Billing details</Link>
          </p>
        </section>
        <MemberProfileSettingsSection />
        <PasswordSection />
        <TwoFactorSection enabled={twoFactorEnabled} onStatusChange={setLocalTfaOverride} />
        <SessionsSection />
        <DataExportSection />
        <DeleteAccountSection twoFactorEnabled={twoFactorEnabled} />
      </div>
    </SettingsLayout>
  )
}
