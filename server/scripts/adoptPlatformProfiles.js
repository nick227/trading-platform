// Usage: node scripts/adoptPlatformProfiles.js [--apply]
// Dry-run by default. Creates public profiles for existing platform bots only; never creates bots.
import 'dotenv/config'
import prisma from '../src/loaders/prisma.js'
import { adoptPlatformPersonalities } from '../src/services/community/platformPersonalities.js'

const apply = process.argv.includes('--apply')
try {
  const out = await adoptPlatformPersonalities({ apply })
  console.log(apply ? 'APPLIED' : 'DRY RUN (pass --apply to create)')
  for (const r of out.results) console.log(`${r.status.padEnd(13)} ${r.botId} ${r.handle ?? ''} ${r.reason ?? ''}`)
} finally {
  await prisma.$disconnect()
}
