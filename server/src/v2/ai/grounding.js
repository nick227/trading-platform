// Number checking: every number the model writes must appear in this turn's reads or in what the user wrote.
// Times, dates and a few rule constants are not numbers in this sense. A statement with an unsupported
// number is removed, never edited, and the removal is reported.
const MONTH = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(st|nd|rd|th)?\b/g
const TIME = /\b\d{1,2}:\d{2}(\s?[AP]M)?\b/gi
const DATE = /\b\d{4}-\d{2}-\d{2}\b/g
const HOURISH = /\b\d{1,2}\s?(AM|PM)\b/gi
const NUM = /(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/g
// Always fine: counts and rule constants that the rules themselves state (1¢, 2 × risk, 5 sessions, 50%/80% ranges).
const FREE = new Set([0, 1, 2, 3, 4, 5, 50, 80, 100])

export function numbersIn(text) {
  const clean = String(text ?? '').replace(DATE, ' ').replace(TIME, ' ').replace(MONTH, ' ').replace(HOURISH, ' ')
  return [...clean.matchAll(NUM)].map((m) => Number(m[0].replace(/,/g, '')))
}

/** Every number found anywhere in the reads (values, numeric strings, keys) and in the user's words. */
export function allowedNumbers(reads, userTexts = []) {
  const out = []
  const walk = (x) => {
    if (x == null) return
    if (typeof x === 'number') { out.push(x); return }
    if (typeof x === 'string') { out.push(...numbersIn(x)); return }
    if (Array.isArray(x)) { x.forEach(walk); return }
    if (typeof x === 'object') for (const [k, v] of Object.entries(x)) { out.push(...numbersIn(k)); walk(v) }
  }
  walk(reads)
  for (const t of userTexts) out.push(...numbersIn(t))
  return out
}

export function supported(x, allowed) {
  if (FREE.has(x)) return true
  return allowed.some((a) => {
    const abs = Math.abs(a)
    return Math.abs(x - abs) <= 0.006 + 0.0015 * abs // rounding to cents or to 1 decimal place
      || Math.abs(x - Math.round(abs)) < 1e-9 // whole-number rounding of a read
      || (abs < 1 && Math.abs(x - abs * 100) <= 0.6) // a fraction quoted as a percentage
  })
}

export function ungrounded(text, allowed) {
  return numbersIn(text).filter((x) => !supported(x, allowed))
}
