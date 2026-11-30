import { lazy, Suspense } from 'react'

const ticketLoaders = import.meta.glob('../orders/components/PaperOrderTicket.jsx')
const loadTicket = ticketLoaders['../orders/components/PaperOrderTicket.jsx']
const PaperOrderTicket = loadTicket ? lazy(loadTicket) : null

/** Host for Codex's paper order ticket. No local submit or account logic. */
export default function PaperOrderSlot({ symbol, name, onRecorded, onStatusChange }) {
  return (
    <section className="tl-content-section" data-testid="paper-order-slot" data-symbol={symbol} aria-label="Paper order">
      <div className="tl-content-section__head">
        <h2 className="tl-section-title">Paper order</h2>
      </div>
      <div className="tl-content-section__body" data-testid="paper-order-mount">
        {PaperOrderTicket ? (
          <Suspense fallback={<p role="status">Loading paper order…</p>}>
            <PaperOrderTicket
              key={symbol}
              symbol={symbol}
              name={name}
              onRecorded={onRecorded}
              onStatusChange={onStatusChange}
              className="tl-stock-order__ticket"
            />
          </Suspense>
        ) : (
          <p role="status">Paper order is unavailable.</p>
        )}
      </div>
    </section>
  )
}
