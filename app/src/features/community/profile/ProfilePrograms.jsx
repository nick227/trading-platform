import { Link } from 'react-router-dom'
import { ContentState } from '../../../components/content/ContentBlocks'
import { programStatusLabel } from '../../platformBots/platformBotsApi'
import { moneyWhole, sessionDate } from '../../../ui/format'
import { botPath } from '../paths'

/** Agents and rules on this profile. Names and status, not engine identifiers. */
function title(program, profileName) {
  const name = String(program.name || '')
  if (/\((platform|tradeloom) paper\)/i.test(name) && profileName) return profileName
  return name.replace(/\s*\((Platform|TradeLoom) Paper\)\s*$/i, '')
}

export default function ProfilePrograms({ handle, profileName, programs = [] }) {
  return (
    <section className="tl-card-shell" data-testid="section-bots" aria-label="Bots">
      <h2 className="tl-section-title">Bots</h2>
      {!programs.length
        ? <ContentState title="No bots" testId="bots-empty" />
        : programs.map(program => (
          <article key={program.slug || program.id} className="tl-program-card" data-testid="profile-bot-card">
            <h3>{program.slug ? <Link to={botPath(handle, program.slug)}>{title(program, profileName)}</Link> : title(program, profileName)}</h3>
            <p className="tl-muted tl-program-card__meta">
              {programStatusLabel(program)}
              {Array.isArray(program.symbols) && program.symbols.length > 0 ? ` · ${program.symbols.join(', ')}` : ''}
              {program.allocatedCapital ? ` · ${moneyWhole(program.allocatedCapital)}` : ''}
            </p>
            {program.latestEvaluation?.humanSummary && (
              <p className="tl-small tl-muted" data-testid="program-eval-summary">
                {program.latestEvaluation.humanSummary}
                {program.lastTransactionAt ? ` · Last fill ${sessionDate(program.lastTransactionAt)}` : ''}
              </p>
            )}
            {program.templateId && (
              <p className="tl-program-card__link">
                <Link to={`/strategies/${encodeURIComponent(program.templateId)}`} data-testid="program-rule-link">View rule &amp; backtest →</Link>
              </p>
            )}
          </article>
        ))}
    </section>
  )
}
