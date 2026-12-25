import { usePolling } from '../v2/api.js'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { PageHeader, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { WatchlistSection } from './settings/DeskSettingsSections.jsx'

export function SettingsDeskPage() {
  usePageTitle('Your stocks')
  const settings = usePolling('/v2/settings', {}, 0)
  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader title="Your stocks" containerClassName="cd-stack-2"
          description="Stocks you want on the desk for your own trades. Suggested trades always cover SPY, QQQ and NVDA." />
        {settings.data ? (
          <>
            <WatchlistSection settings={settings.data} onSaved={settings.reload} />
          </>
        ) : settings.error ? (
          <div className="cd-stack-3">
            <FeedbackNote tone="red" role="alert">Couldn’t load settings.</FeedbackNote>
            <div><button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => settings.reload()}>Retry</button></div>
          </div>
        ) : <p className="cd-small cd-muted">Loading…</p>}
      </div>
    </SettingsLayout>
  )
}
