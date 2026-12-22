// L9: a today-only lower risk per trade, chosen in the Pre-Market Check-In ("Cut risk per trade in half today").
// Stored on that session's SessionRitual, so it ends with the session. Never raises risk.

/** The risk per trade to size with for `session`: the profile's, lowered by that day's override if any. */
export async function riskPerTradeFor(prisma, { userId, session, profileRiskCents }) {
  const r = prisma.sessionRitual?.findUnique ? await prisma.sessionRitual.findUnique({ where: { userId_session: { userId, session } } }) : null
  return r?.riskOverrideCents != null ? Math.min(profileRiskCents, r.riskOverrideCents) : profileRiskCents
}
