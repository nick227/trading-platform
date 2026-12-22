import { usePolling } from '../v2/api.js'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { PageHeader } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { RiskSection } from './settings/DeskSettingsSections.jsx'

export function SettingsRiskPage() {
  usePageTitle('Risk limits')
  const settings = usePolling('/v2/settings', {}, 0)
  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader eyebrow="Desk & Trading" title="Risk limits" containerClassName="cd-stack-2"
          description="The dollar limits the desk enforces before you watch a plan and while you trade." />
        {settings.data
          ? <RiskSection settings={settings.data} onSaved={settings.reload} />
          : <p className="cd-small cd-muted">{settings.error ? 'Couldn’t load settings.' : 'Loading…'}</p>}
      </div>
    </SettingsLayout>
  )
}
