function inferDotTone(state) {
  const s = String(state || '').toUpperCase()
  if (['OPERATIONAL', 'LIVE', 'READY', 'HEALTHY', 'COMPLETED', 'ENABLED', 'CONNECTED', 'ACTIVE'].some((k) => s.includes(k))) {
    return 'green'
  }
  if (['DEGRADED', 'DELAYED', 'STALE', 'WAITING', 'SLOW', 'PENDING'].some((k) => s.includes(k))) {
    return 'amber'
  }
  if (['DOWN', 'NO FEED', 'NO_FEED', 'FAILED', 'OFFLINE', 'SUSPENDED'].some((k) => s.includes(k))) {
    return 'red'
  }
  return 'muted'
}

export function PageHeader({ eyebrow, title, description, containerClassName = 'cd-container-640' }) {
  return (
    <header className={`${containerClassName} cd-stack-3`}>
      {eyebrow && <p className="cd-label-mono">{eyebrow}</p>}
      <h1 className="cd-page-title">{title}</h1>
      {description && <p className="cd-muted cd-small">{description}</p>}
    </header>
  )
}

export function StatusBadge({ state, tone }) {
  const resolved = tone ?? inferDotTone(state)
  return (
    <span className="cd-status">
      <span className={`cd-dot cd-dot-${resolved}`} aria-hidden="true" />
      {state}
    </span>
  )
}

export function FeedbackNote({ id, tone = 'neutral', role, children }) {
  if (!children) return null
  const cls =
    tone === 'green'
      ? 'cd-note cd-note-green'
      : tone === 'amber'
        ? 'cd-note cd-note-amber'
        : tone === 'red'
          ? 'cd-note cd-note-red'
          : 'cd-note'
  return (
    <p id={id} className={cls} role={role}>
      {children}
    </p>
  )
}
