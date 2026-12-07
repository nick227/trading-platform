import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'

const STATUS = {
  PRE_MARKET_LOCK: 'The morning note is ready to lock.',
  WAITING_FOR_ZONE: 'Waiting for the target zone.',
  IN_ZONE: 'Price is in the target zone.',
  ACTIVE_TRADE: 'A trade is open.',
  EVALUATE: 'The last bar is under review.',
  STAND_DOWN: 'The session is paused.',
  AUDITED: 'The session is reviewed.'
}

/** One line back to the daily home. Portfolio itself stays the book. */
export default function DashboardStrip() {
  const [line, setLine] = useState('Open the morning note.')
  useEffect(() => {
    let cancel = false
    get('/session-desk/bootstrap').then(data => {
      if (cancel) return
      const sessions = data.sessions ?? []
      const current = sessions.find(session => session.lifecycleState !== 'AUDITED') ?? sessions[0]
      setLine(STATUS[current?.lifecycleState] ?? 'Open the morning note.')
    }).catch(() => { if (!cancel) setLine('Open the morning note.') })
    return () => { cancel = true }
  }, [])
  return <p className="tl-meta"><Link to="/dashboard">{line}</Link></p>
}
