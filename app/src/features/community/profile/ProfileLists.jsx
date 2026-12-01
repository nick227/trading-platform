import { Link } from 'react-router-dom'
import { moneyWhole, sessionDate } from '../../../ui/format'
import { listPath } from '../paths'

/** A published list opens its own page. The card is the summary. */
export default function ProfileLists({ list, authorHandle }) {
  if (!list) return null
  const symbols = (list.lines || []).map(line => line.symbol).join(', ')
  return (
    <section className="tl-studio-card" data-testid="section-buy-list" aria-label="Published lists">
      <h2>Published lists</h2>
      <article>
        <h3><Link to={listPath({ ...list, authorHandle })}>{list.name}</Link></h3>
        <p className="tl-list-symbols">{list.publishedAt ? sessionDate(list.publishedAt, { year: true }) : '—'}</p>
        {symbols && <p className="tl-list-symbols">{symbols}</p>}
        <p className="tl-list-total"><span>Total</span><span>{moneyWhole(list.total)}</span></p>
      </article>
    </section>
  )
}
