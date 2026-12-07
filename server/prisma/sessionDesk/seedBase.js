import { demoUser, budgetProfiles } from '../../src/sessionDesk/demoSessions.js'

export async function seedBase(prisma) {
  await prisma.user.upsert({
    where: { id: demoUser.id },
    update: { email: demoUser.email, fullName: demoUser.fullName, role: demoUser.role, status: demoUser.status },
    create: demoUser
  })

  for (const profile of budgetProfiles) {
    const data = { ...profile, userId: demoUser.id }
    await prisma.sessionBudgetProfile.upsert({
      where: { id: profile.id },
      update: data,
      create: data
    })
  }
}
