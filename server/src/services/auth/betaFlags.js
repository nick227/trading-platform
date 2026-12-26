/** Beta auth flags. Kill-switches use the string `false`; anything else keeps the beta default on. */
export const openRegistrationEnabled = (env = process.env) => env.ALLOW_OPEN_REGISTRATION !== 'false'

export const skipEmailVerification = (env = process.env) => env.SKIP_EMAIL_VERIFICATION !== 'false'

export function emailIsVerified(user, env = process.env) {
  return Boolean(user?.emailVerifiedAt) || skipEmailVerification(env)
}

/**
 * Whether the account-security settings can work together in this environment. Logged at startup.
 * Requiring verification without an email transport would create accounts that can never be verified,
 * so sign-up refuses (503) in production in that case instead (see signupAccount).
 */
export function authReadiness(env = process.env) {
  const emailConfigured = Boolean(env.RESEND_API_KEY && env.EMAIL_FROM)
  const verificationRequired = !skipEmailVerification(env)
  const production = env.NODE_ENV === 'production'
  const problems = []
  if (verificationRequired && !emailConfigured) problems.push('email verification is required but no email transport is set (RESEND_API_KEY, EMAIL_FROM)')
  if (!emailConfigured) problems.push('password reset and invite emails cannot be delivered (RESEND_API_KEY, EMAIL_FROM unset)')
  if (emailConfigured && !env.APP_BASE_URL) problems.push('APP_BASE_URL is unset: email links fall back to the first CORS_ORIGIN')
  if (!verificationRequired && production) problems.push('email verification is skipped (SKIP_EMAIL_VERIFICATION is not "false")')
  return {
    openRegistration: openRegistrationEnabled(env), verificationRequired, emailConfigured,
    signupBlocked: production && verificationRequired && !emailConfigured, problems,
  }
}
