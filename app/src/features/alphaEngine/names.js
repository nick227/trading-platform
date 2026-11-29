import { DASH } from '../../ui/format'

const ACRONYMS = { rsi: 'RSI', ml: 'ML', atr: 'ATR' }

function word(part) {
  return ACRONYMS[part.toLowerCase()] || `${part.charAt(0).toUpperCase()}${part.slice(1).toLowerCase()}`
}

export function methodName(value) {
  const parts = String(value ?? '').replaceAll('_', ' ').replaceAll('-', ' ').split(/\s+/).filter(Boolean)
  const words = []
  let period = ''
  parts.forEach((part, index) => {
    const span = part.match(/^(\d+)([dm])$/i)
    if (span) {
      const count = Number(span[1])
      period = span[2].toLowerCase() === 'm' ? `${count} ${count === 1 ? 'minute' : 'minutes'}` : `${count} ${count === 1 ? 'day' : 'days'}`
      return
    }
    if (/^v\d+$/i.test(part) || part.toLowerCase() === 'paper') return
    if (/^\d+$/.test(part) && /^(session|sessions)$/i.test(parts[index + 1] || '')) {
      const count = Number(part)
      period = `${count} ${count === 1 ? 'session' : 'sessions'}`
      return
    }
    if (/^(session|sessions)$/i.test(part)) return
    words.push(/^\d+$/.test(part) ? part : word(part))
  })
  const name = words.join(' ')
  if (!name) return period || DASH
  return period ? `${name}, ${period}` : name
}
