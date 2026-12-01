import { Link } from 'react-router-dom'
import { ContentState } from '../../../components/content/ContentBlocks'
import { STATUS_LABEL } from '../../platformBots/platformBotsApi'
import { programPath } from '../paths'

/** Agents and rules on this profile. Names and status, not engine identifiers. */
function title(program, profileName) {
  const name = String(program.name || '')
  if (/\((platform|tradeloom) paper\)/i.test(name) && profileName) return profileName
  return name.replace(/\s*\((Platform|TradeLoom) Paper\)\s*$/i, '')
}

export default function ProfilePrograms({ handle, profileName, programs = [] }) {
  return (
    <section className="tl-card-shell" data-testid="section-bots" aria-label="Programs">
      <h2 className="tl-section-title">Programs</h2>
      {!programs.length
        ? <ContentState title="No programs" testId="bots-empty" />
        : programs.map(program => (
          <article key={program.slug || program.id} className="tl-program-card" data-testid="profile-bot-card">
            <h3>{program.slug ? <Link to={programPath(handle, program.slug)}>{title(program, profileName)}</Link> : title(program, profileName)}</h3>
            <p className="tl-muted">{STATUS_LABEL[program.status] ?? program.status}</p>
          </article>
        ))}
    </section>
  )
}
