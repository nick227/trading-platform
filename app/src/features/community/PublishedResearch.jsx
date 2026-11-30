export function PublishedResearchBody({ item }) {
  return (
    <>
      {item.summary && <p style={{ margin: 0, lineHeight: 1.55 }}>{item.summary}</p>}
      {item.conclusions?.length > 0 && (
        <div>
          <h4 className="tl-research-label">Conclusions</h4>
          <ul className="tl-research-points">
            {item.conclusions.map((row, index) => (
              <li key={`${row.claim}-${index}`}>
                {row.assessment ? <strong>{row.assessment}. </strong> : null}
                {row.claim}
              </li>
            ))}
          </ul>
        </div>
      )}
      {item.hypothesisRevisions?.length > 0 && (
        <div>
          <h4 className="tl-research-label">Hypothesis revisions</h4>
          <ul className="tl-research-points">
            {item.hypothesisRevisions.map((row, index) => (
              <li key={`${row.statement}-${index}`}>
                <strong>{row.status}. </strong>{row.statement}
                {row.reason ? <span className="tl-muted"> — {row.reason}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      {item.outcomes?.length > 0 && (
        <div>
          <h4 className="tl-research-label">Observed outcomes</h4>
          <ul className="tl-research-points">
            {item.outcomes.map((row, index) => (
              <li key={`${row.claim}-${index}`}>
                <strong>{row.status}. </strong>{row.claim}
                {row.reason ? <span className="tl-muted"> — {row.reason}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
