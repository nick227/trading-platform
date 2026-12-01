import { Link } from 'react-router-dom'
import './relationship.css'

/** One managed relationship: who it is, its state, and the action that changes it. */
export default function ManagementRow({ title, meta, href, action }) {
  return (
    <div className="tl-manage-row">
      <div>
        {href ? <Link to={href}>{title}</Link> : <strong>{title}</strong>}
        {meta && <p className="tl-small tl-muted">{meta}</p>}
      </div>
      {action}
    </div>
  )
}
