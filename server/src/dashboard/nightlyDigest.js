import prisma from '../loaders/prisma.js'
import { getPersonalityByHandle } from '../services/community/personalityRoster.js'

const DAY_MS = 24 * 60 * 60 * 1000
const VOICES = [
  { handle: 'maya', tag: 'Catalyst' },
  { handle: 'eleanor', tag: 'Thesis' },
  { handle: 'marcus', tag: 'Risk' }
]

export function clip(text, max = 220) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/** Rows the dashboard may show. Empty voices, movers without a catalyst, and a blank thread are dropped. */
export function shapeDigest({ findings = [], publication = null } = {}) {
  const voices = []
  for (const voice of VOICES) {
    const row = findings.find(item => item.handle === voice.handle && clip(item.claim) && clip(item.title))
    if (!row) continue
    const name = getPersonalityByHandle(voice.handle)?.name ?? voice.handle
    voices.push({
      id: row.id, name, tag: voice.tag, lead: clip(row.title, 80), detail: clip(row.claim),
      href: `/research/${row.id}`, action: 'Read note'
    })
  }
  const title = clip(publication?.headline, 140)
  const summary = clip(publication?.summary)
  const thread = publication?.handle && title && summary
    ? { title, takeaway: summary, href: `/u/${publication.handle}`, replies: Number.isFinite(publication.replies) ? publication.replies : null }
    : null
  return { voices, movers: [], thread }
}

async function claimsFor(prismaClient, rows) {
  if (!rows.length) return new Map()
  const revisions = await prismaClient.researchLedgerRevision.findMany({
    where: { OR: rows.map(row => ({ entryId: row.id, revision: row.currentRevision })) }
  })
  return new Map(revisions.map(rev => [rev.entryId, rev?.body?.claim ?? '']))
}

export function digestWindow({ now = new Date(), date = null } = {}) {
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const end = new Date(`${date}T23:59:59.999Z`)
    return { since: new Date(end.getTime() - DAY_MS), until: end }
  }
  return { since: new Date(now.getTime() - DAY_MS), until: now }
}

export async function readNightlyDigest({ prismaClient = prisma, now = new Date(), date = null } = {}) {
  const { since, until } = digestWindow({ now, date })
  const handles = VOICES.map(voice => voice.handle)
  const published = await prismaClient.researchLedgerEntry.findMany({
    where: {
      ownerKind: 'platform_agent',
      ownerId: { in: handles },
      kind: 'finding',
      status: 'published',
      createdAt: { gte: since, lte: until }
    },
    orderBy: { createdAt: 'desc' },
    take: 20
  })
  const newest = handles.flatMap(handle => published.find(row => row.ownerId === handle) ?? [])
  const claims = await claimsFor(prismaClient, newest)
  const publication = await prismaClient.publicResearchPublication.findFirst({
    where: {
      publishedAt: { gte: since, lte: until },
      profile: { visibility: 'public', status: 'active', profileKind: { not: 'platform_personality' } }
    },
    orderBy: { publishedAt: 'desc' },
    include: { profile: { select: { handle: true } } }
  })
  return shapeDigest({
    findings: newest.map(row => ({ id: row.id, handle: row.ownerId, title: row.title, claim: claims.get(row.id) ?? '' })),
    publication: publication ? { headline: publication.headline, summary: publication.summary, handle: publication.profile.handle } : null
  })
}
