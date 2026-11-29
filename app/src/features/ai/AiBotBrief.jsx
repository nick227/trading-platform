export function AiBotBrief({ brief }) {
  if (!brief?.sentences) return null
  const sentences = brief.sentences
  const rows = [
    ['What is this bot doing?', sentences.doing],
    ['What companies has it researched?', sentences.researched],
    ['Why did it make a particular decision?', sentences.decision],
    ['What positions does it hold?', sentences.positions],
    ['How has it performed against the benchmark?', sentences.benchmark],
    ['When is the next research cycle?', sentences.nextCycle],
    ['Is anything preventing it from operating?', sentences.blocker],
    ['What happens to orders and positions if it is paused?', sentences.ifPaused],
    ['Which account is this?', sentences.account]
  ]
  return <section className="tl-flow-card" data-testid="ai-bot-brief" aria-label="Bot status">
    <dl>
      {rows.map(([question, answer]) => <div key={question}>
        <dt>{question}</dt>
        <dd>{answer}</dd>
      </div>)}
    </dl>
    {brief.liveTradingControl === false && <p className="tl-small tl-muted">No live-trading control is offered.</p>}
  </section>
}
