import { memo } from 'react'
/**
 * One portrait system for the eight AI analysts: the same cream instrument on a dark ground,
 * lit in the analyst's own hue, with a silhouette that says how each one works. Drawn, not
 * photographed, so every analyst is equally present at every size.
 */
const BODY = '#e8e4da'
const SHADE = '#cfc9bc'
const BASE = '#2b2e34'
const DARK = '#1d2025'

const LIGHT = Object.freeze({
  evelyn: '#5fd1ae', marcus: '#f07a5c', julian: '#8f7bff', claire: '#6aa8e6',
  adrian: '#e2bf4a', maya: '#ee7fc0', victor: '#a9bccf', eleanor: '#a6cf61',
})

const base = (
  <>
    <path d="M24 104 Q24 92 40 90 H80 Q96 92 96 104 Z" fill={BASE} />
    <rect x="50" y="74" width="20" height="18" fill={BASE} />
  </>
)

const FIGURES = Object.freeze({
  // Trend confirmation: a tall capsule with one steady vertical light.
  evelyn: c => (
    <>
      {base}
      <rect x="40" y="20" width="40" height="72" rx="20" fill={BODY} />
      <rect x="66" y="34" width="8" height="40" rx="4" fill={SHADE} />
      <rect x="49" y="34" width="6" height="40" rx="3" fill={c} />
    </>
  ),
  // Red team: a dark faceted head with two gauges reading against each other.
  marcus: c => (
    <>
      {base}
      <path d="M38 30 L48 20 H72 L82 30 V80 L72 90 H48 L38 80 Z" fill={DARK} stroke="#3a3e45" strokeWidth="2" />
      <rect x="50" y="34" width="20" height="26" rx="3" fill="#0f1114" />
      <circle cx="60" cy="47" r="3" fill={c} />
      <circle cx="30" cy="54" r="9" fill={BODY} /><path d="M30 54 L35 49" stroke={DARK} strokeWidth="2" />
      <circle cx="90" cy="54" r="9" fill={BODY} /><path d="M90 54 L85 59" stroke={DARK} strokeWidth="2" />
    </>
  ),
  // Forward testing: a cube with one large lens looking ahead.
  julian: c => (
    <>
      {base}
      <rect x="32" y="26" width="56" height="56" rx="10" fill={BODY} />
      <rect x="32" y="26" width="10" height="56" rx="5" fill={SHADE} />
      <circle cx="64" cy="54" r="15" fill={DARK} />
      <circle cx="64" cy="54" r="9" fill={c} />
      <circle cx="60" cy="50" r="3" fill="#ffffff" opacity="0.7" />
    </>
  ),
  // Quality at a disciplined entry: a balanced square with a level line and a narrow aperture.
  claire: c => (
    <>
      {base}
      <rect x="34" y="24" width="52" height="64" rx="14" fill={BODY} />
      <rect x="44" y="50" width="32" height="4" rx="2" fill={c} />
      <circle cx="60" cy="38" r="4" fill={DARK} />
      <rect x="48" y="66" width="24" height="10" rx="5" fill={SHADE} />
    </>
  ),
  // High-beta growth with planned exits: a forward-leaning wedge with a rising chevron.
  adrian: c => (
    <>
      {base}
      <path d="M34 88 L44 26 Q46 20 52 20 H80 Q86 20 86 26 V88 Z" fill={BODY} />
      <path d="M50 66 L62 52 L74 66" fill="none" stroke={c} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M50 78 H74" stroke={SHADE} strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  // Tech catalyst calendar: a helmet with a horizontal visor of dated slots.
  maya: c => (
    <>
      {base}
      <path d="M32 84 V52 Q32 24 60 24 Q88 24 88 52 V84 Z" fill={BODY} />
      <rect x="34" y="50" width="52" height="16" rx="3" fill={DARK} />
      {[40, 48, 56, 64, 72].map((x, i) => <rect key={x} x={x} y="54" width="5" height="8" rx="1" fill={i === 2 ? c : '#454a52'} />)}
      <rect x="44" y="72" width="32" height="4" rx="2" fill={SHADE} />
    </>
  ),
  // Macro regime rotation: a dome with a ring that turns slowly between regimes.
  victor: c => (
    <>
      {base}
      <circle cx="60" cy="56" r="32" fill={BODY} />
      <circle cx="60" cy="56" r="17" fill="none" stroke={DARK} strokeWidth="6" />
      <path d="M60 39 A17 17 0 0 1 77 56" fill="none" stroke={c} strokeWidth="6" strokeLinecap="round" />
      <circle cx="60" cy="56" r="4" fill={DARK} />
    </>
  ),
  // Filings-led business ownership: a low cabinet with stacked filing slots.
  eleanor: c => (
    <>
      {base}
      <rect x="30" y="32" width="60" height="56" rx="8" fill={BODY} />
      <rect x="40" y="42" width="40" height="6" rx="3" fill={SHADE} />
      <rect x="40" y="54" width="40" height="6" rx="3" fill={c} />
      <rect x="40" y="66" width="40" height="6" rx="3" fill={SHADE} />
      <rect x="54" y="26" width="12" height="8" rx="2" fill={SHADE} />
    </>
  ),
})

export const hasPortrait = handle => Object.hasOwn(FIGURES, handle)

// Pure drawing from primitive props: memoized, so a parent's data or session update skips it.
export const AnalystPortrait = memo(function AnalystPortrait({ handle, size = 32, radius, className = 'rk-portrait' }) {
  const figure = FIGURES[handle]
  if (!figure) return null
  return (
    <svg
      className={className}
      data-analyst={handle}
      viewBox="0 0 120 120"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      style={radius ? { borderRadius: radius } : undefined}
    >
      <rect width="120" height="120" fill="#15171b" />
      {figure(LIGHT[handle])}
    </svg>
  )
})
