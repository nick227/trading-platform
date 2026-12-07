import { PrismaClient } from '@prisma/client'
import { seedBase } from './seedBase.js'
import { seedDemo } from './seedDemo.js'
import { resetDemo, verifyDesk } from './verify.js'

const command = process.argv[2]
const prisma = new PrismaClient()

try {
  if (command === 'base') await seedBase(prisma)
  else if (command === 'demo') await seedDemo(prisma)
  else if (command === 'reset') await resetDemo(prisma)
  else if (command === 'verify') await verifyDesk(prisma)
  else throw new Error('usage: base | demo | reset | verify')
  console.log(`[session-desk] ${command} ok`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
