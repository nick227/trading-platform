import { createMemoryPrisma } from './memoryPrisma.js'

// Add real in-memory reservation tables and a deterministic database clock to
// older service fixtures. Production admission/policy code still runs unchanged.
export function attachSimulationAdmissionFixture(db, { portfolio, bot, at = new Date('2026-11-25T23:00:00Z') }) {
  const memory = createMemoryPrisma()
  portfolio.status ??= 'active'
  bot.enabled ??= true
  db.$queryRaw = async strings => String(strings).includes('UTC_TIMESTAMP') ? [{ at }] : []
  db.portfolio.findUnique ??= async () => portfolio
  db.bot ??= {}
  db.bot.findUnique ??= async () => bot
  db.portfolioCapitalReservation ??= memory.portfolioCapitalReservation
  db.tradeIntentRecord ??= memory.tradeIntentRecord
  db.portfolioCashEntry ??= memory.portfolioCashEntry
  db.positionLot ??= memory.positionLot
  return db
}
