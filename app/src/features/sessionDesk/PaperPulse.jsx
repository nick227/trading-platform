import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import { normalizeValuation } from '../home/homeApi'
import { money, signedMoney } from '../../ui/format'

export function bookSentence(book) {
  if (!book || book.equity == null) return 'Open Portfolio to see the paper book.'
  const name = book.simulated ? 'Paper book' : 'Book'
  const pnl = book.totalPnl == null ? '' : ` Total return ${signedMoney(book.totalPnl)}.`
  return `${name} ${money(book.equity)}.${pnl}`
}

export function usePaperLine() {
  const [line, setLine] = useState('')
  useEffect(() => {
    let cancel = false
    get('/account/valuation')
      .then(raw => { if (!cancel) setLine(bookSentence(normalizeValuation(raw))) })
      .catch(() => { if (!cancel) setLine('Paper book figures are unavailable.') })
    return () => { cancel = true }
  }, [])
  return line
}

/** One line on the paper book. Shown before and during the session. */
export default function PaperPulse() {
  const line = usePaperLine()
  if (!line) return null
  return (
    <section className="tl-section" aria-labelledby="paper-book-title">
      <h2 className="tl-section-title" id="paper-book-title">Paper book</h2>
      <p>{line} <Link to="/portfolio">Open Portfolio</Link></p>
    </section>
  )
}
