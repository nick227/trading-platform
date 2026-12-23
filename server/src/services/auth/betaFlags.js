/** Beta auth flags. Kill-switches use the string `false`; anything else keeps the beta default on. */
export const openRegistrationEnabled = (env = process.env) => env.ALLOW_OPEN_REGISTRATION !== 'false'

export const skipEmailVerification = (env = process.env) => env.SKIP_EMAIL_VERIFICATION !== 'false'

export function emailIsVerified(user, env = process.env) {
  return Boolean(user?.emailVerifiedAt) || skipEmailVerification(env)
}
