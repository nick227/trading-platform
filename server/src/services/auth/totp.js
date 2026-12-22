/**
 * TOTP (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits) and single-use recovery codes, on node:crypto only.
 * The seed is stored AES-256-GCM encrypted (utils/encryption.js); recovery codes only as SHA-256 hashes.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { randomCode, sha256, safeEqual } from './tokens.js'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const STEP_SECONDS = 30
export const DIGITS = 6
export const RECOVERY_CODE_COUNT = 10

export function base32Encode(buf) {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0
  let value = 0
  const out = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx === -1) throw new Error('Invalid base32')
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** A new 160-bit seed, base32 (what authenticator apps take). */
export const generateSecret = () => base32Encode(randomBytes(20))

export function hotp(secretB32, counter) {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const mac = createHmac('sha1', base32Decode(secretB32)).update(msg).digest()
  const offset = mac[mac.length - 1] & 15
  const bin = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3]
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0')
}

export const totpAt = (secretB32, nowMs = Date.now()) => hotp(secretB32, Math.floor(nowMs / 1000 / STEP_SECONDS))

/** Accepts the current step and one either side (clock drift). */
export function verifyTotp(secretB32, code, nowMs = Date.now()) {
  const c = String(code ?? '').replace(/\s/g, '')
  if (!/^\d{6}$/.test(c)) return false
  const step = Math.floor(nowMs / 1000 / STEP_SECONDS)
  let ok = false
  for (const d of [-1, 0, 1]) if (safeEqual(hotp(secretB32, step + d), c)) ok = true
  return ok
}

export function otpauthUrl({ secret, email, issuer = 'CadenceDesk' }) {
  const label = encodeURIComponent(`${issuer}:${email}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`
}

const normalizeRecovery = (code) => String(code ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')

/** Ten new recovery codes (shown once) and the hashes to store. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  const codes = Array.from({ length: count }, () => randomCode(2, 5))
  return { codes, hashes: codes.map((c) => sha256(normalizeRecovery(c))) }
}

/** The stored hash list without the code's hash, or null when the code isn't one of them. */
export function spendRecoveryCode(hashes, code) {
  const list = Array.isArray(hashes) ? hashes : []
  const norm = normalizeRecovery(code)
  if (norm.length < 8) return null
  const h = sha256(norm)
  const idx = list.findIndex((x) => safeEqual(x, h))
  if (idx === -1) return null
  return [...list.slice(0, idx), ...list.slice(idx + 1)]
}
