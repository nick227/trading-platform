import { Link, useLocation } from 'react-router-dom'

export function backTarget(location, fallback) {
  const from = location.state?.from
  if (from?.href && from?.label) return from
  return fallback
}

export default function SmartBack({ href, label }) {
  const location = useLocation()
  const back = backTarget(location, { href, label })
  return <Link to={back.href} className="tl-back">← {back.label}</Link>
}
