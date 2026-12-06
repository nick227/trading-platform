import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { isEngineAdmin } from './AlphaEngineLayout'
import { useSection } from './useSection'
import { loadPotions } from './data'
import { Chip, Details, Section, TabIntro } from './parts'

/**
 * Potions (everyone): which recipes does the engine use? A potion is a tested combination of ingredients.
 * Dated JSON until the engine serves /api/capabilities (#71). Admins see the next step on each card.
 * Layout: CONTENT.md.
 */
const SHELVES = [
  ['live', 'In use', 'TradeLoom uses these today.'],
  ['ready', 'Ready to use', 'Passed a test on unseen data; switching on soon.'],
  ['testing', 'Being tested', 'Running quietly; not shown to users until it passes.'],
  ['failed', 'Rejected', 'Tested and dropped, so nobody tries them again.'],
]
const SHELF_OF = { live: 'live', ready: 'ready', shadow: 'testing', testing: 'testing', failed: 'failed' }
const TONE = { live: 'pos', ready: 'accent', testing: 'warn', failed: 'muted' }
const LABEL = { live: 'In use', ready: 'Ready', testing: 'Testing', failed: 'Rejected' }

function PotionCard({ p, admin }) {
  const shelf = SHELF_OF[p.status]
  return (
    <article className={`aep-potion aep-potion--${shelf}`}>
      <header className="aep-potion__head">
        <h3 className="aep-potion__name">{p.name}</h3>
        <Chip tone={TONE[shelf]}>{LABEL[shelf]}</Chip>
      </header>
      <p className="aep-potion__makes">{p.makes}</p>
      <ol className="aep-potion__ingredients" aria-label="Ingredients">
        {p.ingredients.map((i) => <li key={i}>{i}</li>)}
      </ol>
      <p className="aep-potion__result"><span className="aep-potion__label">Result</span>{p.evidence.result}</p>
      {p.usedBy.length ? <p className="aep-potion__result"><span className="aep-potion__label">Used for</span>{p.usedBy.join(', ')}</p> : null}
      {admin && p.next && shelf !== 'failed' ? <p className="aep-potion__result"><span className="aep-potion__label">Next</span>{p.next}{p.due ? ` Due ${p.due}.` : ''}</p> : null}
    </article>
  )
}

export default function PotionsTab() {
  const { user } = useAuth() ?? {}
  const admin = isEngineAdmin(user)
  const shelf = useSection(loadPotions, [])
  if (shelf.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (shelf.status !== 'ready') return null
  const d = shelf.data
  const on = (k) => d.potions.filter((p) => SHELF_OF[p.status] === k)
  return (
    <div className="aep-ed">
      <nav className="aep-breadcrumb" aria-label="Methods breadcrumb">
        <Link to="/alpha-engine">See current research overview →</Link>
      </nav>
      <TabIntro question="Which recipes does the engine use?" value={`${on('live').length} in use`}
                answer={`${on('ready').length} ready, ${on('testing').length} being tested, ${on('failed').length} rejected.`}>
        <span>A potion mixes a few inputs into one result, like a price range.</span>
      </TabIntro>
      {SHELVES.map(([k, title, note]) => (on(k).length ? (
        <Section key={k} id={`shelf-${k}`} title={title} lede={note}>
          {() => <div className="aep-potions">{on(k).map((p) => <PotionCard key={p.id} p={p} admin={admin} />)}</div>}
        </Section>
      ) : null))}
      <Details>
        <div className="aep-scroll">
          <table className="tl-table">
            <caption className="aep-h4">Methods and tests (updated {d.updated})</caption>
            <thead><tr><th scope="col">Potion</th><th scope="col">Status</th><th scope="col">Method</th><th scope="col">Test</th><th scope="col">Window</th><th scope="col" className="r">Test dates</th></tr></thead>
            <tbody>
              {d.potions.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td><td>{p.status}</td><td>{p.method ? <code>{p.method}</code> : '—'}</td>
                  <td>{p.evidence.kind}</td><td className="aep-nowrap">{p.evidence.window ?? p.tested ?? '—'}</td><td className="r">{p.evidence.testDates ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Details>
    </div>
  )
}
