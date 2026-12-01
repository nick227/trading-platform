import { Link } from 'react-router-dom'
import { moneyWhole, sessionDate } from '../../../ui/format'
import { listPath } from '../paths'

/** A published list uses the same card as other publications. */
export default function ProfileLists({ list, authorHandle }) {
  if (!list) return null
  const symbols = (list.lines || []).map(line => line.symbol).filter(Boolean)
  return (
    <section data-testid="section-buy-list" aria-label="Published lists">
      <h2 className="tl-section-title">Published lists</h2>
      <article className="tl-profile-card">
        <div className="tl-profile-card__head">
          <h3 className="tl-profile-card__title"><Link to={listPath({ ...list, authorHandle })}>{list.name}</Link></h3>
          <span className="tl-meta">{list.publishedAt ? sessionDate(list.publishedAt, { year: true }) : '—'}</span>
        </div>
        {symbols.length > 0 && <p className="tl-body">{symbols.join(', ')}</p>}
        <p className="tl-body">{moneyWhole(list.total)} total</p>
      </article>
    </section>
  )
}
