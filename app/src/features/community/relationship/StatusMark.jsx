import '../list-detail.css'

/** Broadcasting and participation use the same status treatment. */
export default function StatusMark({ kind = 'off', children }) {
  return <span className={`tl-status tl-status--${kind}`} data-testid="status-mark">{children}</span>
}

export function broadcastStatus(on) {
  return on ? { kind: 'on', label: 'Broadcasting' } : { kind: 'off', label: 'Not broadcasting' }
}

export function syncStatus(sync) {
  if (sync.broadcasting === false || sync.simulationStatus === 'not_broadcasting') return { kind: 'off', label: 'Not broadcasting' }
  if (sync.simulationStatus === 'source_paused') return { kind: 'off', label: 'Source paused' }
  if (sync.simulationStatus === 'order_queued') return { kind: 'wait', label: 'Order queued' }
  if (sync.simulationStatus === 'simulated') return { kind: 'on', label: 'Synced' }
  return { kind: 'wait', label: 'Waiting for activity' }
}
