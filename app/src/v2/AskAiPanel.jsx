// Scheduling agent (decision copy spec §5). Not connected until Slice C (V2_AI_ENABLED): the header states its
// guardrails, and the starter prompts follow what is selected, but stay disabled rather than pretend to answer.
export function starterPrompts(selected) {
  const sym = selected?.symbol ?? selected?.prediction?.symbol ?? selected?.event?.symbol ?? null
  if (sym && ['idea', 'planned', 'watching', 'done', 'skipped'].includes(selected.kind)) {
    return [`Why this get-out price for ${sym}?`, `Move the ${sym} window`, `Check ${sym} news`]
  }
  return ['Scan this morning’s plan', 'Check a news headline', 'Summarize my budget']
}

export function AskAiPanel({ selected = null, spentCents = 0, capCents = 2500 }) {
  return (
    <section className="panel ai" aria-label="Scheduling agent">
      <div className="panel-head stacked">
        <h2>Ask AI</h2>
        <span className="muted small guardrail">Proposals only · never touches watching or open trades · ${(spentCents / 100).toFixed(2)} / ${capCents / 100} this month</span>
      </div>
      <div className="ai-body">
        <div className="starters">
          {starterPrompts(selected).map((t) => (
            <button key={t} type="button" className="starter" disabled title="Ask AI connects in a later build">{t}</button>
          ))}
        </div>
        <p className="muted small">Not connected yet. Suggestions will come back as Before → After cards you can preview on the calendar, then Apply or Ignore.</p>
      </div>
      <form className="ai-input" onSubmit={(e) => e.preventDefault()}>
        <input placeholder="Ask or paste news…" disabled aria-label="Ask or paste news" />
        <button type="submit" className="btn ghost" disabled aria-label="Send">➤</button>
      </form>
    </section>
  )
}
