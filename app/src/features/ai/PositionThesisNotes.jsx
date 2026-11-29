import { evidenceLines } from '../../ui/evidenceText'

function EvidenceList({ references }) {
  const lines = evidenceLines(references)
  if (!lines.length) return null
  return <ul className="tl-backtest-notes">{lines.map(line => <li key={line}>{line}</li>)}</ul>
}

export function PositionThesisNotes({ positions = [], theses = [] }) {
  const openThesis = new Map(theses.filter(row => row.status === 'open').map(row => [row.symbol, row]))
  const closed = theses.filter(row => row.status === 'closed' && row.whyClosed)
  const open = positions.filter(position => position.whyOpen || openThesis.get(position.symbol)?.evidenceReferences?.length)
  if (!open.length && !closed.length) return null
  return <div data-testid="position-thesis">
    {open.map(position => {
      const thesis = openThesis.get(position.symbol)
      return <div key={position.symbol}>
        {position.whyOpen && <p>Why this position is open: {position.symbol}. {position.whyOpen}</p>}
        <EvidenceList references={thesis?.evidenceReferences} />
      </div>
    })}
    {closed.map(row => <div key={row.id}>
      <p>Why it was closed: {row.symbol}. {row.whyClosed}</p>
      <EvidenceList references={row.evidenceReferences} />
    </div>)}
  </div>
}
