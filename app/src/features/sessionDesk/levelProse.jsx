/** Wrap known entry-zone and stop prices with scannable marks inside plan prose. */
export default function LevelProse({ text, zone, stop }) {
  const marks = [
    zone ? { value: zone, tone: 'zone' } : null,
    stop ? { value: stop, tone: 'stop' } : null
  ].filter(Boolean).sort((a, b) => b.value.length - a.value.length)

  if (!marks.length) return text

  const parts = []
  let rest = text
  while (rest.length) {
    let hit = null
    let at = -1
    for (const mark of marks) {
      const index = rest.indexOf(mark.value)
      if (index !== -1 && (at === -1 || index < at)) {
        hit = mark
        at = index
      }
    }
    if (!hit) {
      parts.push(rest)
      break
    }
    if (at > 0) parts.push(rest.slice(0, at))
    parts.push(
      <mark key={`${hit.tone}-${parts.length}`} className={`desk-level-mark desk-level-mark--${hit.tone}`}>
        {hit.value}
      </mark>
    )
    rest = rest.slice(at + hit.value.length)
  }
  return parts
}
