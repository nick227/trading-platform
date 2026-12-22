import { usePolling } from '../v2/api.js'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { PageHeader } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { DisplaySection, WatchlistSection } from './settings/DeskSettingsSections.jsx'

export function SettingsDeskPage() {
  usePageTitle('Desk')
  const settings = usePolling('/v2/settings', {}, 0)
  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader eyebrow="Desk & Trading" title="Desk" containerClassName="cd-stack-2"
          description="How the desk shows times and the calendar, and which tickers it follows." />
        {settings.data ? (
          <>
            <DisplaySection settings={settings.data} onSaved={settings.reload} />
            <WatchlistSection settings={settings.data} onSaved={settings.reload} />
          </>
        ) : <p className="cd-small cd-muted">{settings.error ? 'Couldn’t load settings.' : 'Loading…'}</p>}
      </div>
    </SettingsLayout>
  )
}
