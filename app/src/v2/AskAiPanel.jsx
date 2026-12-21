// Docked AI panel (blueprint §4.4, §9). Phase 1 shell: the AI service is not connected and paid AI
// calls are switched off in production, so the panel says so instead of pretending.
export function AskAiPanel() {
  return (
    <section className="panel ai" aria-label="Ask AI">
      <div className="panel-head stacked">
        <h2>Ask AI</h2>
        <span className="muted small">Not connected yet · $25 monthly limit</span>
      </div>
      <div className="ai-body">
        <p className="muted">
          Ask AI will review your ideas against news you paste, suggest changes as Before → After cards you can
          Apply or Ignore, and explain your day. It never changes a block that is watching, auto-buying or in a trade.
        </p>
      </div>
      <form className="ai-input" onSubmit={(e) => e.preventDefault()}>
        <input placeholder="Ask or paste news…" disabled aria-label="Ask or paste news" />
        <button type="submit" className="btn ghost" disabled aria-label="Send">➤</button>
      </form>
    </section>
  )
}
