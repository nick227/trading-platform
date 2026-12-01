import { Link } from 'react-router-dom'
import ManagementRow from '../community/relationship/ManagementRow'
import '../community/list-detail.css'

const KIND = { buy: 'Buy List', sell: 'Sell List', trade: 'Trade List' }

/** Published lists this account has saved. */
export default function SavedListsSection({ lists }) {
  if (!lists?.length) return null
  return (
    <section className="tl-section" id="saved-lists" aria-labelledby="portfolio-saved-title">
      <h2 className="tl-section-title" id="portfolio-saved-title">Saved lists</h2>
      <div className="tl-studio-card">
        {lists.map(list => (
          <ManagementRow
            key={list.id}
            title={list.name}
            meta={KIND[list.listKind] || 'Buy List'}
            href={`/lists/${list.id}`}
            action={<Link to={`/lists/${list.id}`} className="tl-btn tl-btn--secondary tl-btn--sm">Open</Link>}
          />
        ))}
      </div>
    </section>
  )
}
