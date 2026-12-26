import { usePolling } from '../v2/api.js'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { PageHeader, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { RiskSection } from './settings/DeskSettingsSections.jsx'

export function SettingsRiskPage() {
  usePageTitle('Trade size')
  const settings = usePolling('/v2/settings', {}, 0)
  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader title="Trade size" containerClassName="cd-stack-2"
          description="How much one trade can lose if it hits its stop. We size suggestions from it; you choose the final amount on every trade." />
        {settings.data
          ? <RiskSection settings={settings.data} onSaved={settings.reload} />
          : settings.error ? (
            <div className="cd-stack-3">
              <FeedbackNote tone="red" role="alert">Couldn’t load settings.</FeedbackNote>
              <div><button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => settings.reload()}>Retry</button></div>
            </div>
          ) : <p className="cd-small cd-muted">Loading…</p>}
      </div>
    </SettingsLayout>
  )
}
