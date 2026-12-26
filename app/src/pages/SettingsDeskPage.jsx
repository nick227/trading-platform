import { usePolling } from '../v2/api.js'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { PageHeader, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { WatchlistSection, DailyPlanSection } from './settings/DeskSettingsSections.jsx'

export function SettingsDeskPage() {
  usePageTitle('Daily plan')
  const settings = usePolling('/v2/settings', {}, 0)
  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader title="Daily plan" containerClassName="cd-stack-2"
          description="What your day looks like: how many trades to suggest, when you trade, and your stocks." />
        {settings.data ? (
          <>
            <DailyPlanSection settings={settings.data} onSaved={settings.reload} />
            <div className="cd-stack-3">
              <h2 className="cd-section-title">Your stocks</h2>
              <p className="cd-small cd-muted">Stocks you want on the desk for your own trades. Suggested trades always cover SPY, QQQ and NVDA.</p>
              <WatchlistSection settings={settings.data} onSaved={settings.reload} />
            </div>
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
