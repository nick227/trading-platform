/**
 * Clone copies a profile's existing paper schedule onto the reader.
 * The source package stays unchanged. No bot is created.
 */
import prisma from '../../loaders/prisma.js'
import { createCommunityRepository } from './repository.js'
import { CommunityConflictError, CommunityNotFoundError, CommunityValidationError } from './errors.js'
import { runtimeManifest, shownBots } from './personalitySchedule.js'

async function sourceBot(db, profile) {
  if (!profile?.featuredPortfolioId) return null
  const bots = await db.bot.findMany({
    where: { portfolioId: profile.featuredPortfolioId, userId: profile.ownerUserId, deletedAt: null }
  })
  return shownBots(profile.profileKind, bots).find(bot => bot.templateId) ?? null
}

export function createCloneScheduleService({
  db = prisma,
  repo = createCommunityRepository(db)
} = {}) {
  return {
    async clone(userId, handle, input = {}) {
      if (input.approved !== true) {
        throw new CommunityValidationError('Cloning a schedule needs explicit approval.', { field: 'approved' })
      }
      const profile = await db.publicProfile.findUnique({ where: { handle: String(handle || '').trim() } })
      if (!profile || profile.status !== 'active' || profile.visibility !== 'public') {
        throw new CommunityNotFoundError('Profile not found')
      }
      if (profile.ownerUserId === userId) {
        throw new CommunityConflictError('A profile owner already runs this schedule.')
      }
      const bot = await sourceBot(db, profile)
      if (!bot) throw new CommunityNotFoundError('This profile has no paper schedule to clone.')
      const manifest = runtimeManifest(bot)
      let pkg = await db.schedulePackage.findFirst({
        where: { profileId: profile.id, slug: 'runtime', status: 'active' }
      })
      if (!pkg) {
        const created = await repo.createSchedulePackage(profile.ownerUserId, {
          profileId: profile.id,
          slug: 'runtime',
          title: `${profile.displayName} schedule`,
          summary: 'Taken from the bot already running on this profile.',
          visibility: 'public',
          manifest
        })
        pkg = created.package
      }
      const existing = await db.programInstallation.findFirst({
        where: { userId, packageId: pkg.id, status: { in: ['active', 'paused'] } }
      })
      if (existing) throw new CommunityConflictError('This schedule is already on your paper account.')
      const installation = await repo.installSchedule(userId, {
        packageId: pkg.id,
        approvalMode: 'require_approval'
      })
      return {
        id: installation.id,
        packageId: pkg.id,
        revision: installation.revision,
        slots: manifest.slots.map(slot => ({ slotKey: slot.slotKey, title: slot.title })),
        paperOnly: true,
        executesAutomatically: false,
        sourceUnchanged: true
      }
    }
  }
}
