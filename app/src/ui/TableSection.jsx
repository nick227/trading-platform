import './sortable-table.css'

/** Shared title row and spacing for sections containing a sortable table. */
export default function TableSection({ id, titleId, title, action, children }) {
  return <section className="tl-section tl-table-section" id={id} aria-labelledby={titleId}>
    <div className="tl-section-head">
      <h2 className="tl-section-title" id={titleId}>{title}</h2>
      {action}
    </div>
    {children}
  </section>
}
