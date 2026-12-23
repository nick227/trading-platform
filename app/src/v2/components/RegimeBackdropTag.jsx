// Single flat regime / historical-episode tag sourced canonically from Alpha Engine (V2_AE_OVERLAPS.md).
// Never blended with Idea Lab Past Days or intraday IEX levels.

const TONE_CLASS = Object.freeze({
  up: 'regime-tag-up',
  warn: 'regime-tag-warn',
  down: 'regime-tag-down',
  neutral: 'regime-tag-neutral',
})

export function RegimeBackdropTag({ regimeTag = null, compact = false }) {
  if (!regimeTag) return null
  const status = regimeTag.status ?? 'unavailable'
  const tone = TONE_CLASS[regimeTag.tone] ? regimeTag.tone : 'neutral'
  const text = status === 'not_checked'
    ? 'Not checked · Core 10 only'
    : status === 'unavailable'
      ? (regimeTag.label || 'Couldn’t check')
      : (regimeTag.label || 'AE daily backdrop')
  const tooltip = [
    regimeTag.asOfSession ? `As of ${regimeTag.asOfSession}` : null,
    regimeTag.detail ?? null,
    'Alpha Engine multi-session backdrop — separate from Idea Lab Past Days and intraday IEX levels',
  ].filter(Boolean).join(' · ')

  return (
    <span
      className={`regime-tag ${TONE_CLASS[tone]}${compact ? ' compact' : ''}`}
      data-testid="regime-backdrop-tag"
      data-status={status}
      title={tooltip}
    >
      <span className="regime-dot" aria-hidden="true" />
      <span>{text}</span>
    </span>
  )
}
