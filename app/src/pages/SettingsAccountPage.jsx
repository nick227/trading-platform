import { useState } from 'react'
import { getTwoFactorStatus } from '../api/shellClient.js'
import { usePolling } from '../v2/api.js'
import { TimeZoneSection } from './settings/DeskSettingsSections.jsx'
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
  const settings = usePolling('/v2/settings', {}, 0)
  const [localTfaOverride, setLocalTfaOverride] = useState(undefined)

  const twoFactorEnabled =
    localTfaOverride !== undefined
      ? localTfaOverride
      : typeof tfaQuery.data?.enabled === 'boolean'
        ? tfaQuery.data.enabled
        : Boolean(user?.twoFactorEnabled)

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader title="Account" containerClassName="cd-stack-2" />
        <ProfileSection />
        {settings.data?.preferences && settings.data?.limits && <TimeZoneSection settings={settings.data} onSaved={settings.reload} />}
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
