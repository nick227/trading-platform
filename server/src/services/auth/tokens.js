import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

/** SHA-256 hex. Email links, reset links and recovery codes are stored only as this. */
export const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex')

/** 32 random bytes as hex: the secret half of an email or reset link. */
export const randomToken = () => randomBytes(32).toString('hex')

// No 0/O, 1/I/L: codes are read aloud and typed by hand.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export function randomCode(groups = 2, size = 4) {
  const parts = []
  for (let g = 0; g < groups; g++) {
    let part = ''
    for (let i = 0; i < size; i++) part += ALPHABET[randomInt(ALPHABET.length)]
    parts.push(part)
  }
  return parts.join('-')
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}

export const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase()

// Deliberately loose: one @, something on each side, a dot in the domain. Delivery is the real check.
export const looksLikeEmail = (email) => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 191

export const MIN_PASSWORD = 12
export function checkPassword(password) {
  const p = String(password ?? '')
  if (p.length < MIN_PASSWORD) return `Choose a password of at least ${MIN_PASSWORD} characters.`
  if (p.length > 200) return 'Choose a password of at most 200 characters.'
  return null
}

export class AuthError extends Error {
  constructor(message, code, statusCode = 400) {
    super(message)
    this.code = code
    this.statusCode = statusCode
  }
}

/** The shell's client.js reads { error: { code, message } }. */
export function sendAuthError(reply, err) {
  if (!(err instanceof AuthError)) throw err
  return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
}
