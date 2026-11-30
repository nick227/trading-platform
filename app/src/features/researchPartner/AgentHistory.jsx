export default function AgentHistory({ sessions, strategies, onOpen }) {
  return <section className="tl-section" aria-label="Agent history">
    <h2 className="tl-section-title">Previous research</h2>
    {!sessions.length && <p className="tl-section-note">No investigations yet.</p>}
    <div className="rp-history">{sessions.map(session => <button className="rp-history-item" type="button"
      key={session.id} onClick={() => onOpen(session)}>
      <span>{session.question}</span>
      <span className="tl-small tl-muted">{session.report?.summary || session.status}</span>
    </button>)}</div>
    <h2 className="tl-section-title">Simulated decisions</h2>
    {!strategies.length && <p className="tl-section-note">No simulated decisions yet.</p>}
    <div className="rp-history">{strategies.map(strategy => <p className="rp-history-item" key={strategy.id}>
      <span>{strategy.name}</span>
      <span className="tl-small tl-muted">{strategy.status} · paper</span>
    </p>)}</div>
    <p className="tl-section-note">Public profile conversations stay in their own viewer history.</p>
  </section>
}
