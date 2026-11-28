export function PositionThesisNotes({ positions = [], theses = [] }) {
  const closed = theses.filter(row => row.status === 'closed' && row.whyClosed)
  const open = positions.filter(position => position.whyOpen)
  if (!open.length && !closed.length) return null
  return <div data-testid="position-thesis">
    {open.map(position => <p key={position.symbol}>Why this position is open: {position.symbol}. {position.whyOpen}</p>)}
    {closed.map(row => <p key={row.id}>Why it was closed: {row.symbol}. {row.whyClosed}</p>)}
  </div>
}
