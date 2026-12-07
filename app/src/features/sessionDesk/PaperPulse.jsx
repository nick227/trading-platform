import { useEffect, useState } from 'react'
import { get } from '../../api/client'
import { normalizeValuation } from '../home/homeApi'
import { money, signedMoney } from '../../ui/format'

export function bookFigures(book) {
  if (!book || book.equity == null) return { line: 'Paper book figures are unavailable.', ready: false }
  return {
    ready: true,
    equity: money(book.equity),
    returnLine: book.totalPnl == null ? null : `${signedMoney(book.totalPnl)} return`,
    label: book.simulated ? 'Paper book' : 'Book'
  }
}

export function usePaperBook() {
  const [figures, setFigures] = useState(null)
  useEffect(() => {
    let cancel = false
    get('/account/valuation')
      .then(raw => { if (!cancel) setFigures(bookFigures(normalizeValuation(raw))) })
      .catch(() => { if (!cancel) setFigures(bookFigures(null)) })
    return () => { cancel = true }
  }, [])
  return figures
}

/** Equity and return on the dashboard. Stays on this page. */
export default function PaperPulse() {
  const figures = usePaperBook()
  if (!figures) return null
  return (
    <section className="tl-card-shell desk-book-card" aria-labelledby="paper-book-title">
      <h2 className="tl-section-title" id="paper-book-title">{figures.label ?? 'Paper book'}</h2>
      {figures.ready ? (
        <p className="desk-book-line">
          <span className="tl-num">{figures.equity}</span>
          {figures.returnLine && <> · <span className="tl-num">{figures.returnLine}</span></>}
        </p>
      ) : (
        <p className="desk-book-line">{figures.line}</p>
      )}
    </section>
  )
}
