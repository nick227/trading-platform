#!/usr/bin/env node
/**
 * Publish a visible correction to a published research finding. The original finding is kept;
 * the correction is appended (ledger + public publication) and shown wherever the finding appears.
 *
 *   node scripts/correctResearchFinding.mjs --handle victor --match backwardat \
 *     --note "..." --corrected "..." [--session YYYY-MM-DD] [--dry-run]
 */
import prisma from '../src/loaders/prisma.js'
import { correctFinding, easternSession } from '../src/services/researchLedger/index.js'

const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null }
const handle = arg('handle')
const match = arg('match')
const note = arg('note')
if (!handle || !match || !note) { console.error('usage: --handle <h> --match <text in claim> --note <why> [--corrected <text>]'); process.exit(2) }

const findings = await prisma.researchLedgerEntry.findMany({ where: { ownerKind: 'platform_agent', ownerId: handle, kind: 'finding', status: 'published' } })
const hits = []
for (const f of findings) {
  const rev = await prisma.researchLedgerRevision.findFirst({ where: { entryId: f.id, revision: f.currentRevision } })
  if (JSON.stringify([rev?.body?.claim, rev?.body?.basis]).toLowerCase().includes(match.toLowerCase())) hits.push({ f, rev })
}
if (hits.length !== 1) { console.error(`expected exactly one matching finding, found ${hits.length}`); process.exit(1) }
const { f, rev } = hits[0]
console.log(`finding ${f.id} (${f.openedSession}) "${f.title}"\nclaim: ${rev.body.claim}\nexisting corrections: ${(rev.body.corrections ?? []).length}`)
if (process.argv.includes('--dry-run')) process.exit(0)
const out = await correctFinding({ entryId: f.id, note, correctedText: arg('corrected'), by: 'tradeloom', session: arg('session') ?? easternSession(new Date()) })
console.log(`corrected: revision ${out.entry.currentRevision}, ${out.publications} publication(s) updated`)
await prisma.$disconnect()
