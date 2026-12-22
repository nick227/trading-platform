/**
 * Transactional email for the shell: verification, email change, password reset, invites.
 *
 * Transport: Resend's HTTP API when RESEND_API_KEY and EMAIL_FROM are set. Otherwise nothing is sent:
 * outside production the message (with its link) is printed to the API log for local testing; in
 * production only "email_not_configured" is logged — never a link or token.
 * Links point at APP_BASE_URL (e.g. https://app.example.com), falling back to the first CORS_ORIGIN.
 */
const BRAND = 'CadenceDesk'

export function appBaseUrl(env = process.env) {
  const raw = env.APP_BASE_URL || String(env.CORS_ORIGIN ?? '').split(',').map((s) => s.trim()).find(Boolean) || 'http://localhost:5173'
  return raw.replace(/\/+$/, '')
}

export const linkTo = (path, params = {}, env = process.env) => {
  const url = new URL(path, `${appBaseUrl(env)}/`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return url.toString()
}

export function emailConfigured(env = process.env) {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM)
}

async function sendViaResend({ to, subject, text }, env, fetchImpl) {
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
  })
  if (!res.ok) throw new Error(`email provider responded ${res.status}`)
}

/** Sends one plain-text email. Never throws: a failed send is logged (without its body) and reported. */
export async function sendEmail(message, { env = process.env, fetchImpl = globalThis.fetch, log = console } = {}) {
  try {
    if (emailConfigured(env)) {
      await sendViaResend(message, env, fetchImpl)
      return { sent: true }
    }
    if (env.NODE_ENV === 'production') {
      log.warn?.({ kind: message.kind }, 'email_not_configured')
      return { sent: false, reason: 'not_configured' }
    }
    if (env.NODE_ENV !== 'test' && !env.VITEST_WORKER_ID) {
      log.info?.(`[email:dev] to=${message.to} subject="${message.subject}"\n${message.text}`)
    }
    return { sent: false, reason: 'dev_log' }
  } catch (err) {
    log.warn?.({ kind: message.kind, err: err?.message }, 'email_send_failed')
    return { sent: false, reason: 'failed' }
  }
}

const footer = `\n\n${BRAND} is planning and risk-discipline software only. Not investment advice or a broker.`

export const templates = {
  verifyEmail: ({ to, token }) => ({
    kind: 'verify_email',
    to,
    subject: `Verify your email for ${BRAND}`,
    text: `Open this link to verify your email and continue to setup:\n\n${linkTo('/verify-email', { token })}\n\nThe link works once and expires in 24 hours.${footer}`,
  }),
  changeEmail: ({ to, token }) => ({
    kind: 'change_email',
    to,
    subject: `Confirm your new email for ${BRAND}`,
    text: `Open this link to make this address your ${BRAND} sign-in email:\n\n${linkTo('/verify-email', { token })}\n\nThe link works once and expires in 24 hours. Your current email keeps working until you open it.${footer}`,
  }),
  emailChangeRequested: ({ to, newEmail }) => ({
    kind: 'email_change_notice',
    to,
    subject: `Your ${BRAND} sign-in email is being changed`,
    text: `Someone signed in to your account asked to change its sign-in email to ${newEmail}. This address keeps working until the new one is confirmed.\n\nIf this wasn't you, reset your password now: ${linkTo('/forgot-password')}${footer}`,
  }),
  passwordReset: ({ to, token }) => ({
    kind: 'password_reset',
    to,
    subject: `Reset your ${BRAND} password`,
    text: `Open this link to choose a new password:\n\n${linkTo('/reset-password', { token })}\n\nThe link works once and expires in 1 hour. Resetting signs out every device.${footer}`,
  }),
  invite: ({ to, code }) => ({
    kind: 'invite',
    to,
    subject: `Your ${BRAND} beta invite`,
    text: `A closed-beta slot is open for you. Create your account with this invite code:\n\n${code}\n\n${linkTo('/signup', { code })}${footer}`,
  }),
}
