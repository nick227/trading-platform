export default function AgentRoster({ partners, selectedId, onSelect, onCreate, disabled }) {
  return <section className="tl-section" aria-label="Your agents">
    <div className="tl-section-head">
      <h2 className="tl-section-title">Your agents</h2>
      <button className="tl-btn" type="button" disabled={disabled} onClick={onCreate}>New agent</button>
    </div>
    <div className="rp-roster">
      {partners.map(agent => <button type="button" className="rp-history-item" key={agent.id}
        aria-current={agent.id === selectedId ? 'true' : undefined}
        disabled={disabled} onClick={() => onSelect(agent.id)}>
        <span>{agent.name}</span>
      </button>)}
    </div>
  </section>
}
