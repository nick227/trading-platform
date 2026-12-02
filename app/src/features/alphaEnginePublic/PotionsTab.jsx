import { useAuth } from '../../app/AuthProvider'
import { isEngineAdmin } from './AlphaEngineLayout'
import { useSection } from './useSection'
import { loadPotions } from './data'
import { Chip, Hero, Section } from './parts'

/**
 * Potions: the engine's tested ingredient combinations, with the evidence for each.
 * First version: read-only. Admins also see the management columns (method, next step, decision due),
 * which become controls once the engine serves /api/capabilities (#71).
 */
const SHELVES = [
  ['live', 'On the shelf', 'In use by TradeLoom today.'],
  ['ready', 'Ready to serve', 'Passed a pre-declared test; waiting to deploy.'],
  ['shadow', 'Brewing', 'Recorded and scored, not shown to users.'],
  ['failed', "Didn't work", 'Tested and rejected. Kept so nobody repeats them.'],
]
const TONE = { live: 'pos', ready: 'accent', shadow: 'warn', failed: 'muted' }
const LABEL = { live: 'Live', ready: 'Ready', shadow: 'Shadow', failed: 'Failed' }

function PotionCard({ p, admin }) {
  return (
    <article className={`aep-potion aep-potion--${p.status}`}>
      <header className="aep-potion__head">
        <Chip tone={TONE[p.status]}>{LABEL[p.status]}</Chip>
        <h3 className="aep-potion__name">{p.name}</h3>
      </header>
      <p className="aep-potion__makes">{p.makes}</p>
      <ol className="aep-potion__ingredients" aria-label="Ingredients">
        {p.ingredients.map((i) => <li key={i}>{i}</li>)}
      </ol>
      <dl className="aep-kv">
        <div><dt>Result</dt><dd className="aep-strong">{p.evidence.result}{p.evidence.target ? ` · target ${p.evidence.target}` : ''}</dd></div>
        <div><dt>Test</dt><dd>{p.evidence.kind}{p.evidence.window ? ` · ${p.evidence.window}` : ''}{p.evidence.testDates ? ` · ${p.evidence.testDates} test dates` : ''}</dd></div>
        {p.usedBy.length ? <div><dt>Used by</dt><dd>{p.usedBy.join(' · ')}</dd></div> : null}
        {admin ? (
          <>
            {p.method ? <div><dt>Method</dt><dd><code>{p.method}</code></dd></div> : null}
            <div><dt>Next step</dt><dd>{p.next}</dd></div>
            {p.due ? <div><dt>Decision due</dt><dd>{p.due}</dd></div> : null}
          </>
        ) : null}
      </dl>
    </article>
  )
}

export default function PotionsTab() {
  const { user } = useAuth() ?? {}
  const admin = isEngineAdmin(user)
  const shelf = useSection(loadPotions, [])
  return (
    <Section id="potions" title="Potions" state={shelf}
             lede="Each potion is a combination of ingredients the engine tested. Only ones that pass a test on unseen data reach the shelf.">
      {(d) => {
        const count = (k) => d.potions.filter((p) => p.status === k).length
        return (
          <>
            <Hero label="Potions in use" value={`${count('live')}`}>
              <span>{count('ready')} ready to serve</span>
              <span>{count('shadow')} brewing</span>
              <span className="tl-muted">{count('failed')} didn't work · updated {d.updated}</span>
            </Hero>
            {SHELVES.map(([k, title, note]) => {
              const list = d.potions.filter((p) => p.status === k)
              if (!list.length) return null
              return (
                <div key={k} className="aep-shelf">
                  <h3 className="aep-h3">{title} <span className="tl-muted aep-shelf__note">{note}</span></h3>
                  <div className="aep-potions">{list.map((p) => <PotionCard key={p.id} p={p} admin={admin} />)}</div>
                </div>
              )
            })}
          </>
        )
      }}
    </Section>
  )
}
