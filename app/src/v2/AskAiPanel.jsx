// Docked AI panel (blueprint §4.4, §9). Not connected until Slice C (V2_AI_ENABLED): the starter prompts
// show what it will do, and stay disabled rather than pretending to answer.
export function starterPrompts(day) {
  const first = day?.plan?.predictions?.[0]?.symbol
  return [
    first ? `Why is ${first} on my calendar?` : 'Why is this stock on my calendar?',
    'Summarize my day',
    'Check pasted news',
  ]
}

export function AskAiPanel({ day }) {
  return (
    <section className="panel ai" aria-label="Ask AI">
      <div className="panel-head stacked">
        <h2>Ask AI</h2>
        <span className="muted small">Not connected yet · $25 monthly limit</span>
      </div>
      <div className="ai-body">
        <div className="starters">
          {starterPrompts(day).map((t) => (
            <button key={t} type="button" className="starter" disabled title="Ask AI connects in a later build">{t}</button>
          ))}
        </div>
        <p className="muted small">Suggestions come back as Before → After cards you Apply or Ignore. It never changes a block that is watching or in a trade.</p>
      </div>
      <form className="ai-input" onSubmit={(e) => e.preventDefault()}>
        <input placeholder="Ask or paste news…" disabled aria-label="Ask or paste news" />
        <button type="submit" className="btn ghost" disabled aria-label="Send">➤</button>
      </form>
    </section>
  )
}
